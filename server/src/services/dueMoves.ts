import type { Bill, Prisma } from "@prisma/client";
import { chargeBalance, splitDuePayment } from "../lib/dueCharges";

type Tx = Prisma.TransactionClient;

const round = (value: number) => Number(value.toFixed(2));

/** Thrown for a request the due can't take (the message is shown as is). */
export class DueMoveError extends Error {}

/**
 * "You got" on one bill's due. Above what's owed becomes an advance (balance
 * below 0). On a real bill only the bill's own share goes on its cash /
 * online / card; the rest clears "You gave" amounts.
 */
export async function payBill(
  tx: Tx,
  bill: Bill,
  input: {
    id: string;
    amount: number;
    method: string;
    paidAt: Date;
    note: string | null;
    /** New promised date for what's left (part payment only). */
    nextDueDate?: Date | null;
    /** Same id on every part of one payment split over several bills. */
    groupId?: string | null;
  },
) {
  const amount = round(input.amount);
  if (amount <= 0) throw new DueMoveError("Enter the amount you got");
  const balance = bill.dueSettled ? 0 : bill.dueAmount;
  const left = round(balance - amount);
  const cleared = Math.abs(left) < 0.005;
  const isFull = left <= 0.005;
  const groupId = input.groupId ?? null;

  if (bill.noPurchase) {
    await tx.bill.update({
      where: { id: bill.id },
      data: {
        dueAmount: cleared ? 0 : left,
        dueSettled: cleared,
        dueSettledMethod: input.method,
        dueSettledAt: input.paidAt,
        isPartialPaid: false,
        duePayments: {
          create: {
            id: input.id,
            amount,
            method: input.method,
            kind: isFull ? "full" : "partial",
            paidAt: input.paidAt,
            chargePart: amount,
            note: input.note,
            groupId,
          },
        },
      },
    });
    return;
  }

  if (bill.withGst) throw new DueMoveError("GST invoices don't have dues");
  const { billPart, chargePart } = splitDuePayment(
    amount,
    balance,
    await chargeBalance(tx, bill.id),
  );
  const addTo = (total: number, method: string) =>
    input.method === method ? round(total + billPart) : total;
  await tx.bill.update({
    where: { id: bill.id },
    data: {
      dueAmount: cleared ? 0 : left,
      dueSettled: cleared,
      dueSettledMethod: input.method,
      dueSettledAt: input.paidAt,
      isPartialPaid: !isFull,
      // A part payment keeps the promised date unless a new one is given,
      // so the delay is still counted from what the customer promised.
      dueDate: !isFull && input.nextDueDate ? input.nextDueDate : bill.dueDate,
      cashAmount: addTo(bill.cashAmount, "cash"),
      onlineAmount: addTo(bill.onlineAmount, "online"),
      cardAmount: addTo(bill.cardAmount, "card"),
      duePayments: {
        create: {
          id: input.id,
          amount,
          method: input.method,
          kind: isFull ? "full" : "partial",
          paidAt: input.paidAt,
          chargePart,
          note: input.note,
          groupId,
          dueDateBefore: !isFull && input.nextDueDate ? bill.dueDate : null,
        },
      },
    },
  });
}

/**
 * Undo a payment on one bill: the amount goes back on the due and comes off
 * the bill's cash / online / card. Only the newest entry can be undone.
 */
export async function undoBillPayment(tx: Tx, billId: string, paymentId: string) {
  const bill = await tx.bill.findUnique({
    where: { id: billId },
    include: { duePayments: { orderBy: { paidAt: "asc" } } },
  });
  if (!bill) throw new DueMoveError("Bill not found");
  const payment = bill.duePayments.find((p) => p.id === paymentId);
  if (!payment) throw new DueMoveError("Payment not found");
  const isLatest = bill.duePayments.at(-1)?.id === payment.id;
  // Whatever payment is left newest becomes "the last payment" again.
  const previous = [...bill.duePayments].reverse().find((p) => p.id !== payment.id) ?? null;
  // Signed: undoing a payment that left an advance just shrinks it.
  const balance = round((bill.dueSettled ? 0 : bill.dueAmount) + payment.amount);
  const cleared = Math.abs(balance) < 0.005;
  await tx.duePayment.delete({ where: { id: payment.id } });

  if (bill.noPurchase) {
    await tx.bill.update({
      where: { id: bill.id },
      data: {
        dueAmount: cleared ? 0 : balance,
        dueSettled: cleared,
        dueSettledMethod: previous?.method ?? null,
        dueSettledAt: previous?.paidAt ?? null,
      },
    });
    return;
  }

  const takeBack = (total: number, method: string) =>
    payment.method === method
      ? round(Math.max(total - (payment.amount - payment.chargePart), 0))
      : total;
  const cashAmount = takeBack(bill.cashAmount, "cash");
  const onlineAmount = takeBack(bill.onlineAmount, "online");
  const cardAmount = takeBack(bill.cardAmount, "card");
  await tx.bill.update({
    where: { id: bill.id },
    data: {
      dueAmount: cleared ? 0 : balance,
      dueSettled: cleared,
      dueSettledMethod: previous?.method ?? null,
      dueSettledAt: previous?.paidAt ?? null,
      dueDate: isLatest ? (payment.dueDateBefore ?? bill.dueDate) : bill.dueDate,
      cashAmount,
      onlineAmount,
      cardAmount,
      // Same rule as a bill edit: due left and something already paid.
      isPartialPaid:
        balance > 0.005 &&
        cashAmount + onlineAmount + cardAmount + bill.financeAmount + bill.financeAmount2 > 0,
    },
  });
}

/** "You gave" on one bill's due: raises what the customer owes. */
export async function addBillCharge(
  tx: Tx,
  bill: Bill,
  input: {
    id: string;
    amount: number;
    note: string | null;
    givenAt: Date;
    dueDate: Date | null;
    createdByName: string | null;
  },
) {
  if (bill.withGst) throw new DueMoveError("GST invoices don't have dues");
  const amount = round(input.amount);
  // Signed (below 0 = advance: they paid extra / first).
  const pendingAfter = round((bill.dueSettled ? 0 : bill.dueAmount) + amount);
  const paidSoFar = bill.cashAmount + bill.onlineAmount + bill.cardAmount + bill.financeAmount;
  await tx.dueCharge.create({
    data: {
      id: input.id,
      billId: bill.id,
      amount,
      note: input.note,
      givenAt: input.givenAt,
      dueDateBefore: bill.dueDate,
      createdByName: input.createdByName,
    },
  });
  await tx.bill.update({
    where: { id: bill.id },
    data: {
      dueAmount: Math.abs(pendingAfter) < 0.005 ? 0 : pendingAfter,
      dueSettled: Math.abs(pendingAfter) < 0.005,
      isPartialPaid: pendingAfter > 0.005 && paidSoFar > 0,
      ...(input.dueDate ? { dueDate: input.dueDate } : {}),
    },
  });
}

/** Undo the latest "You gave" on one bill (only while nothing came after it). */
export async function undoBillCharge(tx: Tx, billId: string, chargeId: string) {
  const bill = await tx.bill.findUnique({
    where: { id: billId },
    include: {
      dueCharges: { orderBy: { givenAt: "asc" } },
      duePayments: { orderBy: { paidAt: "asc" } },
    },
  });
  if (!bill) throw new DueMoveError("Bill not found");
  const charge = bill.dueCharges.find((c) => c.id === chargeId);
  if (!charge) throw new DueMoveError("Entry not found");
  const lastPayment = bill.duePayments.at(-1);
  const isLatest =
    bill.dueCharges.at(-1)?.id === charge.id && !(lastPayment && lastPayment.paidAt > charge.givenAt);
  const pending = bill.dueSettled ? 0 : bill.dueAmount;
  const left = round(pending - charge.amount);
  const cleared = Math.abs(left) < 0.005;
  await tx.dueCharge.delete({ where: { id: charge.id } });
  await tx.bill.update({
    where: { id: bill.id },
    data: {
      dueAmount: cleared ? 0 : left,
      dueSettled: cleared && (bill.noPurchase || bill.duePayments.length > 0),
      isPartialPaid:
        left <= 0.005
          ? false
          : bill.cashAmount + bill.onlineAmount + bill.cardAmount + bill.financeAmount > 0,
      ...(isLatest ? { dueDate: charge.dueDateBefore } : {}),
      ...(cleared && lastPayment
        ? { dueSettledMethod: lastPayment.method, dueSettledAt: lastPayment.paidAt }
        : {}),
    },
  });
}

/** Edit a "You got": take the old one back, then record it again with the new details. */
export async function editBillPayment(
  tx: Tx,
  billId: string,
  paymentId: string,
  input: { amount: number; method: string; paidAt: Date | null; note: string | null },
) {
  const old = await tx.duePayment.findFirst({ where: { id: paymentId, billId } });
  if (!old) throw new DueMoveError("Payment not found");
  if (old.groupId) {
    const parts = await tx.duePayment.count({ where: { groupId: old.groupId } });
    if (parts > 1) {
      throw new DueMoveError("This payment was split over several bills. Delete it and add it again.");
    }
  }
  await undoBillPayment(tx, billId, paymentId);
  const bill = await tx.bill.findUniqueOrThrow({ where: { id: billId } });
  await payBill(tx, bill, {
    id: old.id,
    amount: input.amount,
    method: input.method,
    paidAt: input.paidAt ?? old.paidAt,
    note: input.note,
    groupId: old.groupId,
  });
}

/** Edit a "You gave": take the old one back, then record it again with the new details. */
export async function editBillCharge(
  tx: Tx,
  billId: string,
  chargeId: string,
  input: { amount: number; note: string | null; givenAt: Date | null; dueDate: Date | null },
) {
  const old = await tx.dueCharge.findFirst({ where: { id: chargeId, billId } });
  if (!old) throw new DueMoveError("Entry not found");
  await undoBillCharge(tx, billId, chargeId);
  const bill = await tx.bill.findUniqueOrThrow({ where: { id: billId } });
  await addBillCharge(tx, bill, {
    id: old.id,
    amount: input.amount,
    note: input.note,
    givenAt: input.givenAt ?? old.givenAt,
    dueDate: input.dueDate,
    createdByName: old.createdByName,
  });
}
