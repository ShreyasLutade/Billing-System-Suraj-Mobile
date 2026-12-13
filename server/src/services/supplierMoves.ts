import type { Prisma } from "@prisma/client";
import { format } from "date-fns";
import { applyCreditTracked, applyPendingAdvances, readAppliedParts } from "./productReturns";

type Tx = Prisma.TransactionClient;

const toPaise = (value: number) => Math.round((value || 0) * 100);

/**
 * A purchase added on Dues by amount + note (no stock items) is kept as a
 * purchase with this note prefix: it raises what you owe and payments clear
 * it like any purchase. Note: `SUPPLIER_GOT:<method>:<note>`.
 */
export const SUPPLIER_GOT_PREFIX = "SUPPLIER_GOT:";

export function isSupplierGot(note?: string | null) {
  return Boolean(note?.startsWith(SUPPLIER_GOT_PREFIX));
}

export function readSupplierGot(note?: string | null) {
  if (!isSupplierGot(note)) return null;
  const rest = note!.slice(SUPPLIER_GOT_PREFIX.length);
  const cut = rest.indexOf(":");
  const method = cut >= 0 ? rest.slice(0, cut) : rest;
  return { method: method || "na", note: cut >= 0 ? rest.slice(cut + 1) : "" };
}

/** Prisma filter: purchases that are real stock (not a "You got" entry). */
export const NOT_SUPPLIER_GOT: Prisma.PurchaseWhereInput = {
  OR: [{ note: null }, { NOT: { note: { startsWith: SUPPLIER_GOT_PREFIX } } }],
};

export class SupplierMoveError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Pay a supplier: oldest unpaid first, anything extra is kept as advance. */
export async function recordSupplierPayment(
  tx: Tx,
  supplierId: string,
  input: { amountPaise: number | null; method: string; paidAt: Date; note?: string | null },
) {
  const unpaid = await tx.purchase.findMany({
    where: { supplierId, paidAt: null },
    select: { totalAmount: true, paidAmount: true, purchaseDate: true },
    orderBy: [{ purchaseDate: "asc" }, { createdAt: "asc" }],
  });
  const open = unpaid.filter((p) => toPaise(p.totalAmount) > toPaise(p.paidAmount));
  const outstandingPaise = open.reduce(
    (sum, p) => sum + toPaise(p.totalAmount) - Math.min(toPaise(p.paidAmount), toPaise(p.totalAmount)),
    0,
  );
  if (input.amountPaise === null && outstandingPaise <= 0) {
    throw new SupplierMoveError(400, "Nothing is outstanding for this supplier");
  }
  const totalPaise = input.amountPaise ?? outstandingPaise;
  const { applied, parts } = await applyCreditTracked(tx, supplierId, totalPaise);
  const againstDates = [
    ...new Set(open.slice(0, parts.length).map((p) => format(p.purchaseDate, "dd MMM yyyy"))),
  ];
  const extraPaise = totalPaise - applied;
  const note =
    input.note?.trim() ||
    [
      againstDates.length
        ? `Against purchase${againstDates.length === 1 ? "" : "s"} of ${againstDates.join(", ")}`
        : null,
      extraPaise > 0 ? `₹${(extraPaise / 100).toLocaleString("en-IN")} kept as advance` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  const payment = await tx.supplierPayment.create({
    data: {
      supplierId,
      amount: totalPaise / 100,
      method: input.method,
      paidAt: input.paidAt,
      note: note || null,
      unapplied: extraPaise / 100,
      appliedJson: JSON.stringify(parts),
    },
  });
  return {
    paymentId: payment.id,
    paid: totalPaise / 100,
    advance: extraPaise / 100,
    purchasesCleared: parts.filter((part) => part.c).length,
    outstanding: (outstandingPaise - applied) / 100,
  };
}

/** Undo the newest payment (one made from Dues): its purchases go back to unpaid. */
export async function undoSupplierPayment(tx: Tx, supplierId: string, paymentId: string) {
  const latest = await tx.supplierPayment.findFirst({
    where: { supplierId },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
  });
  if (!latest || latest.id !== paymentId) {
    throw new SupplierMoveError(400, "Only the latest payment can be changed");
  }
  if (latest.appliedJson === null || latest.purchaseId) {
    throw new SupplierMoveError(400, "This payment was made before Undo existed. Edit the purchase instead.");
  }
  for (const part of readAppliedParts(latest.appliedJson)) {
    const purchase = await tx.purchase.findUnique({
      where: { id: part.p },
      select: { id: true, paidAmount: true, totalAmount: true },
    });
    if (!purchase) continue;
    const paidPaise = Math.min(toPaise(purchase.paidAmount), toPaise(purchase.totalAmount));
    await tx.purchase.update({
      where: { id: purchase.id },
      data: { paidAmount: Math.max(paidPaise - part.a, 0) / 100, paidAt: null },
    });
  }
  await tx.supplierPayment.delete({ where: { id: latest.id } });
  return latest;
}

/** Purchase by amount: what you owe goes up (advance is used first). */
export async function recordSupplierGot(
  tx: Tx,
  supplierId: string,
  input: {
    amountPaise: number;
    method: string;
    at: Date;
    note?: string | null;
    userId?: string | null;
    userName?: string | null;
  },
) {
  const got = await tx.purchase.create({
    data: {
      supplierId,
      purchaseDate: input.at,
      totalAmount: input.amountPaise / 100,
      note: `${SUPPLIER_GOT_PREFIX}${input.method}:${(input.note || "").trim()}`,
      createdByUserId: input.userId ?? null,
      createdByName: input.userName ?? null,
    },
  });
  // Advance paid to them is used on it first, like on new stock.
  await applyPendingAdvances(tx, supplierId);
  return got;
}

/** Remove the newest purchase by amount; payments that cleared it become advance again. */
export async function undoSupplierGot(tx: Tx, supplierId: string, gotId: string) {
  const latest = await tx.purchase.findFirst({
    where: { supplierId, note: { startsWith: SUPPLIER_GOT_PREFIX } },
    orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }],
  });
  if (!latest || latest.id !== gotId) {
    throw new SupplierMoveError(400, "Only the latest purchase added here can be changed");
  }
  const totalPaise = toPaise(latest.totalAmount);
  const paidPaise = latest.paidAt ? totalPaise : Math.min(toPaise(latest.paidAmount), totalPaise);
  const payments = await tx.supplierPayment.findMany({
    where: { supplierId, appliedJson: { contains: gotId } },
    select: { id: true, unapplied: true, appliedJson: true },
  });
  let tracked = 0;
  const updates: Array<{ id: string; unapplied: number; appliedJson: string }> = [];
  for (const pay of payments) {
    const parts = readAppliedParts(pay.appliedJson);
    const mine = parts.filter((part) => part.p === gotId).reduce((s, part) => s + part.a, 0);
    if (mine <= 0) continue;
    tracked += mine;
    updates.push({
      id: pay.id,
      unapplied: (toPaise(pay.unapplied) + mine) / 100,
      appliedJson: JSON.stringify(parts.filter((part) => part.p !== gotId)),
    });
  }
  if (paidPaise > tracked) {
    throw new SupplierMoveError(
      400,
      "Part of this was settled with returned stock, so it can't be changed",
    );
  }
  for (const u of updates) {
    await tx.supplierPayment.update({
      where: { id: u.id },
      data: { unapplied: u.unapplied, appliedJson: u.appliedJson },
    });
  }
  await tx.purchase.delete({ where: { id: latest.id } });
  // Money paid on it is advance again: use it on anything still unpaid.
  await applyPendingAdvances(tx, supplierId);
  return latest;
}
