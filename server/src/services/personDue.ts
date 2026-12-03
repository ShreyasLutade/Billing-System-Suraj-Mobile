import { prisma } from "../lib/prisma";
import { daysBetween, getCustomerDue, type CustomerDue } from "./customerDue";

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** "p-8518066058": a customer's combined ledger (all their bills) in due URLs. */
export const PERSON_PREFIX = "p-";

export function personPhone(id: string) {
  if (!id.startsWith(PERSON_PREFIX)) return null;
  const phone = id.slice(PERSON_PREFIX.length);
  return /^\d{10}$/.test(phone) ? phone : null;
}

/** Last 10 digits, so "+91 85180 66058" and "8518066058" are one person. */
export function phoneKey(phone: string | null | undefined) {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

/**
 * Every bill of this number that has a due story (credit at sale, You gave,
 * You got, or a khata entry), oldest first. Bills paid in full at the
 * counter are left out. Staff never see private dues.
 */
export async function personDues(phone: string, isAdmin: boolean) {
  const bills = await prisma.bill.findMany({
    where: {
      customerPhone: { endsWith: phone },
      OR: [{ withGst: false }, { noPurchase: true }],
      ...(isAdmin ? {} : { duePrivate: false }),
    },
    orderBy: [{ billDate: "asc" }, { createdAt: "asc" }],
    select: { id: true, customerPhone: true },
  });
  const dues: CustomerDue[] = [];
  for (const bill of bills) {
    if (phoneKey(bill.customerPhone) !== phone) continue;
    const due = await getCustomerDue(bill.id);
    if (!due) continue;
    const story =
      due.noPurchase ||
      due.originalDue > 0.005 ||
      due.paidTotal > 0.005 ||
      due.pending > 0.005 ||
      due.advance > 0.005;
    if (story) dues.push(due);
  }
  return dues;
}

/** Signed balance of one due: above 0 they owe you, below 0 you owe them. */
const signed = (due: CustomerDue) => round2(due.pending - due.advance);

/**
 * One ledger for a customer: every bill, "You gave" and "You got" of all
 * their dues, oldest first, with one running balance. A "You got" that was
 * split over several bills shows as one entry (shared groupId).
 */
export async function getPersonDue(phone: string, isAdmin: boolean) {
  const dues = await personDues(phone, isAdmin);
  if (!dues.length) return null;

  const paymentIds = dues.flatMap((d) => d.entries.filter((e) => e.kind === "got").map((e) => e.id));
  const groups = new Map(
    (
      await prisma.duePayment.findMany({
        where: { id: { in: paymentIds }, groupId: { not: null } },
        select: { id: true, groupId: true },
      })
    ).map((p) => [p.id, p.groupId as string]),
  );

  type Row = CustomerDue["entries"][number] & {
    billId: string;
    invoiceNumber: string;
    noPurchase: boolean;
    billTotal: number;
    productLabel: string;
    /** Payment ids behind this row (several when one payment was split). */
    partIds: string[];
  };
  const rows: Row[] = [];
  const byGroup = new Map<string, Row>();
  for (const due of dues) {
    const productLabel = due.products.map((p) => p.label).filter(Boolean).join(", ");
    for (const entry of due.entries) {
      const groupId = entry.kind === "got" ? groups.get(entry.id) : undefined;
      const existing = groupId ? byGroup.get(groupId) : undefined;
      if (existing) {
        existing.amount = round2(existing.amount + entry.amount);
        existing.partIds.push(entry.id);
        existing.photoIds = [...existing.photoIds, ...entry.photoIds];
        if (entry.delayDays !== null) {
          existing.delayDays = Math.max(existing.delayDays ?? entry.delayDays, entry.delayDays);
        }
        continue;
      }
      const row: Row = {
        ...entry,
        id: groupId ?? entry.id,
        billId: due.id,
        invoiceNumber: due.invoiceNumber,
        noPurchase: due.noPurchase,
        billTotal: due.billTotal,
        productLabel,
        partIds: [entry.id],
      };
      if (groupId) byGroup.set(groupId, row);
      rows.push(row);
    }
  }
  const order = { bill: 0, gave: 1, got: 2 } as const;
  rows.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
  let balance = 0;
  const entries = rows.map((row) => {
    balance = round2(balance + (row.kind === "got" ? -row.amount : row.amount));
    return { ...row, balanceAfter: balance };
  });

  const total = round2(dues.reduce((sum, d) => sum + signed(d), 0));
  const pending = round2(Math.max(total, 0));
  const advance = round2(Math.max(-total, 0));
  const owing = dues.filter((d) => d.pending > 0.005);
  const dueDate =
    owing
      .map((d) => d.dueDate)
      .filter((d): d is string => Boolean(d))
      .sort()[0] ?? null;
  const paidTotal = round2(dues.reduce((sum, d) => sum + d.paidTotal, 0));
  const originalDue = round2(dues.reduce((sum, d) => sum + d.originalDue, 0));
  const settled = originalDue + paidTotal > 0 && Math.abs(total) < 0.005;
  const lastGot = entries.filter((e) => e.kind === "got").at(-1);
  const latest = dues.at(-1)!;
  const bills = dues.filter((d) => !d.noPurchase);

  return {
    id: `${PERSON_PREFIX}${phone}`,
    duePrivate: dues.every((d) => d.duePrivate),
    noPurchase: bills.length === 0,
    invoiceNumber: bills.length
      ? `${bills.length} bill${bills.length === 1 ? "" : "s"}`
      : "Khata",
    customerName: latest.customerName,
    customerPhone: latest.customerPhone,
    customerAddress: latest.customerAddress,
    billDate: dues[0].billDate,
    billTotal: round2(bills.reduce((sum, d) => sum + d.billTotal, 0)),
    products: dues.flatMap((d) => d.products),
    originalDue,
    creditAtSale: round2(dues.reduce((sum, d) => sum + d.creditAtSale, 0)),
    givenTotal: round2(dues.reduce((sum, d) => sum + d.givenTotal, 0)),
    paidTotal,
    pending,
    advance,
    settled,
    dueDate,
    settledAt: settled && lastGot ? lastGot.date : null,
    delayDays:
      dueDate && pending > 0.005
        ? daysBetween(new Date(dueDate), new Date())
        : null,
    payments: entries
      .filter((e) => e.kind === "got")
      .map((e) => ({
        id: e.id,
        paidAt: e.date,
        amount: e.amount,
        method: e.method ?? "na",
        methodLabel: e.methodLabel ?? "",
        kind: e.balanceAfter <= 0.005 ? "full" : "partial",
        note: e.note,
        balanceAfter: e.balanceAfter,
        delayDays: e.delayDays,
      })),
    entries,
    /** The bills behind this ledger (for "You gave" and the bill links). */
    person: {
      phone,
      bills: dues.map((d) => ({
        id: d.id,
        invoiceNumber: d.invoiceNumber,
        noPurchase: d.noPurchase,
        billDate: d.billDate,
        balance: signed(d),
      })),
    },
  };
}
