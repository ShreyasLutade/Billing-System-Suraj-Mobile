import { Router, type NextFunction, type Request, type Response } from "express";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { latestBillLines } from "../lib/latestBillLines";
import { requireAdmin } from "../middleware/auth";
import { upsertSupplierByName } from "../services/suppliers";
import { buildSupplierMobilesWorkbook } from "../services/supplierStockExport";
import { buildSupplierMobilesPdf } from "../services/supplierStockPdf";
import type { SupplierMobileExportCondition } from "../services/supplierStockExport";
import { intakeKindFromNote } from "../services/stockSync";
import { buildSupplierStatement, loadSupplierLedger } from "../services/supplierStatement";
import {
  applyCreditTracked,
  applyPendingReturnCredits,
  readAppliedParts,
  settlePendingReturnCredits,
} from "../services/productReturns";
import { istDateString } from "../lib/ist";
import { binSupplier } from "../services/recycleBin";
import {
  NOT_SUPPLIER_GOT,
  SUPPLIER_GOT_PREFIX,
  SupplierMoveError,
  readSupplierGot,
  recordSupplierGot,
  recordSupplierPayment,
  undoSupplierGot,
  undoSupplierPayment,
} from "../services/supplierMoves";

export const suppliersRouter = Router();

function parseExportCondition(raw: unknown): SupplierMobileExportCondition | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().toUpperCase();
  if (value === "NEW" || value === "USED") return value;
  return null;
}

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

async function supplierLedgerStats(supplierId: string) {
  const [purchases, stockAvailable, stockSold, stockPurchased, returns, advanceSum] =
    await Promise.all([
      prisma.purchase.findMany({
        where: { supplierId },
        select: {
          totalAmount: true,
          paidAt: true,
          paidAmount: true,
          note: true,
        },
      }),
      prisma.stockItem.count({
        where: { supplierId, status: "AVAILABLE" },
      }),
      prisma.stockItem.count({
        where: { supplierId, status: "SOLD" },
      }),
      prisma.stockItem.count({
        where: { supplierId },
      }),
      prisma.productReturn.findMany({
        where: { supplierId },
        select: { amount: true, creditApplied: true },
      }),
      prisma.supplierPayment.aggregate({
        where: { supplierId, unapplied: { gt: 0 } },
        _sum: { unapplied: true },
      }),
    ]);

  let totalPurchased = 0;
  let totalPaid = 0;
  for (const purchase of purchases) {
    const amount = purchase.totalAmount || 0;
    // Purchases added by amount on Dues (no stock) count like any purchase.
    totalPurchased += amount;
    totalPaid += purchase.paidAt
      ? amount
      : Math.min(purchase.paidAmount || 0, amount);
  }

  // Returned units are credited to purchases like payments (creditApplied);
  // keep "paid" to real money and show returns on their own.
  const totalReturned = round2(returns.reduce((s, r) => s + r.amount, 0));
  const creditApplied = round2(returns.reduce((s, r) => s + r.creditApplied, 0));
  const creditUnapplied = round2(Math.max(totalReturned - creditApplied, 0));
  const owedOnPurchases = round2(Math.max(totalPurchased - totalPaid, 0));
  /** Paid more than was pending, not yet used on a purchase. */
  const advance = round2(advanceSum._sum.unapplied ?? 0);

  totalPurchased = round2(totalPurchased);
  return {
    purchaseCount: purchases.length,
    totalPurchased,
    totalPaid: round2(Math.max(totalPaid - creditApplied, 0)),
    totalReturned,
    /** Return credit + advance not yet used against a purchase (supplier owes us). */
    supplierCredit: round2(Math.max(creditUnapplied + advance - owedOnPurchases, 0)),
    /** Paid more than was pending, waiting for the next stock. */
    advance,
    // Negative when the supplier owes us (return credit / advance bigger than
    // what we owe); it is used up automatically against the next stock we add.
    outstanding: round2(owedOnPurchases - creditUnapplied - advance),
    stockAvailable,
    stockSold,
    stockPurchased,
    hasExchangeIntake: purchases.some(
      (purchase) => intakeKindFromNote(purchase.note) === "exchange",
    ),
    hasReturnIntake: purchases.some(
      (purchase) => intakeKindFromNote(purchase.note) === "return",
    ),
  };
}

const createSupplierSchema = z.object({
  name: z.string().trim().min(2, "Supplier name is required").max(100),
  phone: z.string().trim().max(15).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

const updateSupplierSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(15).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

suppliersRouter.get("/", async (_req, res, next) => {
  try {
    await settlePendingReturnCredits();
    const suppliers = await prisma.supplier.findMany({
      orderBy: { name: "asc" },
    });
    const data = await Promise.all(
      suppliers.map(async (supplier) => ({
        ...supplier,
        ...(await supplierLedgerStats(supplier.id)),
      })),
    );
    res.json({ data });
  } catch (error) {
    next(error);
  }
});

/**
 * Every mobile ever purchased (in stock or sold) with its supplier and purchase
 * date, for the Suppliers page model search ("iPhone 14" → who sold us each one).
 * Purchase price is admin only.
 */
suppliersRouter.get("/mobiles", async (req, res, next) => {
  try {
    const isAdmin = req.user?.role === "ADMIN";
    const items = await prisma.stockItem.findMany({
      where: { NOT: { kind: "ACCESSORY" } },
      include: {
        supplier: { select: { id: true, name: true } },
        purchaseItem: {
          select: {
            purchase: {
              select: {
                id: true,
                supplierId: true,
                purchaseDate: true,
                supplier: { select: { id: true, name: true } },
              },
            },
          },
        },
        productReturn: { select: { createdAt: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    // Latest sale per unit, loaded on its own (see latestBillLines).
    const sales = await latestBillLines(items.map((item) => item.id));

    const data = items.map((item) => {
      const purchase = item.purchaseItem?.purchase || null;
      const supplier = item.supplier || purchase?.supplier || null;
      const bill = sales.get(item.id)?.bill || null;
      return {
        id: item.id,
        mobileName: item.mobileName,
        platform: item.platform,
        condition: item.condition,
        storage: item.storage,
        ram: item.ram,
        color: item.color,
        // Archived units keep "IMEI~id" so the live unit can reuse the IMEI.
        imei: item.imei ? item.imei.split("~")[0] : null,
        serialNumber: item.serialNumber,
        status: item.status,
        purchasePrice: isAdmin ? item.purchasePrice : null,
        purchaseDate: (purchase?.purchaseDate || item.createdAt).toISOString(),
        supplier: supplier ? { id: supplier.id, name: supplier.name } : null,
        sale: bill ? { billId: bill.id, invoiceNumber: bill.invoiceNumber } : null,
        returned: Boolean(item.productReturn),
        // Opens /suppliers/:supplierId/purchases/:id with this unit highlighted.
        purchase: purchase
          ? { id: purchase.id, supplierId: purchase.supplierId }
          : null,
      };
    });

    res.json({ data });
  } catch (error) {
    next(error);
  }
});

/**
 * Admin Excel export of mobiles for a supplier (by name contains).
 * Example: GET /api/suppliers/export-mobiles?name=Tally&condition=NEW
 */
suppliersRouter.get("/export-mobiles", requireAdmin, async (req, res, next) => {
  try {
    const name =
      typeof req.query.name === "string" ? req.query.name.trim() : "";
    if (name.length < 1) {
      res.status(400).json({ error: "Pass ?name=SupplierName" });
      return;
    }
    const condition = parseExportCondition(req.query.condition);
    if (!condition) {
      res.status(400).json({ error: "Pass ?condition=NEW or ?condition=USED" });
      return;
    }

    const suppliers = await prisma.supplier.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
    const needle = name.toLowerCase();
    const matched = suppliers.filter((s) =>
      s.name.trim().toLowerCase().includes(needle),
    );
    if (!matched.length) {
      res.status(404).json({
        error: `No supplier matching '${name}'`,
        suppliers: suppliers.map((s) => s.name),
      });
      return;
    }

    // Prefer exact match, otherwise first contains match.
    const exact = matched.find(
      (s) => s.name.trim().toLowerCase() === needle,
    );
    const target = exact || matched[0];
    const exportFile = await buildSupplierMobilesWorkbook(
      prisma,
      target.id,
      condition,
    );

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${exportFile.filename}"`,
    );
    res.setHeader("X-Unit-Count", String(exportFile.unitCount));
    res.setHeader("X-Sold-Count", String(exportFile.soldCount));
    res.send(exportFile.buffer);
  } catch (error) {
    next(error);
  }
});

/** Admin PDF of a supplier's new / old mobiles (Export new / Export old). */
suppliersRouter.get(
  "/:id/mobiles-export",
  requireAdmin,
  async (req, res, next) => {
    try {
      const condition = parseExportCondition(req.query.condition);
      if (!condition) {
        res
          .status(400)
          .json({ error: "Pass ?condition=NEW or ?condition=USED" });
        return;
      }
      const exportFile = await buildSupplierMobilesPdf(req.params.id, condition);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${exportFile.filename}"`,
      );
      res.setHeader("X-Unit-Count", String(exportFile.unitCount));
      res.setHeader("X-Sold-Count", String(exportFile.soldCount));
      res.send(exportFile.pdf);
    } catch (error) {
      if (error instanceof Error && error.message === "SUPPLIER_NOT_FOUND") {
        res.status(404).json({ error: "Supplier not found" });
        return;
      }
      next(error);
    }
  },
);

suppliersRouter.post("/", async (req, res, next) => {
  try {
    const parsed = createSupplierSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Validation failed",
        details: parsed.error.flatten(),
      });
      return;
    }

    const supplier = await upsertSupplierByName(prisma, parsed.data.name, {
      phone: parsed.data.phone,
      address: parsed.data.address,
      notes: parsed.data.notes,
    });

    res.status(201).json({
      data: { ...supplier, ...(await supplierLedgerStats(supplier.id)) },
    });
  } catch (error) {
    next(error);
  }
});

/** A supplier's account for the Dues page: balance and every entry. */
async function supplierDueDetail(supplierId: string) {
  const ledger = await loadSupplierLedger(supplierId);
  if (!ledger) return null;
  const stats = await supplierLedgerStats(supplierId);
  const payments = await prisma.supplierPayment.findMany({
    where: { supplierId },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
    select: { id: true, appliedJson: true, purchaseId: true },
  });
  const latest = payments[0];
  // Every payment made from Dues (it records where it went) can be edited or deleted.
  const editablePayments = new Set(
    payments.filter((p) => p.appliedJson !== null && !p.purchaseId).map((p) => p.id),
  );
  const latestGot = await prisma.purchase.findFirst({
    where: { supplierId, note: { startsWith: SUPPLIER_GOT_PREFIX } },
    orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }],
    select: { id: true },
  });
  let balance = 0;
  const entries = ledger.entries.map((e, index) => {
    balance = round2(balance + e.credit - e.debit);
    return {
      key: `${e.kind}-${e.purchaseId ?? e.paymentId ?? e.gotId ?? index}`,
      kind: e.kind,
      date: e.date.toISOString(),
      particulars: e.particulars,
      detail: e.detail,
      qty: e.qty,
      /** Purchases: what you got (goods). */
      got: round2(e.credit),
      /** Payments / returned units / paid at purchase. */
      gave: round2(e.debit),
      paidNote: e.paidNote ?? null,
      method: e.method ?? null,
      paymentId: e.paymentId ?? null,
      purchaseId: e.purchaseId ?? null,
      /** Purchases added by amount: the entry id (for Edit / Undo). */
      gotId: e.gotId ?? null,
      /** Can be edited or deleted (made from Dues: a payment or a purchase by amount). */
      editable: Boolean(e.gotId) || Boolean(e.paymentId && editablePayments.has(e.paymentId)),
      balanceAfter: balance,
    };
  });
  return {
    id: ledger.supplier.id,
    name: ledger.supplier.name,
    phone: ledger.supplier.phone,
    /** What you still owe (below 0 = advance / credit: they owe you). */
    outstanding: stats.outstanding,
    advance: stats.advance,
    supplierCredit: stats.supplierCredit,
    totalPurchased: stats.totalPurchased,
    purchaseCount: stats.purchaseCount,
    /** The newest payment, when it can be undone (made from Dues). */
    undoPaymentId:
      latest && latest.appliedJson !== null && !latest.purchaseId ? latest.id : null,
    /** The newest purchase added by amount, which can be edited or undone. */
    undoGotId: latestGot?.id ?? null,
    entries,
  };
}

/** Admin: suppliers you owe (or who owe you), for the Dues page. */
suppliersRouter.get("/dues", requireAdmin, async (_req, res, next) => {
  try {
    await settlePendingReturnCredits();
    const suppliers = await prisma.supplier.findMany({
      where: { isExchange: false },
      orderBy: { name: "asc" },
      select: { id: true, name: true, phone: true },
    });
    const rows = await Promise.all(
      suppliers.map(async (supplier) => {
        const [stats, last] = await Promise.all([
          supplierLedgerStats(supplier.id),
          prisma.purchase.findFirst({
            where: { supplierId: supplier.id },
            orderBy: { purchaseDate: "desc" },
            select: { purchaseDate: true },
          }),
        ]);
        return {
          ...supplier,
          outstanding: stats.outstanding,
          advance: stats.advance,
          purchaseCount: stats.purchaseCount,
          totalPurchased: stats.totalPurchased,
          lastPurchaseDate: last?.purchaseDate.toISOString() ?? null,
        };
      }),
    );
    const open = rows
      .filter((row) => Math.abs(row.outstanding) > 0.005)
      .sort((a, b) => b.outstanding - a.outstanding);
    res.json({
      data: {
        totalOwed: round2(open.reduce((sum, r) => sum + Math.max(r.outstanding, 0), 0)),
        totalAdvance: round2(open.reduce((sum, r) => sum + Math.max(-r.outstanding, 0), 0)),
        suppliers: open,
      },
    });
  } catch (error) {
    next(error);
  }
});

/** Admin: one supplier's account for the Dues page. */
suppliersRouter.get("/:id/ledger", requireAdmin, async (req, res, next) => {
  try {
    await settlePendingReturnCredits(req.params.id);
    const detail = await supplierDueDetail(req.params.id);
    if (!detail) {
      res.status(404).json({ error: "Supplier not found" });
      return;
    }
    res.json({ data: detail });
  } catch (error) {
    next(error);
  }
});

suppliersRouter.get("/:id", async (req, res, next) => {
  try {
    await settlePendingReturnCredits(req.params.id);
    const supplier = await prisma.supplier.findUnique({
      where: { id: req.params.id },
      include: {
        purchases: {
          where: NOT_SUPPLIER_GOT,
          orderBy: { purchaseDate: "desc" },
          include: {
            items: {
              include: {
                stockItem: {
                  select: {
                    id: true,
                    mobileName: true,
                    imei: true,
                    serialNumber: true,
                    purchasePrice: true,
                    status: true,
                    color: true,
                    storage: true,
                    ram: true,
                    platform: true,
                    kind: true,
                    condition: true,
                  },
                },
              },
            },
          },
        },
        payments: { orderBy: { paidAt: "desc" } },
        stockItems: {
          where: { status: "AVAILABLE" },
          orderBy: { createdAt: "desc" },
          take: 200,
        },
      },
    });

    if (!supplier) {
      res.status(404).json({ error: "Supplier not found" });
      return;
    }

    const stats = await supplierLedgerStats(supplier.id);
    res.json({
      data: {
        ...supplier,
        ...stats,
        stockItems: supplier.stockItems.map((item) => ({
          ...item,
          suppliers: item.supplierId
            ? [supplier.name]
            : [],
        })),
      },
    });
  } catch (error) {
    next(error);
  }
});

suppliersRouter.patch("/:id", async (req, res, next) => {
  try {
    const existing = await prisma.supplier.findUnique({
      where: { id: req.params.id },
    });
    if (!existing) {
      res.status(404).json({ error: "Supplier not found" });
      return;
    }

    const parsed = updateSupplierSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Validation failed",
        details: parsed.error.flatten(),
      });
      return;
    }

    if (parsed.data.name) {
      const clash = await prisma.supplier.findFirst({
        where: {
          name: { equals: parsed.data.name.trim().replace(/\s+/g, " ") },
          NOT: { id: existing.id },
        },
      });
      if (clash) {
        res.status(409).json({ error: "Another supplier already has this name" });
        return;
      }
    }

    const supplier = await prisma.supplier.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.name
          ? { name: parsed.data.name.trim().replace(/\s+/g, " ") }
          : {}),
        ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
        ...(parsed.data.address !== undefined
          ? { address: parsed.data.address }
          : {}),
        ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
      },
    });

    res.json({
      data: { ...supplier, ...(await supplierLedgerStats(supplier.id)) },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Admin only: remove a supplier with its purchases, payments and unsold
 * phones. Refused while any of its phones is on a bill, same rule as
 * deleting a single stock unit.
 */
suppliersRouter.delete("/:id", requireAdmin, async (req, res, next) => {
  try {
    const existing = await prisma.supplier.findUnique({
      where: { id: req.params.id },
    });
    if (!existing) {
      res.status(404).json({ error: "Supplier not found" });
      return;
    }

    const stockWhere = {
      OR: [
        { supplierId: existing.id },
        { purchaseItem: { purchase: { supplierId: existing.id } } },
      ],
    };
    const soldCount = await prisma.stockItem.count({
      where: {
        AND: [
          stockWhere,
          { OR: [{ status: "SOLD" }, { billItems: { some: {} } }] },
        ],
      },
    });
    if (soldCount > 0) {
      res.status(400).json({
        error: `${soldCount} phone${soldCount === 1 ? " from this supplier is" : "s from this supplier are"} on a bill. Remove ${soldCount === 1 ? "it" : "them"} from the bill first.`,
      });
      return;
    }

    const removed = await prisma.$transaction(async (tx) => {
      const stockIds = await tx.stockItem.findMany({
        where: stockWhere,
        select: { id: true },
      });
      await binSupplier(
        tx,
        existing.id,
        stockIds.map((s) => s.id),
        req.user,
      );
      // Purchase items cascade with their stock; payments cascade with the supplier.
      const stock = await tx.stockItem.deleteMany({ where: stockWhere });
      const purchases = await tx.purchase.deleteMany({
        where: { supplierId: existing.id },
      });
      await tx.supplier.delete({ where: { id: existing.id } });
      return { stock: stock.count, purchases: purchases.count };
    });

    res.json({ data: { id: existing.id, ...removed } });
  } catch (error) {
    next(error);
  }
});

const paySupplierSchema = z.object({
  /** Omit to clear everything outstanding; otherwise any amount (more than
   *  pending is kept as advance). */
  amount: z.number().positive().finite().optional(),
  method: z.enum(["cash", "online", "na"]).optional(),
  /** Day it was paid, YYYY-MM-DD (default today; no future days). */
  paidAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
  note: z.string().trim().max(200).optional().nullable(),
});

/**
 * Admin only: pay a supplier against their outstanding. The amount is applied
 * to unpaid purchases oldest first (same fields as a per-purchase mark-paid),
 * and can never be more than what is outstanding.
 */
/** Admin only: supplier statement PDF (purchases as credit, payments as debit). */
suppliersRouter.get("/:id/statement", requireAdmin, async (req, res, next) => {
  try {
    await settlePendingReturnCredits(req.params.id);
    const statement = await buildSupplierStatement(req.params.id);
    if (!statement) {
      res.status(404).json({ error: "Supplier not found" });
      return;
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${statement.filename}"`,
    );
    res.send(statement.pdf);
  } catch (error) {
    next(error);
  }
});

/** YYYY-MM-DD (India) → when it happened: now for today, else noon that day. */
function entryMoment(day: string | null | undefined, keep?: Date) {
  const today = istDateString(new Date());
  if (day && day > today) throw new SupplierMoveError(400, "The date can't be in the future");
  if (keep && (!day || day === istDateString(keep))) return keep;
  return !day || day === today ? new Date() : new Date(`${day}T12:00:00.000+05:30`);
}

/** Runs a supplier money move; sends its error (400/404) or the updated ledger. */
async function supplierMove(
  req: Request,
  res: Response,
  next: NextFunction,
  move: (tx: Prisma.TransactionClient, supplierId: string) => Promise<unknown>,
  reply?: (result: unknown) => unknown,
) {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.findUnique({
        where: { id: req.params.id },
        select: { id: true },
      });
      if (!supplier) throw new SupplierMoveError(404, "Supplier not found");
      return move(tx, supplier.id);
    });
    res.json({ data: reply ? reply(result) : await supplierDueDetail(req.params.id) });
  } catch (error) {
    if (error instanceof SupplierMoveError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    next(error);
  }
}

function parseMove(body: unknown, res: Response) {
  const parsed = paySupplierSchema.safeParse(body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a valid amount" });
    return null;
  }
  const amountPaise =
    parsed.data.amount === undefined ? null : Math.round(parsed.data.amount * 100);
  if (amountPaise !== null && amountPaise <= 0) {
    res.status(400).json({ error: "Enter an amount above ₹0" });
    return null;
  }
  return { ...parsed.data, amountPaise };
}

suppliersRouter.post("/:id/pay", requireAdmin, async (req, res, next) => {
  const input = parseMove(req.body, res);
  if (!input) return;
  await supplierMove(
    req,
    res,
    next,
    async (tx, supplierId) => {
      await applyPendingReturnCredits(tx, supplierId);
      return recordSupplierPayment(tx, supplierId, {
        amountPaise: input.amountPaise,
        method: input.method ?? "na",
        paidAt: entryMoment(input.paidAt),
        note: input.note,
      });
    },
    (result) => result,
  );
});

/**
 * Admin: undo the latest payment to a supplier (one made from the Dues page,
 * which records where it went). Each purchase it paid goes back to unpaid by
 * that much; advance it left behind goes away.
 */
suppliersRouter.delete("/:id/payments/:paymentId", requireAdmin, async (req, res, next) => {
  await supplierMove(req, res, next, (tx, supplierId) =>
    undoSupplierPayment(tx, supplierId, req.params.paymentId),
  );
});

/** Admin: edit the latest payment (amount, Cash / Online / N/A, date, note). */
suppliersRouter.put("/:id/payments/:paymentId", requireAdmin, async (req, res, next) => {
  const input = parseMove(req.body, res);
  if (!input) return;
  if (input.amountPaise === null) {
    res.status(400).json({ error: "Enter the amount" });
    return;
  }
  await supplierMove(req, res, next, async (tx, supplierId) => {
    const old = await undoSupplierPayment(tx, supplierId, req.params.paymentId);
    return recordSupplierPayment(tx, supplierId, {
      amountPaise: input.amountPaise,
      method: input.method ?? old.method,
      paidAt: entryMoment(input.paidAt, old.paidAt),
      note: input.note,
    });
  });
});

/** Admin: a purchase added by amount + note on Dues (no stock): what you owe goes up. */
suppliersRouter.post("/:id/got", requireAdmin, async (req, res, next) => {
  const input = parseMove(req.body, res);
  if (!input) return;
  if (input.amountPaise === null) {
    res.status(400).json({ error: "Enter the amount" });
    return;
  }
  await supplierMove(req, res, next, (tx, supplierId) =>
    recordSupplierGot(tx, supplierId, {
      amountPaise: input.amountPaise!,
      method: input.method ?? "na",
      at: entryMoment(input.paidAt),
      note: input.note,
      userId: req.user?.id,
      userName: req.user?.name,
    }),
  );
});

/** Admin: undo the latest purchase added by amount. */
suppliersRouter.delete("/:id/got/:gotId", requireAdmin, async (req, res, next) => {
  await supplierMove(req, res, next, (tx, supplierId) =>
    undoSupplierGot(tx, supplierId, req.params.gotId),
  );
});

/** Admin: edit the latest purchase added by amount. */
suppliersRouter.put("/:id/got/:gotId", requireAdmin, async (req, res, next) => {
  const input = parseMove(req.body, res);
  if (!input) return;
  if (input.amountPaise === null) {
    res.status(400).json({ error: "Enter the amount" });
    return;
  }
  await supplierMove(req, res, next, async (tx, supplierId) => {
    const old = await undoSupplierGot(tx, supplierId, req.params.gotId);
    const was = readSupplierGot(old.note);
    return recordSupplierGot(tx, supplierId, {
      amountPaise: input.amountPaise!,
      method: input.method ?? was?.method ?? "na",
      at: entryMoment(input.paidAt, old.purchaseDate),
      note: input.note,
      userId: old.createdByUserId,
      userName: old.createdByName,
    });
  });
});
