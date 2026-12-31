import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { accRange, round2, takeStockOff, godownAllowed } from "../../lib/accShop";
import { requireAdmin } from "../../middleware/auth";
import { istDateString } from "../../lib/ist";
import { renderAccPdf, rs, sendPdf, pdfDay, PDF_TONE, type PdfSection } from "../../services/accPdf";
import { money } from "../../services/pdf";

/** Note on the opening-balance entry ("Previous pending amount"). */
const PREVIOUS_DUE_NOTE = "Previous pending amount";

/** Freight that is part of what the supplier is owed (0 when paid to the transporter). */
const billedTransport = (p: { transportCharge: number; transportInBill: boolean }) => (p.transportInBill ? p.transportCharge : 0);

export const accSuppliersRouter = Router();

function badRequest(res: import("express").Response, error: z.ZodError) {
  const flat = error.flatten();
  res.status(400).json({ error: Object.values(flat.fieldErrors).flat()[0] || flat.formErrors[0] || "Check the details" });
}

async function supplierRows() {
  const [suppliers, bought, paid] = await Promise.all([
    prisma.accSupplier.findMany({ orderBy: { name: "asc" } }),
    prisma.accPurchase.groupBy({
      by: ["supplierId"],
      where: { supplierId: { not: null } },
      _sum: { total: true },
      _count: true,
      _max: { purchaseDate: true },
    }),
    prisma.accSupplierPayment.groupBy({ by: ["supplierId"], _sum: { amount: true }, _max: { paidAt: true } }),
  ]);
  // Stock purchases only (an opening balance has no items and isn't a purchase).
  const stockBuys = await prisma.accPurchase.groupBy({
    by: ["supplierId"],
    where: { supplierId: { not: null }, items: { some: {} } },
    _count: true,
    _max: { purchaseDate: true },
  });
  const sb = new Map(stockBuys.map((r) => [r.supplierId, r]));
  const b = new Map(bought.map((r) => [r.supplierId, r]));
  const p = new Map(paid.map((r) => [r.supplierId, r]));
  return suppliers.map((s) => {
    const purchased = round2(b.get(s.id)?._sum.total || 0);
    const paidTotal = round2(p.get(s.id)?._sum.amount || 0);
    return {
      id: s.id,
      name: s.name,
      phone: s.phone,
      city: s.city,
      address: s.address,
      purchased,
      paid: paidTotal,
      balance: round2(purchased - paidTotal),
      purchaseCount: sb.get(s.id)?._count || 0,
      lastPurchaseAt: sb.get(s.id)?._max.purchaseDate || null,
      lastPaymentAt: p.get(s.id)?._max.paidAt || null,
    };
  });
}

accSuppliersRouter.get("/suppliers", async (_req, res, next) => {
  try {
    res.json({ data: await supplierRows() });
  } catch (error) {
    next(error);
  }
});

export const supplierSchema = z.object({
  name: z.string().trim().min(2, "Enter the supplier name").max(80),
  phone: z
    .string()
    .transform((v) => v.replace(/\D/g, "").slice(-10))
    .pipe(z.string().length(10, "Enter the supplier's 10-digit mobile number")),
  city: z.string().trim().max(60).default(""),
  address: z.string().trim().max(200).default(""),
});

type SupplierInput = z.infer<typeof supplierSchema>;

class SupplierClash extends Error {}

/** Create (or, with id, update) a supplier; one mobile number = one supplier. */
async function saveSupplier(tx: Prisma.TransactionClient, input: SupplierInput, id?: string) {
  const sameName = await tx.accSupplier.findFirst({ where: { name: input.name, ...(id ? { NOT: { id } } : {}) } });
  if (sameName) throw new SupplierClash(`A supplier named ${input.name} already exists`);
  const samePhone = await tx.accSupplier.findFirst({ where: { phone: input.phone, ...(id ? { NOT: { id } } : {}) } });
  if (samePhone) throw new SupplierClash(`${input.phone} is already saved as ${samePhone.name}`);

  const data = { name: input.name, phone: input.phone, city: input.city, address: input.address };
  return id ? tx.accSupplier.update({ where: { id }, data }) : tx.accSupplier.create({ data });
}

function clashResponse(res: import("express").Response, error: unknown) {
  if (error instanceof SupplierClash) {
    res.status(409).json({ error: error.message });
    return true;
  }
  return false;
}

accSuppliersRouter.post("/suppliers", async (req, res, next) => {
  try {
    const parsed = supplierSchema
      .extend({
        /** Money already owed to this supplier when adding them (opening balance). */
        openingBalance: z.coerce.number().min(0).max(100_000_000).default(0),
      })
      .safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const { openingBalance, ...details } = parsed.data;
    const supplier = await prisma.$transaction(async (tx) => {
      const saved = await saveSupplier(tx, details);
      if (openingBalance > 0) {
        await tx.accPurchase.create({
          data: { supplierId: saved.id, total: round2(openingBalance), note: PREVIOUS_DUE_NOTE, createdByName: req.user?.name || null },
        });
      }
      return saved;
    });
    res.status(201).json({ data: supplier });
  } catch (error) {
    if (!clashResponse(res, error)) next(error);
  }
});

accSuppliersRouter.put("/suppliers/:id", async (req, res, next) => {
  try {
    const parsed = supplierSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const supplier = await prisma.$transaction((tx) => saveSupplier(tx, parsed.data, req.params.id));
    res.json({ data: supplier });
  } catch (error) {
    if (!clashResponse(res, error)) next(error);
  }
});

/**
 * Set the money already owed to this supplier before using the app.
 * Kept as one item-less purchase dated before everything else; 0 removes it.
 */
accSuppliersRouter.put("/suppliers/:id/opening-balance", async (req, res, next) => {
  try {
    const parsed = z.object({ amount: z.coerce.number().min(0).max(100_000_000) }).safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const amount = round2(parsed.data.amount);
    const id = req.params.id;
    const supplier = await prisma.accSupplier.findUnique({ where: { id }, select: { createdAt: true } });
    if (!supplier) {
      res.status(404).json({ error: "Supplier not found" });
      return;
    }
    await prisma.$transaction(async (tx) => {
      const existing = await tx.accPurchase.findMany({
        where: { supplierId: id, items: { none: {} } },
        orderBy: { purchaseDate: "asc" },
        select: { id: true },
      });
      const [keep, ...extra] = existing;
      if (extra.length) await tx.accPurchase.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
      if (!amount) {
        if (keep) await tx.accPurchase.delete({ where: { id: keep.id } });
        return;
      }
      if (keep) {
        await tx.accPurchase.update({ where: { id: keep.id }, data: { total: amount } });
        return;
      }
      // Date it just before the first purchase / payment so the statement starts with it.
      const [firstBuy, firstPay] = await Promise.all([
        tx.accPurchase.findFirst({ where: { supplierId: id }, orderBy: { purchaseDate: "asc" }, select: { purchaseDate: true } }),
        tx.accSupplierPayment.findFirst({ where: { supplierId: id }, orderBy: { paidAt: "asc" }, select: { paidAt: true } }),
      ]);
      const first = Math.min(
        supplier.createdAt.getTime(),
        firstBuy?.purchaseDate.getTime() ?? Infinity,
        firstPay?.paidAt.getTime() ?? Infinity,
      );
      await tx.accPurchase.create({
        data: {
          supplierId: id,
          total: amount,
          note: PREVIOUS_DUE_NOTE,
          purchaseDate: new Date(first - 60_000),
          createdByName: req.user?.name || null,
        },
      });
    });
    const account = await supplierAccount(id);
    res.json({ data: account });
  } catch (error) {
    next(error);
  }
});

accSuppliersRouter.get("/suppliers/pdf", async (_req, res, next) => {
  try {
    const rows = await supplierRows();
    const total = (k: "purchased" | "paid" | "balance", list = rows) => round2(list.reduce((a, r) => a + r[k], 0));
    const pdf = await renderAccPdf({
      title: "Suppliers",
      summary: [
        { label: "Suppliers", value: String(rows.length) },
        { label: "Total purchased", value: rs(total("purchased")), tone: "blue" },
        { label: "Total paid", value: rs(total("paid")), tone: "green" },
        { label: "Balance to pay", value: rs(total("balance")), tone: "red" },
      ],
      sections: [
        {
          heading: `All suppliers  ·  ${rows.length} supplier${rows.length === 1 ? "" : "s"}`,
          columns: [
            { key: "name", label: "Supplier", width: 28 },
            { key: "phone", label: "Phone", width: 13 },
            { key: "last", label: "Last purchase", width: 14 },
            { key: "purchased", label: "Purchased", width: 15, align: "right" },
            { key: "paid", label: "Paid", width: 15, align: "right" },
            { key: "balance", label: "Balance", width: 15, align: "right" },
          ],
          rows: rows.map((r) => ({
            cells: {
              name: r.name,
              phone: r.phone,
              last: pdfDay(r.lastPurchaseAt),
              purchased: money(r.purchased),
              paid: money(r.paid),
              balance: money(r.balance),
            },
            sub: { name: [r.city, r.address].filter(Boolean).join(", "), last: r.purchaseCount ? `${r.purchaseCount} purchase${r.purchaseCount === 1 ? "" : "s"}` : "" },
            color: { balance: r.balance > 0 ? PDF_TONE.red : PDF_TONE.green },
          })),
          total: {
            name: "Total",
            purchased: money(total("purchased")),
            paid: money(total("paid")),
            balance: money(total("balance")),
          },
          empty: "No suppliers yet.",
        },
      ],
    });
    sendPdf(res, pdf, `accessories-suppliers-${istDateString()}.pdf`);
  } catch (error) {
    next(error);
  }
});

const PAY_METHOD: Record<string, string> = { CASH: "cash", UPI: "UPI", BANK: "bank transfer", CHEQUE: "cheque" };

/**
 * One supplier with everything bought and paid, plus a statement: purchases
 * (Dr) and payments (Cr) by date with the running balance, so each payment
 * can be ticked off against the bank statement by its UTR / cheque no.
 */
async function supplierAccount(id: string) {
  const supplier = await prisma.accSupplier.findUnique({
    where: { id },
    include: {
      purchases: { include: { items: { include: { product: { select: { name: true, categoryId: true, category: { select: { name: true } } } } } } }, orderBy: { purchaseDate: "desc" } },
      payments: { orderBy: { paidAt: "desc" } },
    },
  });
  if (!supplier) return null;
  const purchased = round2(supplier.purchases.reduce((a, p) => a + p.total, 0));
  const paid = round2(supplier.payments.reduce((a, p) => a + p.amount, 0));

  const entries = [
    ...supplier.purchases.map((p) => ({
      date: p.purchaseDate,
      kind: "PURCHASE" as const,
      id: p.id,
      previousDue: !p.items.length,
      detail: p.items.length
        ? `${p.items.length} product${p.items.length === 1 ? "" : "s"} · ${p.items.reduce((a, i) => a + i.qty, 0)} pcs${billedTransport(p) > 0 ? " + transport" : ""}`
        : p.note || PREVIOUS_DUE_NOTE,
      reference: p.billNo,
      debit: p.total,
      credit: 0,
    })),
    ...supplier.payments.map((p) => ({
      date: p.paidAt,
      kind: "PAYMENT" as const,
      previousDue: false,
      id: p.id,
      detail: [`Paid by ${PAY_METHOD[p.method] || p.method}`, p.note].filter(Boolean).join(" · "),
      reference: p.reference,
      debit: 0,
      credit: p.amount,
    })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime() || (a.kind === "PURCHASE" ? -1 : 1));
  let running = 0;
  const statement = entries.map((e) => {
    running = round2(running + e.debit - e.credit);
    return { ...e, balance: running };
  });

  return {
    id: supplier.id,
    name: supplier.name,
    phone: supplier.phone,
    city: supplier.city,
    address: supplier.address,
    createdAt: supplier.createdAt,
    purchased,
    paid,
    balance: round2(purchased - paid),
    /** Money owed from before using the app (item-less purchases). */
    openingBalance: round2(supplier.purchases.filter((p) => !p.items.length).reduce((a, p) => a + p.total, 0)),
    pieces: supplier.purchases.reduce((a, p) => a + p.items.reduce((b, i) => b + i.qty, 0), 0),
    lastPurchaseAt: supplier.purchases[0]?.purchaseDate || null,
    lastPaymentAt: supplier.payments[0]?.paidAt || null,
    purchases: supplier.purchases.map((p) => ({
      id: p.id,
      purchaseDate: p.purchaseDate,
      billNo: p.billNo,
      total: p.total,
      transportCharge: p.transportCharge,
      transportInBill: p.transportInBill,
      note: p.note,
      createdByName: p.createdByName,
      previousDue: !p.items.length,
      pieces: p.items.reduce((a, i) => a + i.qty, 0),
      items: p.items.map((i) => ({
        id: i.id,
        productId: i.productId,
        categoryName: i.product.category.name,
        name: i.product.name,
        qty: i.qty,
        unitCost: i.unitCost,
        amount: round2(i.qty * i.unitCost),
      })),
    })),
    payments: supplier.payments,
    statement,
  };
}

accSuppliersRouter.get("/suppliers/:id", async (req, res, next) => {
  try {
    const account = await supplierAccount(req.params.id);
    if (!account) {
      res.status(404).json({ error: "Supplier not found" });
      return;
    }
    res.json({ data: account });
  } catch (error) {
    next(error);
  }
});

/** Supplier statement: what we bought from them, what we paid, what is left. */
accSuppliersRouter.get("/suppliers/:id/pdf", async (req, res, next) => {
  try {
    const a = await supplierAccount(req.params.id);
    if (!a) {
      res.status(404).json({ error: "Supplier not found" });
      return;
    }
    const sections: PdfSection[] = [
      {
        heading: "Statement",
        columns: [
          { key: "date", label: "Date", width: 12 },
          { key: "detail", label: "Particulars", width: 32 },
          { key: "ref", label: "Bill / UTR", width: 20 },
          { key: "debit", label: "Bought (Dr)", width: 12, align: "right" },
          { key: "credit", label: "Paid (Cr)", width: 12, align: "right" },
          { key: "balance", label: "Balance", width: 12, align: "right" },
        ],
        rows: a.statement.map((e) => ({
          cells: {
            date: pdfDay(e.date),
            detail: e.kind === "PURCHASE" ? `Purchase · ${e.detail}` : e.detail,
            ref: e.reference,
            debit: e.debit ? money(e.debit) : "",
            credit: e.credit ? money(e.credit) : "",
            balance: money(e.balance),
          },
          color: { credit: PDF_TONE.green },
        })),
        total: { detail: "Closing balance", debit: money(a.purchased), credit: money(a.paid), balance: money(a.balance) },
        empty: "Nothing bought or paid yet.",
      },
      {
        heading: "Items bought",
        columns: [
          { key: "date", label: "Date", width: 14 },
          { key: "item", label: "Item", width: 44 },
          { key: "qty", label: "Qty", width: 10, align: "right" },
          { key: "cost", label: "Cost", width: 14, align: "right" },
          { key: "amount", label: "Amount", width: 18, align: "right" },
        ],
        rows: [...a.purchases].reverse().flatMap((p) => [
          ...p.items.map((i) => ({
            cells: { date: pdfDay(p.purchaseDate), item: i.name, qty: String(i.qty), cost: money(i.unitCost), amount: money(i.amount) },
          })),
          ...(billedTransport(p) > 0
            ? [{ cells: { date: pdfDay(p.purchaseDate), item: "Transport charges", qty: "", cost: "", amount: money(p.transportCharge) } }]
            : []),
        ]),
        total: { item: "Total", qty: String(a.pieces), amount: money(a.purchased) },
        empty: "Nothing bought yet.",
      },
    ];
    const pdf = await renderAccPdf({
      title: "Supplier statement",
      subtitle: `As of ${pdfDay(new Date())}`,
      info: [
        { label: "Supplier", value: a.name },
        { label: "Phone", value: a.phone },
        { label: "City", value: a.city },
        { label: "Address", value: a.address },
      ],
      summary: [
        { label: "Purchases", value: String(a.purchases.length) },
        { label: "Total bought", value: rs(a.purchased), tone: "blue" },
        { label: "Total paid", value: rs(a.paid), tone: "green" },
        { label: "Balance to pay", value: rs(a.balance), tone: "red" },
      ],
      sections,
    });
    sendPdf(res, pdf, `supplier-${a.name.replace(/[^a-z0-9]+/gi, "-")}-${istDateString()}.pdf`);
  } catch (error) {
    next(error);
  }
});

accSuppliersRouter.post("/suppliers/:id/payments", async (req, res, next) => {
  try {
    const parsed = z
      .object({
        amount: z.coerce.number().positive("Enter the amount").max(100_000_000),
        method: z.enum(["CASH", "UPI", "BANK", "CHEQUE"]).default("CASH"),
        /** UTR / cheque no. as it appears on the bank statement. */
        reference: z.string().trim().max(60).default(""),
        /** yyyy-mm-dd; today when left out. */
        paidAt: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        note: z.string().trim().max(200).default(""),
      })
      .safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    if (!(await prisma.accSupplier.findUnique({ where: { id: req.params.id } }))) {
      res.status(404).json({ error: "Supplier not found" });
      return;
    }
    const { paidAt, ...rest } = parsed.data;
    const payment = await prisma.accSupplierPayment.create({
      data: {
        supplierId: req.params.id,
        ...rest,
        amount: round2(rest.amount),
        // A past date is kept at midday IST; today keeps the actual time.
        ...(paidAt && paidAt !== istDateString() ? { paidAt: new Date(`${paidAt}T12:00:00.000+05:30`) } : {}),
      },
    });
    res.status(201).json({ data: payment });
  } catch (error) {
    next(error);
  }
});

/* ---------------- stock in (purchase) ---------------- */

const purchaseSchema = z.object({
  /** Old stock already in the shop: no supplier, nothing to pay. */
  opening: z.boolean().default(false),
  supplierId: z.string().optional().nullable(),
  /** New supplier typed on the form. */
  supplier: supplierSchema.optional(),
  billNo: z.string().trim().max(40).default(""),
  note: z.string().trim().max(300).default(""),
  paidNow: z.coerce.number().min(0).max(100_000_000).default(0),
  transportCharge: z.coerce.number().min(0).max(10_000_000).default(0),
  /** false: paid to the transporter, so it is not owed to the supplier. */
  transportInBill: z.boolean().default(true),
  /** Money already owed to this supplier from before (added once, as an opening balance). */
  previousDue: z.coerce.number().min(0).max(100_000_000).default(0),
  /** Ticked "Add to godown": these pieces go to the godown, not the shop. */
  toGodown: z.boolean().default(false),
  paidMethod: z.enum(["CASH", "UPI", "BANK", "CHEQUE"]).default("CASH"),
  items: z
    .array(
      z
        .object({
          productId: z.string().min(1).optional(),
          /** A product bought for the first time, created with this purchase. */
          newProduct: z
            .object({
              categoryId: z.string().min(1, "Choose a category"),
              name: z.string().trim().min(2, "Enter the product name").max(120),
              brand: z.string().trim().max(40).optional().default(""),
              wholesalePrice: z.coerce.number().min(0).max(10_000_000).default(0),
            })
            .optional(),
          qty: z.coerce.number().int().min(1).max(1_000_000),
          /** 0 = cost not known yet (listed on "Pending cost price"). */
          unitCost: z.coerce.number().min(0).max(10_000_000).default(0),
          /** Selling price: required for a new product, optional new MRP otherwise. */
          sellingPrice: z.coerce.number().min(0).max(10_000_000).optional(),
          wholesalePrice: z.coerce.number().min(0).max(10_000_000).optional(),
        })
        .refine((i) => Boolean(i.productId) !== Boolean(i.newProduct), "Each item needs a product"),
    )
    .min(1, "Add at least one item")
    .max(5_000, "Too many items in one purchase (5,000 max)"),
});

accSuppliersRouter.post("/purchases", async (req, res, next) => {
  try {
    const parsed = purchaseSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const input = parsed.data;
    // Every piece that comes in is tracked against the supplier it came
    // from, except old stock that was already in the shop.
    if (!input.opening && !input.supplierId && !input.supplier) {
      res.status(400).json({ error: "Choose the supplier this stock came from" });
      return;
    }
    if (!input.opening && input.supplierId && !(await prisma.accSupplier.findUnique({ where: { id: input.supplierId } }))) {
      res.status(400).json({ error: "Supplier not found" });
      return;
    }
    const categoryIds = [...new Set(input.items.flatMap((i) => (i.newProduct ? [i.newProduct.categoryId] : [])))];
    if (categoryIds.length && (await prisma.accCategory.count({ where: { id: { in: categoryIds } } })) !== categoryIds.length) {
      res.status(400).json({ error: "Category not found" });
      return;
    }
    const by = req.user?.name || null;
    const purchase = await prisma.$transaction(async (tx) => {
      let supplierId = input.opening ? null : input.supplierId || null;
      if (!input.opening && !supplierId && input.supplier) supplierId = (await saveSupplier(tx, input.supplier)).id;
      // New products start at 0; this purchase is what stocks them.
      const items: Array<{ productId: string; qty: number; unitCost: number; sellingPrice?: number; wholesalePrice?: number }> = [];
      for (const item of input.items) {
        let productId = item.productId;
        if (item.newProduct) {
          const created = await tx.accProduct.create({
            data: {
              categoryId: item.newProduct.categoryId,
              name: item.newProduct.name,
              brand: item.newProduct.brand?.trim() || "",
              purchasePrice: item.unitCost,
              sellingPrice: item.sellingPrice || 0,
              wholesalePrice: item.newProduct.wholesalePrice,
              lowStockAt: 2,
              isFavourite: true,
            },
          });
          productId = created.id;
        }
        items.push({ productId: productId!, qty: item.qty, unitCost: item.unitCost, sellingPrice: item.sellingPrice, wholesalePrice: item.wholesalePrice });
      }
      const transport = { transportCharge: input.opening ? 0 : round2(input.transportCharge), transportInBill: input.transportInBill };
      const total = round2(items.reduce((a, i) => a + i.qty * i.unitCost, 0) + billedTransport(transport));
      const created = await tx.accPurchase.create({
        data: {
          supplierId,
          billNo: input.billNo,
          note: input.opening ? input.note || "Opening stock" : input.note,
          total,
          ...transport,
          createdByName: by,
          items: { create: items.map((i) => ({ productId: i.productId, qty: i.qty, unitCost: i.unitCost })) },
        },
      });
      for (const item of items) {
        const product = await tx.accProduct.findUniqueOrThrow({ where: { id: item.productId } });
        // Weighted average cost over what is in stock now plus this lot.
        const onHand = Math.max(product.stockQty, 0);
        const cost =
          onHand + item.qty > 0
            ? round2((onHand * product.purchasePrice + item.qty * item.unitCost) / (onHand + item.qty))
            : item.unitCost;
        await tx.accProduct.update({
          where: { id: product.id },
          data: {
            stockQty: { increment: item.qty },
            ...(input.toGodown && godownAllowed(req.user) ? { godownQty: { increment: item.qty } } : {}),
            purchasePrice: cost,
            ...(item.sellingPrice ? { sellingPrice: item.sellingPrice } : {}),
            ...(item.wholesalePrice ? { wholesalePrice: item.wholesalePrice } : {}),
          },
        });
        await tx.accStockMove.create({
          data: {
            productId: product.id,
            kind: input.opening ? "OPENING" : "PURCHASE",
            qty: item.qty,
            unitCost: item.unitCost,
            refId: created.id,
            note: input.toGodown ? "To godown" : null,
            createdByName: by,
          },
        });
      }
      // Previous pending amount: an entry with no items, dated just before this purchase.
      if (supplierId && input.previousDue > 0) {
        await tx.accPurchase.create({
          data: {
            supplierId,
            total: round2(input.previousDue),
            note: PREVIOUS_DUE_NOTE,
            purchaseDate: new Date(created.purchaseDate.getTime() - 1000),
            createdByName: by,
          },
        });
      }
      if (supplierId && input.paidNow > 0) {
        await tx.accSupplierPayment.create({
          data: {
            supplierId,
            amount: round2(Math.min(input.paidNow, total)),
            method: input.paidMethod,
            note: input.billNo ? `Paid with bill ${input.billNo}` : "Paid at purchase",
          },
        });
      }
      // productIds: so a bill can add the product it just created.
      return { ...created, productIds: items.map((i) => i.productId) };
    });
    res.status(201).json({ data: purchase });
  } catch (error) {
    if (!clashResponse(res, error)) next(error);
  }
});

/** One purchase, for the edit screen. */
accSuppliersRouter.get("/purchases/:id", async (req, res, next) => {
  try {
    const p = await prisma.accPurchase.findUnique({
      where: { id: req.params.id },
      include: { supplier: { select: { id: true, name: true, phone: true } }, items: true },
    });
    if (!p) {
      res.status(404).json({ error: "Purchase not found" });
      return;
    }
    const toGodown = Boolean(await prisma.accStockMove.findFirst({ where: { refId: p.id, note: "To godown" }, select: { id: true } }));
    res.json({
      data: {
        id: p.id,
        supplier: p.supplier,
        billNo: p.billNo,
        note: p.note,
        purchaseDate: p.purchaseDate,
        total: p.total,
        transportCharge: p.transportCharge,
        transportInBill: p.transportInBill,
        toGodown,
        items: p.items.map((i) => ({ id: i.id, productId: i.productId, qty: i.qty, unitCost: i.unitCost })),
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Fix a saved purchase like a bill: bill no, date, each line's pieces / cost,
 * lines removed (left out or qty 0) and products added. Stock, godown,
 * average cost, stock history, the total and the supplier balance follow.
 */
/**
 * Delete a purchase: its pieces come off stock (and the godown if it went
 * there), the cost price is worked back, and the supplier's balance drops by
 * its total. A payment made with it stays under Payments.
 */
accSuppliersRouter.delete("/purchases/:id", requireAdmin, async (req, res, next) => {
  try {
    const purchase = await prisma.accPurchase.findUnique({ where: { id: req.params.id }, include: { items: true } });
    if (!purchase) {
      res.status(404).json({ error: "Purchase not found" });
      return;
    }
    if (!purchase.items.length) {
      res.status(400).json({ error: "Change the opening balance from the supplier page" });
      return;
    }
    await prisma.$transaction(async (tx) => {
      const moves = await tx.accStockMove.findMany({ where: { refId: purchase.id } });
      const toGodown = moves.some((m) => m.note === "To godown");
      const perProduct = new Map<string, { qty: number; value: number }>();
      for (const line of purchase.items) {
        const r = perProduct.get(line.productId) ?? { qty: 0, value: 0 };
        r.qty += line.qty;
        r.value += line.qty * line.unitCost;
        perProduct.set(line.productId, r);
      }
      for (const [productId, r] of perProduct) {
        const product = await tx.accProduct.findUnique({ where: { id: productId } });
        if (!product) continue;
        if (product.stockQty - r.qty < 0) {
          throw Object.assign(new Error(`Only ${product.stockQty} of ${product.name} left in stock, can't take off ${r.qty}`), { status: 422 });
        }
        const newStock = product.stockQty - r.qty;
        const cost =
          newStock > 0 ? Math.max(0, round2((product.stockQty * product.purchasePrice - r.value) / newStock)) : product.purchasePrice;
        await tx.accProduct.update({
          where: { id: productId },
          data: {
            stockQty: { decrement: r.qty },
            ...(toGodown ? { godownQty: Math.min(Math.max(product.godownQty - r.qty, 0), newStock) } : {}),
            purchasePrice: cost,
          },
        });
      }
      await tx.accStockMove.deleteMany({ where: { refId: purchase.id } });
      await tx.accPurchase.delete({ where: { id: purchase.id } });
    });
    res.json({ data: { deleted: true } });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 422) {
      res.status(422).json({ error: (error as Error).message });
      return;
    }
    next(error);
  }
});

accSuppliersRouter.put("/purchases/:id", requireAdmin, async (req, res, next) => {
  try {
    const parsed = z
      .object({
        billNo: z.string().trim().max(40).default(""),
        /** yyyy-mm-dd (IST). */
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        /** Left out: stays as saved. */
        transportCharge: z.coerce.number().min(0).max(10_000_000).optional(),
        transportInBill: z.boolean().optional(),
        items: z
          .array(
            z
              .object({
                /** A line already on the purchase. */
                id: z.string().min(1).optional(),
                productId: z.string().min(1).optional(),
                newProduct: z
                  .object({
                    categoryId: z.string().min(1, "Choose a category"),
                    name: z.string().trim().min(2, "Enter the product name").max(120),
                    brand: z.string().trim().max(40).optional().default(""),
                    wholesalePrice: z.coerce.number().min(0).max(10_000_000).default(0),
                  })
                  .optional(),
                qty: z.coerce.number().int().min(0).max(1_000_000),
                unitCost: z.coerce.number().min(0).max(10_000_000),
                sellingPrice: z.coerce.number().min(0).max(10_000_000).optional(),
                wholesalePrice: z.coerce.number().min(0).max(10_000_000).optional(),
              })
              .refine((i) => Boolean(i.id) || Boolean(i.productId) !== Boolean(i.newProduct), "Each item needs a product"),
          )
          .max(5_000),
      })
      .safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const input = parsed.data;
    const purchase = await prisma.accPurchase.findUnique({ where: { id: req.params.id }, include: { items: true } });
    if (!purchase) {
      res.status(404).json({ error: "Purchase not found" });
      return;
    }
    if (!purchase.items.length) {
      res.status(400).json({ error: "Change the opening balance from the supplier page" });
      return;
    }
    if (!input.items.some((i) => i.qty > 0)) {
      res.status(400).json({ error: "Keep at least one item (delete the purchase instead)" });
      return;
    }
    const known = new Map(purchase.items.map((i) => [i.id, i]));
    if (input.items.some((i) => i.id && !known.has(i.id))) {
      res.status(400).json({ error: "This purchase changed, open it again" });
      return;
    }
    const by = req.user?.name || null;
    await prisma.$transaction(async (tx) => {
      const moves = await tx.accStockMove.findMany({ where: { refId: purchase.id }, orderBy: { createdAt: "asc" } });
      const toGodown = moves.some((m) => m.note === "To godown");
      const perProduct = new Map<string, { oldQty: number; newQty: number; oldValue: number; newValue: number; cost: number }>();
      const row = (productId: string) => {
        let r = perProduct.get(productId);
        if (!r) perProduct.set(productId, (r = { oldQty: 0, newQty: 0, oldValue: 0, newValue: 0, cost: 0 }));
        return r;
      };
      for (const line of purchase.items) {
        const r = row(line.productId);
        r.oldQty += line.qty;
        r.oldValue += line.qty * line.unitCost;
        r.cost = line.unitCost;
      }
      const sent = new Set<string>();
      const prices = new Map<string, { sellingPrice?: number; wholesalePrice?: number }>();
      for (const item of input.items) {
        let productId: string;
        if (item.id) {
          const line = known.get(item.id)!;
          sent.add(item.id);
          productId = line.productId;
          if (item.qty === 0) await tx.accPurchaseItem.delete({ where: { id: line.id } });
          else if (item.qty !== line.qty || item.unitCost !== line.unitCost)
            await tx.accPurchaseItem.update({ where: { id: line.id }, data: { qty: item.qty, unitCost: item.unitCost } });
        } else {
          if (item.qty === 0) continue;
          if (item.newProduct) {
            const created = await tx.accProduct.create({
              data: {
                categoryId: item.newProduct.categoryId,
                name: item.newProduct.name,
                brand: item.newProduct.brand?.trim() || "",
                purchasePrice: item.unitCost,
                sellingPrice: item.sellingPrice || 0,
                wholesalePrice: item.newProduct.wholesalePrice,
                lowStockAt: 2,
                isFavourite: true,
              },
            });
            productId = created.id;
          } else {
            productId = item.productId!;
            if (!(await tx.accProduct.findUnique({ where: { id: productId }, select: { id: true } })))
              throw Object.assign(new Error("Product not found"), { status: 422 });
          }
          await tx.accPurchaseItem.create({ data: { purchaseId: purchase.id, productId, qty: item.qty, unitCost: item.unitCost } });
        }
        const r = row(productId);
        r.newQty += item.qty;
        r.newValue += item.qty * item.unitCost;
        if (item.qty > 0) r.cost = item.unitCost;
        if (item.sellingPrice || item.wholesalePrice) prices.set(productId, { sellingPrice: item.sellingPrice, wholesalePrice: item.wholesalePrice });
      }
      // Lines left out of the list are removed.
      for (const line of purchase.items) {
        if (sent.has(line.id)) continue;
        await tx.accPurchaseItem.delete({ where: { id: line.id } });
      }
      for (const [productId, r] of perProduct) {
        const delta = r.newQty - r.oldQty;
        const valueDelta = r.newValue - r.oldValue;
        const price = prices.get(productId);
        const product = await tx.accProduct.findUniqueOrThrow({ where: { id: productId } });
        if (delta < 0 && product.stockQty + delta < 0) {
          throw Object.assign(new Error(`Only ${product.stockQty} of ${product.name} left in stock, can't take off ${-delta}`), { status: 422 });
        }
        const changed = delta !== 0 || Math.abs(valueDelta) >= 0.005;
        const newStock = product.stockQty + delta;
        const onHand = Math.max(product.stockQty, 0);
        const cost = !changed
          ? product.purchasePrice
          : newStock > 0
            ? Math.max(0, round2((onHand * product.purchasePrice + valueDelta) / newStock))
            : r.cost;
        await tx.accProduct.update({
          where: { id: productId },
          data: {
            ...(delta ? { stockQty: { increment: delta } } : {}),
            ...(toGodown && delta ? { godownQty: Math.min(Math.max(product.godownQty + delta, 0), Math.max(newStock, 0)) } : {}),
            purchasePrice: cost,
            ...(price?.sellingPrice ? { sellingPrice: price.sellingPrice } : {}),
            ...(price?.wholesalePrice ? { wholesalePrice: price.wholesalePrice } : {}),
          },
        });
        if (!changed) continue;
        const own = moves.filter((m) => m.productId === productId);
        if (own.length) {
          if (r.newQty > 0) await tx.accStockMove.update({ where: { id: own[0].id }, data: { qty: r.newQty, unitCost: r.cost } });
          else await tx.accStockMove.update({ where: { id: own[0].id }, data: { qty: 0, note: "Removed from purchase" } });
          if (own.length > 1) await tx.accStockMove.deleteMany({ where: { id: { in: own.slice(1).map((m) => m.id) } } });
        } else if (r.newQty > 0) {
          await tx.accStockMove.create({
            data: {
              productId,
              kind: purchase.supplierId ? "PURCHASE" : "OPENING",
              qty: r.newQty,
              unitCost: r.cost,
              refId: purchase.id,
              note: toGodown ? "To godown" : "Added on edit",
              createdByName: by,
            },
          });
        }
      }
      const transport = {
        transportCharge: purchase.supplierId ? round2(input.transportCharge ?? purchase.transportCharge) : 0,
        transportInBill: input.transportInBill ?? purchase.transportInBill,
      };
      const total = round2(input.items.reduce((a, i) => a + i.qty * i.unitCost, 0) + billedTransport(transport));
      await tx.accPurchase.update({
        where: { id: purchase.id },
        data: {
          billNo: input.billNo,
          total,
          ...transport,
          ...(input.date && input.date !== istDateString(purchase.purchaseDate)
            ? { purchaseDate: new Date(`${input.date}T12:00:00.000+05:30`) }
            : {}),
        },
      });
    });
    res.json({ data: purchase.supplierId ? await supplierAccount(purchase.supplierId) : null });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 422) {
      res.status(422).json({ error: (error as Error).message });
      return;
    }
    next(error);
  }
});

accSuppliersRouter.get("/purchases", async (req, res, next) => {
  try {
    const range = accRange(req.query, "month");
    const purchases = await prisma.accPurchase.findMany({
      where: range.filter ? { purchaseDate: range.filter } : {},
      include: { supplier: true, items: { include: { product: { select: { name: true } } } } },
      orderBy: { purchaseDate: "desc" },
      take: 300,
    });
    res.json({
      data: purchases.map((p) => ({
        id: p.id,
        purchaseDate: p.purchaseDate,
        supplierName: p.supplier?.name || p.note || "Opening stock",
        billNo: p.billNo,
        total: p.total,
        pieces: p.items.reduce((a, i) => a + i.qty, 0),
        items: p.items.map((i) => ({ name: i.product.name, qty: i.qty, unitCost: i.unitCost })),
        createdByName: p.createdByName,
      })),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Delete a supplier (admin): their purchases and payments go, and the
 * pieces bought from them come off stock. A product left with no stock, no
 * other supplier's purchases and no sales is removed entirely; one with
 * sales history stays (with its lower stock) so old bills keep their item.
 */
accSuppliersRouter.delete("/suppliers/:id", requireAdmin, async (req, res, next) => {
  try {
    const supplier = await prisma.accSupplier.findUnique({
      where: { id: req.params.id },
      include: { purchases: { include: { items: true } } },
    });
    if (!supplier) {
      res.status(404).json({ error: "Supplier not found" });
      return;
    }
    const bought = new Map<string, number>();
    for (const p of supplier.purchases) for (const i of p.items) bought.set(i.productId, (bought.get(i.productId) || 0) + i.qty);
    const by = req.user?.name || null;
    const result = await prisma.$transaction(async (tx) => {
      let piecesRemoved = 0;
      for (const [productId, qty] of bought) {
        const removed = await takeStockOff(tx, productId, qty);
        piecesRemoved += removed;
        if (removed > 0) {
          await tx.accStockMove.create({
            data: { productId, kind: "ADJUST", qty: -removed, note: `Supplier ${supplier.name} deleted`, createdByName: by },
          });
        }
      }
      const purchaseIds = supplier.purchases.map((p) => p.id);
      await tx.accPurchase.deleteMany({ where: { id: { in: purchaseIds } } });
      await tx.accSupplier.delete({ where: { id: supplier.id } });
      const gone = await tx.accProduct.findMany({
        where: { id: { in: [...bought.keys()] }, stockQty: { lte: 0 }, saleItems: { none: {} }, purchaseItems: { none: {} } },
        select: { id: true },
      });
      await tx.accProduct.deleteMany({ where: { id: { in: gone.map((p) => p.id) } } });
      return { piecesRemoved, productsRemoved: gone.length, purchases: purchaseIds.length };
    });
    console.log(`[acc] Supplier ${supplier.name} deleted by ${by}: ${JSON.stringify(result)}`);
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
});

/* ---------------- pending cost price ---------------- */

/** Stock bought without a cost price (0), newest first. */
accSuppliersRouter.get("/pending-costs", async (_req, res, next) => {
  try {
    const items = await prisma.accPurchaseItem.findMany({
      where: { unitCost: 0 },
      include: {
        product: { select: { id: true, name: true, brand: true, stockQty: true, sellingPrice: true, wholesalePrice: true, category: { select: { name: true } } } },
        purchase: { select: { id: true, purchaseDate: true, billNo: true, supplier: { select: { id: true, name: true } } } },
      },
      orderBy: { purchase: { purchaseDate: "desc" } },
    });
    res.json({
      data: items.map((i) => ({
        id: i.id,
        qty: i.qty,
        productId: i.product.id,
        name: i.product.name,
        brand: i.product.brand,
        categoryName: i.product.category.name,
        stockQty: i.product.stockQty,
        sellingPrice: i.product.sellingPrice,
        wholesalePrice: i.product.wholesalePrice,
        purchaseId: i.purchase.id,
        purchaseDate: i.purchase.purchaseDate,
        billNo: i.purchase.billNo,
        supplier: i.purchase.supplier,
      })),
    });
  } catch (error) {
    next(error);
  }
});

/** Pending cost lines as a PDF: product details with blank boxes to fill in by pen. */
accSuppliersRouter.get("/pending-costs/pdf", async (_req, res, next) => {
  try {
    const items = await prisma.accPurchaseItem.findMany({
      where: { unitCost: 0 },
      include: {
        product: { select: { name: true, brand: true, category: { select: { name: true } } } },
        purchase: { select: { purchaseDate: true, billNo: true, supplier: { select: { name: true } } } },
      },
      orderBy: [{ purchase: { purchaseDate: "desc" } }],
    });
    const pcs = items.reduce((s, i) => s + i.qty, 0);
    const pdf = await renderAccPdf({
      title: "Pending cost price",
      subtitle: `${items.length} items · ${pcs} pcs · fill in the prices by pen`,
      sections: [
        {
          columns: [
            { key: "n", label: "#", width: 4, align: "center" },
            { key: "name", label: "Product", width: 34, keepCase: true },
            { key: "qty", label: "Qty", width: 7, align: "center" },
            { key: "cost", label: "Cost price", width: 18, writeIn: true },
            { key: "sell", label: "Selling price", width: 18, writeIn: true },
            { key: "wh", label: "Wholesale price", width: 18, writeIn: true },
          ],
          rows: items.map((i, idx) => ({
            cells: { n: String(idx + 1), name: i.product.name, qty: String(i.qty) },
            sub: {
              name: [
                [i.product.category.name, i.product.brand].filter(Boolean).join(" · "),
                i.purchase.supplier?.name || "Old stock",
                i.purchase.billNo ? `Bill ${i.purchase.billNo}` : "",
                pdfDay(i.purchase.purchaseDate),
              ]
                .filter(Boolean)
                .join(" · "),
            },
          })),
          empty: "No pending cost prices.",
        },
      ],
    });
    sendPdf(res, pdf, "pending-cost-price.pdf");
  } catch (error) {
    next(error);
  }
});

/** Fill in the cost of one pending line: purchase total, supplier's To pay and product cost follow. */
accSuppliersRouter.put("/purchase-items/:id/cost", async (req, res, next) => {
  try {
    const parsed = z
      .object({
        unitCost: z.coerce.number().gt(0, "Enter the cost price").max(10_000_000),
        sellingPrice: z.coerce.number().min(0).max(10_000_000).optional(),
        wholesalePrice: z.coerce.number().min(0).max(10_000_000).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const cost = round2(parsed.data.unitCost);
    await prisma.$transaction(async (tx) => {
      const item = await tx.accPurchaseItem.findUniqueOrThrow({ where: { id: req.params.id }, include: { product: true } });
      await tx.accPurchaseItem.update({ where: { id: item.id }, data: { unitCost: cost } });
      const all = await tx.accPurchaseItem.findMany({ where: { purchaseId: item.purchaseId } });
      const purchase = await tx.accPurchase.findUniqueOrThrow({ where: { id: item.purchaseId } });
      await tx.accPurchase.update({
        where: { id: item.purchaseId },
        data: { total: round2(all.reduce((a, i) => a + i.qty * i.unitCost, 0) + billedTransport(purchase)) },
      });
      await tx.accStockMove.updateMany({ where: { refId: item.purchaseId, productId: item.productId, unitCost: 0 }, data: { unitCost: cost } });
      // Product cost: set it if unknown, else blend with what's in stock.
      const p = item.product;
      const known = p.purchasePrice > 0;
      const onHand = Math.max(p.stockQty - item.qty, 0);
      const blended = known && onHand > 0 ? round2((onHand * p.purchasePrice + item.qty * cost) / (onHand + item.qty)) : cost;
      await tx.accProduct.update({
        where: { id: p.id },
        data: {
          purchasePrice: blended,
          ...(parsed.data.sellingPrice ? { sellingPrice: round2(parsed.data.sellingPrice) } : {}),
          ...(parsed.data.wholesalePrice ? { wholesalePrice: round2(parsed.data.wholesalePrice) } : {}),
        },
      });
    });
    res.json({ data: { ok: true } });
  } catch (error) {
    next(error);
  }
});
