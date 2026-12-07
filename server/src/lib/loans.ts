import type { AccLoanEntry, Prisma } from "@prisma/client";
import { prisma } from "./prisma";

/**
 * Loans the owner has taken. Every BORROW is its own loan with its own
 * interest % per month. Principal payments go to the oldest loan first.
 * Interest is worked out per day on what is still unpaid, and added as an
 * INTEREST entry at the end of every 30 days from the day the money was
 * taken: pay half in the middle of a month and only half is charged from
 * that day on. Interest entries are recalculated whenever an entry is added,
 * removed or back-dated, so the account always adds up.
 */

const DAY = 86_400_000;
const IST = 19_800_000;
const CYCLE = 30;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Day number in India time (so "today" changes at midnight IST). */
export function istDay(date: Date) {
  return Math.floor((date.getTime() + IST) / DAY);
}

/** Noon (IST) of a day number. */
function dayDate(day: number) {
  return new Date(day * DAY - IST + 12 * 3_600_000);
}

type Loan = { id: string; day: number; amount: number; rate: number; paid: Array<{ day: number; amount: number }> };

function buildLoans(entries: AccLoanEntry[]) {
  const sorted = [...entries].sort((a, b) => a.date.getTime() - b.date.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
  const loans: Loan[] = sorted
    .filter((e) => e.kind === "BORROW")
    .map((e) => ({ id: e.id, day: istDay(e.date), amount: e.amount, rate: e.ratePct, paid: [] }));
  const left = (l: Loan) => l.amount - l.paid.reduce((s, p) => s + p.amount, 0);
  for (const pay of sorted.filter((e) => e.kind === "PAY_PRINCIPAL")) {
    let rest = pay.amount;
    const payDay = istDay(pay.date);
    for (const loan of loans) {
      if (rest <= 0.001) break;
      const open = left(loan);
      if (open <= 0.001) continue;
      const take = Math.min(open, rest);
      // Money paid before this loan was taken counts from the loan's first day.
      loan.paid.push({ day: Math.max(payDay, loan.day), amount: take });
      rest -= take;
    }
  }
  return loans;
}

/** What each loan should have been charged so far: one line per finished 30-day period. */
function expectedInterest(entries: AccLoanEntry[], today = istDay(new Date())) {
  const out: Array<{ loanId: string; cycle: number; amount: number; day: number }> = [];
  for (const loan of buildLoans(entries)) {
    if (!(loan.rate > 0)) continue;
    const balance = (day: number) => loan.amount - loan.paid.filter((p) => p.day <= day).reduce((s, p) => s + p.amount, 0);
    for (let k = 1; loan.day + CYCLE * k <= today; k += 1) {
      const from = loan.day + CYCLE * (k - 1);
      if (balance(from) <= 0.001) break;
      let sum = 0;
      for (let d = from; d < from + CYCLE; d += 1) sum += Math.max(0, balance(d));
      const amount = round2((sum * loan.rate) / 100 / CYCLE);
      if (amount > 0) out.push({ loanId: loan.id, cycle: k, amount, day: from + CYCLE });
    }
  }
  return out;
}

/** Bring a lender's automatic interest entries up to date. Returns the fresh entries. */
export async function syncInterest(lenderId: string, tx: Prisma.TransactionClient = prisma) {
  const entries = await tx.accLoanEntry.findMany({ where: { lenderId } });
  const want = expectedInterest(entries);
  const have = new Map(entries.filter((e) => e.kind === "INTEREST").map((e) => [`${e.loanId}:${e.cycle}`, e]));
  let changed = false;
  for (const w of want) {
    const key = `${w.loanId}:${w.cycle}`;
    const cur = have.get(key);
    have.delete(key);
    if (!cur) {
      await tx.accLoanEntry.create({
        data: { lenderId, kind: "INTEREST", amount: w.amount, loanId: w.loanId, cycle: w.cycle, date: dayDate(w.day), note: "" },
      });
      changed = true;
    } else if (Math.abs(cur.amount - w.amount) > 0.004 || istDay(cur.date) !== w.day) {
      await tx.accLoanEntry.update({ where: { id: cur.id }, data: { amount: w.amount, date: dayDate(w.day) } });
      changed = true;
    }
  }
  // Interest for money that was removed or paid earlier than first entered.
  if (have.size) {
    await tx.accLoanEntry.deleteMany({ where: { id: { in: [...have.values()].map((e) => e.id) } } });
    changed = true;
  }
  return changed ? tx.accLoanEntry.findMany({ where: { lenderId } }) : entries;
}

/** Totals for one lender. */
export function loanSummary(entries: AccLoanEntry[]) {
  const sum = (kind: string) => round2(entries.filter((e) => e.kind === kind).reduce((s, e) => s + e.amount, 0));
  const borrowed = sum("BORROW");
  const paidPrincipal = sum("PAY_PRINCIPAL");
  const interest = sum("INTEREST");
  const paidInterest = sum("PAY_INTEREST");
  const principal = round2(borrowed - paidPrincipal);
  const interestDue = round2(interest - paidInterest);

  // Interest per month on what is unpaid now, and when the next one is added.
  const today = istDay(new Date());
  let monthly = 0;
  let nextDay: number | null = null;
  for (const loan of buildLoans(entries)) {
    const left = loan.amount - loan.paid.reduce((s, p) => s + p.amount, 0);
    if (left <= 0.001) continue;
    monthly += (left * loan.rate) / 100;
    if (loan.rate > 0) {
      const next = loan.day + CYCLE * (Math.floor((today - loan.day) / CYCLE) + 1);
      if (nextDay === null || next < nextDay) nextDay = next;
    }
  }
  return {
    borrowed,
    paidPrincipal,
    principal,
    interest,
    paidInterest,
    interestDue,
    total: round2(principal + interestDue),
    paidTotal: round2(paidPrincipal + paidInterest),
    monthlyInterest: round2(monthly),
    nextInterestDate: nextDay === null ? null : dayDate(nextDay),
  };
}

/** Entries newest first, each with the amount still owed after it. */
export function loanEntriesView(entries: AccLoanEntry[]) {
  const sorted = [...entries].sort((a, b) => a.date.getTime() - b.date.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
  const rate = new Map(entries.filter((e) => e.kind === "BORROW").map((e) => [e.id, e.ratePct]));
  let owed = 0;
  return sorted
    .map((e) => {
      owed = round2(owed + (e.kind === "BORROW" || e.kind === "INTEREST" ? e.amount : -e.amount));
      return {
        id: e.id,
        kind: e.kind,
        amount: e.amount,
        ratePct: e.kind === "INTEREST" ? (rate.get(e.loanId ?? "") ?? 0) : e.ratePct,
        date: e.date,
        note: e.note,
        cycle: e.cycle,
        loanId: e.loanId,
        createdByName: e.createdByName,
        balance: owed,
      };
    })
    .reverse();
}
