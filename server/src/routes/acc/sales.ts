import { billLinkUrl } from "../../lib/billLink";
import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { accRange, clampGodown, giveModelQty, nextAccNumber, round2, takeModelQty } from "../../lib/accShop";
import { istDateString, startOfDayIST } from "../../lib/ist";
import { wordsWhere } from "../../lib/textSearch";
import { renderAccPdf, rs, sendPdf, pdfDay, PDF_TONE, type PdfRow } from "../../services/accPdf";
import { money } from "../../services/pdf";
import { renderAccBillPdf } from "../../services/accBillPdf";
import { upsertCustomer, customerInputSchema } from "./customers";

export const accSalesRouter = Router();

const saleInclude = {
  items: true,
  customer: { include: { group: true } },
} satisfies Prisma.AccSaleInclude;

type SaleWithItems = Prisma.AccSaleGetPayload<{ include: typeof saleInclude }>;

export function serializeSale(sale: SaleWithItems) {
  return {
    id: sale.id,
    number: sale.number,
    kind: sale.kind,
    soldFrom: sale.soldFrom,
    saleDate: sale.saleDate,
    customerId: sale.customerId,
    customerName: sale.customer?.name || sale.customerName,
    customerPhone: sale.customer?.phone || sale.customerPhone,
    customerShop: sale.customer?.shopName || "",
    groupName: sale.customer?.group?.name || "",
    subtotal: sale.subtotal,
    discount: sale.discount,
    total: sale.total,
    transportCharge: sale.transportCharge,
    costTotal: sale.costTotal,
    profit: round2(sale.total - sale.transportCharge - sale.costTotal),
    cashAmount: sale.cashAmount,
    onlineAmount: sale.onlineAmount,
    dueAmount: sale.dueAmount,
    dueDate: sale.dueDate,
    note: sale.note,
    isOpening: sale.isOpening,
    voidedAt: sale.voidedAt,
    voidReason: sale.voidReason,
    createdByUserId: sale.createdByUserId,
    createdByName: sale.createdByName,
    createdAt: sale.createdAt,
    editedAt: sale.editedAt,
    editedByName: sale.editedByName,
    items: sale.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      name: item.name,
      categoryName: item.categoryName,
      model: item.model,
      soldFrom: item.soldFrom ?? sale.soldFrom ?? null,
      qty: item.qty,
      rate: item.rate,
      amount: item.amount,
    })),
  };
}

const saleSchema = z.object({
  kind: z.enum(["RETAIL", "WHOLESALE"]),
  /** Random id from the device; a double tap or retry returns the first sale. */
  clientRef: z.string().trim().min(8).max(64).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().optional(),
        /** Only for items not in the catalogue. */
        name: z.string().trim().max(120).optional(),
        /** Phone model from the product's breakdown (optional). */
        model: z.string().trim().max(60).optional(),
        /** This line came from the shop or the godown; defaults to the bill's soldFrom. */
        soldFrom: z.enum(["SHOP", "GODOWN"]).nullable().optional(),
        qty: z.coerce.number().int().min(1, "Quantity must be at least 1").max(100000),
        rate: z.coerce.number().min(0).max(10_000_000),
      }),
    )
    // No cap on how many items one bill can have.
    .min(1, "Add at least one item"),
  discount: z.coerce.number().min(0).max(10_000_000).default(0),
  transportCharge: z.coerce.number().min(0).max(10_000_000).default(0),
  cashAmount: z.coerce.number().min(0).max(10_000_000).default(0),
  onlineAmount: z.coerce.number().min(0).max(10_000_000).default(0),
  customerId: z.string().optional(),
  customer: customerInputSchema.optional(),
  customerName: z.string().trim().max(100).default(""),
  customerPhone: z.string().trim().max(15).default(""),
  /** yyyy-mm-dd: when the customer promised to pay */
  dueDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  note: z.string().trim().max(500).default(""),
  allowOutOfStock: z.boolean().default(false),
  /** Sold from the shop or the godown (optional). */
  soldFrom: z.enum(["SHOP", "GODOWN"]).nullable().optional(),
  /** yyyy-mm-dd: bill dated on an earlier day ("Custom date"); today when empty. */
  billDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

class SaleError extends Error {
  constructor(
    message: string,
    public status = 400,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

type SaleInput = z.infer<typeof saleSchema>;

/**
 * Bill lines from the request. `keepCost` holds the cost price already on an
 * edited bill, so editing a rate or quantity does not change its profit.
 */
async function buildLines(input: SaleInput, keepCost?: Map<string, number>) {
  const productIds = [...new Set(input.items.map((i) => i.productId).filter(Boolean) as string[])];
  const products = await prisma.accProduct.findMany({ where: { id: { in: productIds } }, include: { category: true } });
  const byId = new Map(products.map((p) => [p.id, p]));
  const lines = input.items.map((item) => {
    const product = item.productId ? byId.get(item.productId) : undefined;
    if (item.productId && !product) throw new SaleError("A product on this sale was removed. Refresh and try again.");
    const model = product ? item.model?.replace(/\s+/g, " ").trim() || "" : "";
    const base = product?.name || item.name;
    if (!base) throw new SaleError("Every item needs a name");
    return {
      productId: product?.id ?? null,
      name: model ? `${base} · ${model}` : base,
      model,
      soldFrom: product ? item.soldFrom ?? input.soldFrom ?? null : null,
      categoryName: product?.category.name ?? "",
      qty: item.qty,
      rate: round2(item.rate),
      amount: round2(item.qty * item.rate),
      unitCost: (product && keepCost?.get(product.id)) ?? product?.purchasePrice ?? 0,
    };
  });
  return { lines, byId };
}

type BillLine = Awaited<ReturnType<typeof buildLines>>["lines"][number];

/** Pieces per product taken from the godown (lines marked GODOWN). */
function godownNeed(lines: Array<{ productId: string | null; qty: number; soldFrom: string | null }>, billFrom?: string | null) {
  const m = new Map<string, number>();
  for (const l of lines) {
    if (l.productId && (l.soldFrom ?? billFrom) === "GODOWN") m.set(l.productId, (m.get(l.productId) || 0) + l.qty);
  }
  return m;
}

type PlaceLine = { productId: string | null; qty: number; soldFrom: string | null };

/** Pieces per product and place: { shop, godown }. Lines with no place are skipped. */
function byPlace(lines: PlaceLine[], billFrom?: string | null, noPlaceAs?: "SHOP") {
  const m = new Map<string, { shop: number; godown: number }>();
  for (const l of lines) {
    const from = l.soldFrom ?? billFrom ?? noPlaceAs ?? null;
    if (!l.productId || !from) continue;
    const e = m.get(l.productId) ?? { shop: 0, godown: 0 };
    if (from === "GODOWN") e.godown += l.qty;
    else e.shop += l.qty;
    m.set(l.productId, e);
  }
  return m;
}

/**
 * Each line must fit in the place it is sold from: a "Shop" line can't take
 * pieces that are only in the godown, and the other way round. `back` holds
 * pieces already on an edited bill (they count as available again). When the
 * total itself is short, the out-of-stock check handles it instead.
 */
async function checkPlaces(
  tx: Prisma.TransactionClient,
  lines: PlaceLine[],
  back: Map<string, { shop: number; godown: number }> = new Map(),
) {
  const short: Array<{ name: string; place: "SHOP" | "GODOWN"; have: number; qty: number; other: number }> = [];
  for (const [productId, want] of byPlace(lines)) {
    const p = await tx.accProduct.findUnique({ where: { id: productId }, select: { name: true, stockQty: true, godownQty: true } });
    if (!p) continue;
    const old = back.get(productId) ?? { shop: 0, godown: 0 };
    const godown = Math.max(0, Math.min(p.godownQty, p.stockQty)) + old.godown;
    const shop = Math.max(0, p.stockQty - Math.max(0, Math.min(p.godownQty, p.stockQty))) + old.shop;
    if (want.shop + want.godown > shop + godown) continue;
    if (want.shop > shop) short.push({ name: p.name, place: "SHOP", have: shop, qty: want.shop, other: godown });
    if (want.godown > godown) short.push({ name: p.name, place: "GODOWN", have: godown, qty: want.godown, other: shop });
  }
  if (!short.length) return;
  const s = short[0];
  throw new SaleError(
    short.length === 1
      ? s.place === "SHOP"
        ? `Only ${s.have} of ${s.name} in the shop (${s.other} in godown). Tap Godown on that item, or move stock to the shop.`
        : `Only ${s.have} of ${s.name} in the godown (${s.other} in shop). Tap Shop on that item, or move stock to the godown.`
      : `${short.length} items don't have enough pieces in the shop / godown you picked`,
    422,
    { code: "PLACE_SHORT", short },
  );
}

/** Move pieces out of (+) or back into (-) the godown count, never below zero. */
async function shiftGodown(tx: Prisma.TransactionClient, productId: string, take: number) {
  if (!take) return;
  const p = await tx.accProduct.findUnique({ where: { id: productId }, select: { godownQty: true } });
  if (!p) return;
  await tx.accProduct.update({ where: { id: productId }, data: { godownQty: Math.max(0, p.godownQty - take) } });
}

function billTotals(input: SaleInput, lines: BillLine[]) {
  const subtotal = round2(lines.reduce((s, l) => s + l.amount, 0));
  const discount = round2(Math.min(input.discount, subtotal));
  const transportCharge = input.kind === "WHOLESALE" ? round2(input.transportCharge) : 0;
  const total = round2(subtotal - discount + transportCharge);
  let cash = round2(input.cashAmount);
  const online = round2(input.onlineAmount);

  if (input.kind === "RETAIL") {
    if (cash + online === 0) cash = total;
    if (Math.abs(cash + online - total) > 0.01) {
      throw new SaleError(`Cash + online must equal the sale total ${money(total)}`);
    }
  } else {
    if (cash + online > total + 0.01) throw new SaleError("Paid amount is more than the bill total");
    if (!input.customerId && !input.customer) throw new SaleError("Choose or add the wholesale customer");
  }
  const due = input.kind === "WHOLESALE" ? round2(total - cash - online) : 0;
  const costTotal = round2(lines.reduce((s, l) => s + l.qty * l.unitCost, 0));
  return { subtotal, discount, transportCharge, total, cash, online, due, costTotal };
}

accSalesRouter.post("/sales", async (req, res, next) => {
  try {
    const parsed = saleSchema.safeParse(req.body);
    if (!parsed.success) {
      const flat = parsed.error.flatten();
      res.status(400).json({ error: Object.values(flat.fieldErrors).flat()[0] || flat.formErrors[0] || "Check the sale" });
      return;
    }
    const input = parsed.data;

    if (input.clientRef) {
      const existing = await prisma.accSale.findUnique({ where: { clientRef: input.clientRef }, include: saleInclude });
      if (existing) {
        res.json({ data: serializeSale(existing), duplicate: true });
        return;
      }
    }

    const { lines, byId } = await buildLines(input);
    const { subtotal, discount, transportCharge, total, cash, online, due, costTotal } = billTotals(input, lines);
    const by = req.user?.name || null;

    const sale = await prisma.$transaction(async (tx) => {
      let customerId: string | null = null;
      if (input.kind === "WHOLESALE") {
        customerId = input.customerId || (await upsertCustomer(tx, input.customer!)).id;
        const customer = await tx.accCustomer.findUnique({ where: { id: customerId } });
        if (!customer) throw new SaleError("Customer not found");
      }

      // Shop / Godown lines must fit in their place.
      await checkPlaces(tx, lines);

      // Take stock atomically so two counters can't sell the last unit twice.
      const short: Array<{ name: string; inStock: number; qty: number }> = [];
      const need = new Map<string, number>();
      for (const line of lines) if (line.productId) need.set(line.productId, (need.get(line.productId) || 0) + line.qty);
      for (const [productId, qty] of need) {
        const where = input.allowOutOfStock ? { id: productId } : { id: productId, stockQty: { gte: qty } };
        const updated = await tx.accProduct.updateMany({ where, data: { stockQty: { decrement: qty } } });
        if (!updated.count) {
          const p = byId.get(productId)!;
          const fresh = await tx.accProduct.findUnique({ where: { id: productId }, select: { stockQty: true } });
          short.push({ name: p.name, inStock: fresh?.stockQty ?? 0, qty });
        }
      }
      // Lines sold from the godown: those pieces leave the godown count.
      for (const [productId, qty] of godownNeed(lines)) await shiftGodown(tx, productId, qty);
      // Sold pieces come from the shop first; trim the godown only if needed.
      await clampGodown(tx);
      if (short.length) {
        throw new SaleError(
          short.length === 1
            ? `Only ${short[0].inStock} of ${short[0].name} in stock`
            : `${short.length} items don't have enough stock`,
          409,
          { code: "OUT_OF_STOCK", short },
        );
      }

      const number = await nextAccNumber(tx, input.kind);
      // Custom bill date: noon (IST) of that day; today keeps the real time.
      const billDate = input.billDate && input.billDate < istDateString() ? new Date(`${input.billDate}T12:00:00+05:30`) : undefined;
      const created = await tx.accSale.create({
        data: {
          number,
          soldFrom: input.soldFrom ?? null,
          ...(billDate ? { saleDate: billDate } : {}),
          kind: input.kind,
          customerId,
          customerName: input.kind === "RETAIL" ? input.customerName : "",
          customerPhone: input.kind === "RETAIL" ? input.customerPhone.replace(/\D/g, "") : "",
          subtotal,
          discount,
          total,
          transportCharge,
          costTotal,
          cashAmount: cash,
          onlineAmount: online,
          dueAmount: due,
          dueDate: due > 0 && input.dueDate ? new Date(`${input.dueDate}T18:00:00+05:30`) : null,
          note: input.note,
          clientRef: input.clientRef || null,
          createdByUserId: req.user?.id || null,
          createdByName: by,
          items: { create: lines },
        },
        include: saleInclude,
      });
      // Keep the phone-model breakdown in step (never below zero).
      for (const line of lines) {
        if (!line.productId || !line.model) continue;
        await takeModelQty(tx, line.productId, line.model, line.qty);
      }

      const moves = lines.filter((l) => l.productId);
      if (moves.length) {
        await tx.accStockMove.createMany({
          data: moves.map((l) => ({
            productId: l.productId!,
            kind: "SALE",
            qty: -l.qty,
            unitCost: l.unitCost,
            refId: created.id,
            createdByName: by,
          })),
        });
      }
      return created;
    });

    res.status(201).json({ data: serializeSale(sale) });
  } catch (error) {
    if (error instanceof SaleError) {
      res.status(error.status).json({ error: error.message, ...error.extra });
      return;
    }
    if ((error as { code?: string }).code === "P2002") {
      // Same clientRef raced in from a retry: hand back the saved one.
      const ref = (req.body as { clientRef?: string })?.clientRef;
      const existing = ref ? await prisma.accSale.findUnique({ where: { clientRef: ref }, include: saleInclude }) : null;
      if (existing) {
        res.json({ data: serializeSale(existing), duplicate: true });
        return;
      }
    }
    next(error);
  }
});

function salesWhere(query: Record<string, unknown>) {
  const range = accRange(query, "today");
  const kind = query.kind === "RETAIL" || query.kind === "WHOLESALE" ? query.kind : undefined;
  const q = typeof query.q === "string" ? query.q.trim() : "";
  const scope = query.scope === "customer" || query.scope === "product" || query.scope === "bill" ? query.scope : "all";
  const showVoid = query.void === "1";
  const customerSearch = (w: string): Prisma.AccSaleWhereInput[] => [
    { customerName: { contains: w } },
    { customerPhone: { contains: w } },
    { customer: { name: { contains: w } } },
    { customer: { shopName: { contains: w } } },
    { customer: { phone: { contains: w } } },
  ];
  // Every word must match (extra spaces never break the search).
  const searchFor = (w: string): Prisma.AccSaleWhereInput[] =>
    scope === "customer"
      ? customerSearch(w)
      : scope === "product"
        ? [{ items: { some: { name: { contains: w } } } }]
        : scope === "bill"
          ? [{ number: { contains: w.toUpperCase() } }]
          : [{ number: { contains: w.toUpperCase() } }, ...customerSearch(w), { items: { some: { name: { contains: w } } } }];
  const search = wordsWhere(q, searchFor);
  const where: Prisma.AccSaleWhereInput = {
    ...(range.filter ? { saleDate: range.filter } : {}),
    ...(kind ? { kind } : {}),
    ...(showVoid ? {} : { voidedAt: null }),
    // Old dues from Tally live in Dues only, not in the bills list.
    isOpening: false,
    ...(typeof query.customerId === "string" ? { customerId: query.customerId } : {}),
    ...search,
  };
  return { where, range, kind };
}

function summarize(sales: SaleWithItems[]) {
  const live = sales.filter((s) => !s.voidedAt);
  const sum = (fn: (s: SaleWithItems) => number) => round2(live.reduce((acc, s) => acc + fn(s), 0));
  const revenue = (sale: SaleWithItems) => sale.total - sale.transportCharge;
  const retail = live.filter((s) => s.kind === "RETAIL");
  const wholesale = live.filter((s) => s.kind === "WHOLESALE");
  return {
    count: live.length,
    total: sum(revenue),
    retailTotal: round2(retail.reduce((a, s) => a + revenue(s), 0)),
    retailCount: retail.length,
    wholesaleTotal: round2(wholesale.reduce((a, s) => a + revenue(s), 0)),
    wholesaleCount: wholesale.length,
    cash: sum((s) => s.cashAmount),
    online: sum((s) => s.onlineAmount),
    due: sum((s) => s.dueAmount),
    transport: sum((s) => s.transportCharge),
    discount: sum((s) => s.discount),
    profit: sum((s) => revenue(s) - s.costTotal),
    items: live.reduce((a, s) => a + s.items.reduce((b, i) => b + i.qty, 0), 0),
  };
}

accSalesRouter.get("/sales", async (req, res, next) => {
  try {
    const { where, range } = salesWhere(req.query);
    const sales = await prisma.accSale.findMany({
      where,
      include: saleInclude,
      orderBy: { saleDate: "desc" },
      take: Math.min(Number(req.query.limit) || 500, 2000),
    });
    res.json({ data: { sales: sales.map(serializeSale), summary: summarize(sales), label: range.label } });
  } catch (error) {
    next(error);
  }
});

accSalesRouter.get("/sales/pdf", async (req, res, next) => {
  try {
    const { where, range, kind } = salesWhere({ ...req.query, void: "0" });
    const sales = await prisma.accSale.findMany({ where, include: saleInclude, orderBy: { saleDate: "asc" } });
    const s = summarize(sales);
    const detailed = req.query.items === "1";
    const rows: PdfRow[] = [];
    let day = "";
    for (const sale of sales) {
      const d = istDateString(sale.saleDate);
      if (d !== day) {
        day = d;
        const daySales = sales.filter((x) => istDateString(x.saleDate) === d);
        rows.push({
          kind: "group",
          cells: {
            a: pdfDay(sale.saleDate),
            b: `${daySales.length} ${kind === "RETAIL" ? "sales" : kind === "WHOLESALE" ? "bills" : "entries"}`,
            c: rs(round2(daySales.reduce((a, x) => a + x.total - x.transportCharge, 0))),
          },
        });
      }
      const itemsText = sale.items.map((i) => `${i.qty}× ${i.name}`).join(", ");
      rows.push({
        cells: {
          number: sale.kind === "WHOLESALE" ? sale.number : "Counter",
          time: sale.saleDate.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }).toUpperCase(),
          // Shop name in bold, the person's name under it.
          party: sale.customer?.shopName || sale.customer?.name || sale.customerName || (sale.kind === "RETAIL" ? "Walk-in" : ""),
          items: detailed ? itemsText : `${sale.items.reduce((a, i) => a + i.qty, 0)} pcs`,
          transport: sale.transportCharge ? money(sale.transportCharge) : "",
          total: money(sale.total),
          cash: sale.cashAmount ? money(sale.cashAmount) : "",
          online: sale.onlineAmount ? money(sale.onlineAmount) : "",
          due: sale.dueAmount ? money(sale.dueAmount) : "",
        },
        sub: {
          number: sale.kind === "RETAIL" ? "Sale" : "Wholesale",
          party: [sale.customer?.shopName ? sale.customer.name : "", sale.customer?.group?.name].filter(Boolean).join(" · "),
          items: detailed ? "" : itemsText,
        },
        color: sale.dueAmount ? { due: PDF_TONE.red } : undefined,
      });
    }
    const pdf = await renderAccPdf({
      title: kind === "RETAIL" ? "Retail sales" : kind === "WHOLESALE" ? "Wholesale sales" : "Sales report",
      subtitle: range.label,
      landscape: true,
      summary: [
        { label: kind === "RETAIL" ? "Sales" : kind === "WHOLESALE" ? "Bills" : "Entries", value: String(s.count) },
        { label: "Total sales", value: rs(s.total), tone: "blue" },
        { label: "Retail", value: `${rs(s.retailTotal)} (${s.retailCount})` },
        { label: "Wholesale", value: `${rs(s.wholesaleTotal)} (${s.wholesaleCount})` },
        { label: "Pieces sold", value: String(s.items) },
        { label: "Transport collected", value: rs(s.transport) },
        { label: "Cash", value: rs(s.cash), tone: "green" },
        { label: "Online", value: rs(s.online), tone: "green" },
        { label: "Given on credit", value: rs(s.due), tone: "red" },
        { label: "Discount", value: rs(s.discount) },
        ...(req.user?.role === "ADMIN" ? [{ label: "Profit", value: rs(s.profit), tone: "green" as const }] : []),
      ],
      sections: [
        {
          columns: [
            { key: "number", label: "Type / bill", width: 9 },
            { key: "time", label: "Time", width: 7 },
            { key: "party", label: "Customer", width: 17 },
            { key: "items", label: "Items", width: 25 },
            { key: "transport", label: "Transport", width: 8, align: "right" },
            { key: "total", label: "Payable", width: 9, align: "right" },
            { key: "cash", label: "Cash", width: 8, align: "right" },
            { key: "online", label: "Online", width: 8, align: "right" },
            { key: "due", label: "Due", width: 8, align: "right" },
          ],
          rows,
          total: {
            number: `${s.count} ${kind === "RETAIL" ? "sales" : kind === "WHOLESALE" ? "bills" : "entries"}`,
            transport: money(s.transport),
            total: money(round2(s.total + s.transport)),
            cash: money(s.cash),
            online: money(s.online),
            due: money(s.due),
          },
          empty: "No sales in this period.",
        },
      ],
      footNote: "Cancelled entries are not included.",
    });
    sendPdf(res, pdf, `accessories-sales-${range.period}-${istDateString()}.pdf`);
  } catch (error) {
    next(error);
  }
});

accSalesRouter.get("/sales/:id", async (req, res, next) => {
  try {
    const sale = await prisma.accSale.findUnique({ where: { id: req.params.id }, include: saleInclude });
    if (!sale) {
      res.status(404).json({ error: "Bill not found" });
      return;
    }
    res.json({ data: serializeSale(sale) });
  } catch (error) {
    next(error);
  }
});

/** Bill PDF to share with the customer. */
/** The bill PDF (also used by the public bill link). */
export async function accSalePdf(id: string) {
    const sale = await prisma.accSale.findUnique({ where: { id }, include: saleInclude });
    if (!sale) return null;
    const c = sale.customer;
    const pdf = await renderAccBillPdf({
      number: sale.number,
      kind: sale.kind === "WHOLESALE" ? "WHOLESALE" : "RETAIL",
      saleDate: sale.saleDate,
      dueDate: sale.dueDate,
      voidedAt: sale.voidedAt,
      customer: {
        name: c?.name || sale.customerName,
        phone: c?.phone || sale.customerPhone,
        shopName: c?.shopName,
        address: c?.address,
        city: c?.city,
        gstin: c?.gstin,
      },
      items: sale.items.map((item) => ({
        name: item.name,
        categoryName: item.categoryName,
        qty: item.qty,
        rate: item.rate,
        amount: item.amount,
      })),
      subtotal: sale.subtotal,
      discount: sale.discount,
      total: sale.total,
      transportCharge: sale.transportCharge,
      cashAmount: sale.cashAmount,
      onlineAmount: sale.onlineAmount,
      dueAmount: sale.dueAmount,
      note: sale.note,
    });
    return { pdf, number: sale.number };
}

accSalesRouter.get("/sales/:id/pdf", async (req, res, next) => {
  try {
    const made = await accSalePdf(req.params.id);
    if (!made) {
      res.status(404).json({ error: "Bill not found" });
      return;
    }
    sendPdf(res, made.pdf, `${made.number}.pdf`);
  } catch (error) {
    next(error);
  }
});

/** A link the customer can open without logging in (see lib/billLink). */
accSalesRouter.get("/sales/:id/link", async (req, res, next) => {
  try {
    const sale = await prisma.accSale.findUnique({ where: { id: req.params.id }, select: { id: true } });
    if (!sale) {
      res.status(404).json({ error: "Bill not found" });
      return;
    }
    res.json({ data: { url: billLinkUrl(req, sale.id) } });
  } catch (error) {
    next(error);
  }
});

/**
 * Cancel a bill: stock goes back, it drops out of sales and dues. Staff can
 * void their own bills on the same day; admins any bill.
 */
accSalesRouter.post("/sales/:id/void", async (req, res, next) => {
  try {
    const reason = String(req.body?.reason || "").trim().slice(0, 200);
    const sale = await prisma.accSale.findUnique({ where: { id: req.params.id }, include: { items: true } });
    if (!sale) {
      res.status(404).json({ error: "Bill not found" });
      return;
    }
    if (sale.voidedAt) {
      res.status(400).json({ error: "This bill is already void" });
      return;
    }
    const isAdmin = req.user?.role === "ADMIN";
    const sameDay = sale.saleDate >= startOfDayIST();
    if (!isAdmin && !(sameDay && sale.createdByUserId === req.user?.id)) {
      res.status(403).json({ error: "Only an admin can cancel this bill" });
      return;
    }
    const by = req.user?.name || null;
    const updated = await prisma.$transaction(async (tx) => {
      for (const item of sale.items) {
        if (!item.productId) continue;
        const exists = await tx.accProduct.findUnique({ where: { id: item.productId }, select: { id: true } });
        if (!exists) continue;
        await tx.accProduct.update({ where: { id: item.productId }, data: { stockQty: { increment: item.qty } } });
        // Pieces taken from the godown go back to the godown.
        if ((item.soldFrom ?? sale.soldFrom) === "GODOWN") await shiftGodown(tx, item.productId, -item.qty);
        if (item.model) {
          await giveModelQty(tx, item.productId, item.model, item.qty);
        }
        await tx.accStockMove.create({
          data: {
            productId: item.productId,
            kind: "VOID",
            qty: item.qty,
            unitCost: item.unitCost,
            refId: sale.id,
            note: reason || null,
            createdByName: by,
          },
        });
      }
      return tx.accSale.update({
        where: { id: sale.id },
        data: { voidedAt: new Date(), voidReason: reason || null },
        include: saleInclude,
      });
    });
    res.json({ data: serializeSale(updated) });
  } catch (error) {
    next(error);
  }
});

/**
 * Edit a bill: items, rates, payment, due date, note and (wholesale) the
 * customer. The bill keeps its number and date. Stock moves by the
 * difference only, and dues follow automatically because balances are
 * worked out from the bills. Same rule as cancelling: staff can edit their
 * own bills on the same day; admins any bill.
 */
accSalesRouter.put("/sales/:id", async (req, res, next) => {
  try {
    const parsed = saleSchema.safeParse(req.body);
    if (!parsed.success) {
      const flat = parsed.error.flatten();
      res.status(400).json({ error: Object.values(flat.fieldErrors).flat()[0] || flat.formErrors[0] || "Check the bill" });
      return;
    }
    const input = parsed.data;
    const sale = await prisma.accSale.findUnique({ where: { id: req.params.id }, include: { items: true } });
    if (!sale) {
      res.status(404).json({ error: "Bill not found" });
      return;
    }
    if (sale.voidedAt) throw new SaleError("A cancelled bill can't be edited");
    if (sale.isOpening) throw new SaleError("Old dues can't be edited as a bill");
    if (input.kind !== sale.kind) throw new SaleError("A bill can't change between counter and wholesale");
    const isAdmin = req.user?.role === "ADMIN";
    const sameDay = sale.saleDate >= startOfDayIST();
    if (!isAdmin && !(sameDay && sale.createdByUserId === req.user?.id)) {
      throw new SaleError("Only an admin can edit this bill", 403);
    }

    const keepCost = new Map<string, number>();
    for (const item of sale.items) if (item.productId && !keepCost.has(item.productId)) keepCost.set(item.productId, item.unitCost);
    const { lines, byId } = await buildLines(input, keepCost);
    const { subtotal, discount, transportCharge, total, cash, online, due, costTotal } = billTotals(input, lines);
    const by = req.user?.name || null;
    const note = `Bill ${sale.number} edited`;

    const updated = await prisma.$transaction(async (tx) => {
      let customerId: string | null = null;
      if (input.kind === "WHOLESALE") {
        customerId = input.customerId || (await upsertCustomer(tx, input.customer!)).id;
        const customer = await tx.accCustomer.findUnique({ where: { id: customerId } });
        if (!customer) throw new SaleError("Customer not found");
      }

      // Shop / Godown lines must fit in their place (this bill's pieces count as available).
      await checkPlaces(tx, lines, byPlace(sale.items, sale.soldFrom, "SHOP"));

      // Stock moves only by what changed on the bill.
      const oldQty = new Map<string, number>();
      for (const item of sale.items) if (item.productId) oldQty.set(item.productId, (oldQty.get(item.productId) || 0) + item.qty);
      const newQty = new Map<string, number>();
      for (const line of lines) if (line.productId) newQty.set(line.productId, (newQty.get(line.productId) || 0) + line.qty);
      const short: Array<{ name: string; inStock: number; qty: number }> = [];
      for (const productId of new Set([...oldQty.keys(), ...newQty.keys()])) {
        const delta = (newQty.get(productId) || 0) - (oldQty.get(productId) || 0);
        if (!delta) continue;
        const exists = await tx.accProduct.findUnique({ where: { id: productId }, select: { stockQty: true } });
        if (!exists) continue;
        if (delta > 0) {
          const where = input.allowOutOfStock ? { id: productId } : { id: productId, stockQty: { gte: delta } };
          const done = await tx.accProduct.updateMany({ where, data: { stockQty: { decrement: delta } } });
          if (!done.count) {
            short.push({ name: byId.get(productId)?.name || "An item", inStock: exists.stockQty, qty: delta });
            continue;
          }
        } else {
          await tx.accProduct.update({ where: { id: productId }, data: { stockQty: { increment: -delta } } });
        }
        await tx.accStockMove.create({
          data: {
            productId,
            kind: delta > 0 ? "SALE" : "VOID",
            qty: -delta,
            unitCost: keepCost.get(productId) ?? byId.get(productId)?.purchasePrice ?? 0,
            refId: sale.id,
            note,
            createdByName: by,
          },
        });
      }
      // Godown follows what changed on the godown lines.
      const oldGodown = godownNeed(sale.items, sale.soldFrom);
      const newGodown = godownNeed(lines);
      for (const productId of new Set([...oldGodown.keys(), ...newGodown.keys()])) {
        await shiftGodown(tx, productId, (newGodown.get(productId) || 0) - (oldGodown.get(productId) || 0));
      }
      await clampGodown(tx);
      if (short.length) {
        throw new SaleError(
          short.length === 1
            ? `Only ${short[0].inStock} more of ${short[0].name} in stock`
            : `${short.length} items don't have enough stock`,
          409,
          { code: "OUT_OF_STOCK", short },
        );
      }
      // Phone-model breakdown: put the old pieces back, take the new ones.
      for (const item of sale.items) {
        if (!item.productId || !item.model) continue;
        await giveModelQty(tx, item.productId, item.model, item.qty);
      }
      for (const line of lines) {
        if (!line.productId || !line.model) continue;
        await takeModelQty(tx, line.productId, line.model, line.qty);
      }

      await tx.accSaleItem.deleteMany({ where: { saleId: sale.id } });
      return tx.accSale.update({
        where: { id: sale.id },
        data: {
          customerId,
          customerName: input.kind === "RETAIL" ? input.customerName : "",
          customerPhone: input.kind === "RETAIL" ? input.customerPhone.replace(/\D/g, "") : "",
          subtotal,
          discount,
          total,
          transportCharge,
          costTotal,
          cashAmount: cash,
          onlineAmount: online,
          dueAmount: due,
          dueDate: due > 0 && input.dueDate ? new Date(`${input.dueDate}T18:00:00+05:30`) : null,
          note: input.note,
          ...(input.soldFrom !== undefined ? { soldFrom: input.soldFrom } : {}),
          // Bill date changed on the edit page: noon (IST) of that day; same day keeps its time.
          ...(input.billDate && input.billDate <= istDateString() && input.billDate !== istDateString(sale.saleDate)
            ? { saleDate: new Date(`${input.billDate}T12:00:00+05:30`) }
            : {}),
          editedAt: new Date(),
          editedByName: by,
          items: { create: lines },
        },
        include: saleInclude,
      });
    });
    console.log(`[acc] Bill ${sale.number} edited by ${by}`);
    res.json({ data: serializeSale(updated) });
  } catch (error) {
    if (error instanceof SaleError) {
      res.status(error.status).json({ error: error.message, ...error.extra });
      return;
    }
    next(error);
  }
});

/**
 * Delete a bill (Cancel bill on the bill page). The customer chooses:
 *  - returnStock: the pieces go back in stock (as if never sold);
 *  - otherwise the bill goes but the stock stays reduced (goods are gone).
 * Either way it leaves sales, analytics and the customer's dues. Staff can
 * delete their own bills on the same day; admins any bill.
 */
accSalesRouter.post("/sales/:id/delete", async (req, res, next) => {
  try {
    const returnStock = req.body?.returnStock !== false;
    const sale = await prisma.accSale.findUnique({ where: { id: req.params.id }, include: { items: true } });
    if (!sale) {
      res.status(404).json({ error: "Bill not found" });
      return;
    }
    const isAdmin = req.user?.role === "ADMIN";
    const sameDay = sale.saleDate >= startOfDayIST();
    if (!isAdmin && !(sameDay && sale.createdByUserId === req.user?.id)) {
      res.status(403).json({ error: "Only an admin can delete this bill" });
      return;
    }
    const by = req.user?.name || null;
    const label = sale.kind === "WHOLESALE" ? `Bill ${sale.number}` : "Counter sale";
    // A cancelled (void) bill already gave its stock back.
    const giveBack = returnStock && !sale.voidedAt;
    await prisma.$transaction(async (tx) => {
      for (const item of sale.items) {
        if (!item.productId) continue;
        const exists = await tx.accProduct.findUnique({ where: { id: item.productId }, select: { id: true } });
        if (!exists) continue;
        if (giveBack) {
          await tx.accProduct.update({ where: { id: item.productId }, data: { stockQty: { increment: item.qty } } });
          if ((item.soldFrom ?? sale.soldFrom) === "GODOWN") await shiftGodown(tx, item.productId, -item.qty);
          if (item.model) {
            await giveModelQty(tx, item.productId, item.model, item.qty);
          }
          await tx.accStockMove.create({
            data: {
              productId: item.productId,
              kind: "VOID",
              qty: item.qty,
              unitCost: item.unitCost,
              note: `${label} deleted · stock returned`,
              createdByName: by,
            },
          });
        }
      }
      // Keep the product history readable once the bill is gone.
      await tx.accStockMove.updateMany({
        where: { refId: sale.id },
        data: {
          refId: null,
          note: giveBack ? `${label} deleted` : `${label} deleted · stock not returned`,
        },
      });
      await tx.accSale.delete({ where: { id: sale.id } });
    });
    console.log(`[acc] ${label} deleted by ${by} (${giveBack ? "stock returned" : "stock kept out"})`);
    res.json({ data: { deleted: true, stockReturned: giveBack } });
  } catch (error) {
    next(error);
  }
});
