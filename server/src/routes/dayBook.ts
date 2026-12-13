import { Router } from "express";
import { prisma } from "../lib/prisma";
import { istDateString } from "../lib/ist";
import { parseExchangeItemsJson } from "../lib/exchangeItems";

/**
 * Analytics → Day book: everything that happened in the shop on one day
 * (IST): money in by mode, who has the cash, every mobile sold, and a
 * timeline of what each person did (bills, stock, leases, expenses).
 */
export const dayBookRouter = Router();

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const NOT_WRITTEN = "Not written";

function dayRange(day: string) {
  const from = new Date(`${day}T00:00:00.000+05:30`);
  return { from, to: new Date(from.getTime() + 86_400_000) };
}

dayBookRouter.get("/", async (req, res, next) => {
  try {
    const today = istDateString(new Date());
    const asked = typeof req.query.date === "string" ? req.query.date : today;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : today;
    const { from, to } = dayRange(day);
    const inDay = { gte: from, lt: to };

    const [bills, duePayments, stock, leases, money] = await Promise.all([
      prisma.bill.findMany({
        where: { billDate: inDay, noPurchase: false },
        orderBy: { billDate: "desc" },
        select: {
          id: true,
          invoiceNumber: true,
          billDate: true,
          customerName: true,
          customerPhone: true,
          withGst: true,
          grandTotal: true,
          payableAmount: true,
          cashAmount: true,
          cashHolder: true,
          onlineAmount: true,
          cardAmount: true,
          financeAmount: true,
          financeAmount2: true,
          financeCompanyName: true,
          dueAmount: true,
          exchangeCashReturn: true,
          exchangeValue: true,
          exchangeModel: true,
          exchangeItemsJson: true,
          isExchange: true,
          createdByName: true,
          createdByRole: true,
          items: {
            select: {
              productName: true,
              color: true,
              storage: true,
              ram: true,
              imei1: true,
              serialNumber: true,
              quantity: true,
              amount: true,
              stockItem: { select: { kind: true } },
            },
          },
        },
      }),
      prisma.duePayment.findMany({
        where: { paidAt: inDay, bill: { noPurchase: false } },
        select: {
          id: true,
          amount: true,
          method: true,
          paidAt: true,
          note: true,
          bill: { select: { id: true, customerName: true } },
        },
      }),
      prisma.stockItem.findMany({
        where: { createdAt: inDay },
        select: {
          id: true,
          kind: true,
          condition: true,
          mobileName: true,
          storage: true,
          purchasePrice: true,
          createdByName: true,
          createdAt: true,
          purchaseItem: { select: { purchase: { select: { note: true } } } },
        },
      }),
      prisma.lease.findMany({
        where: { createdAt: inDay },
        select: { id: true, customerName: true, mobileName: true, createdByName: true, createdAt: true },
      }),
      prisma.moneyEntry.findMany({
        where: { entryDate: inDay, kind: { not: "OPENING" } },
        select: {
          id: true,
          book: true,
          kind: true,
          amount: true,
          category: true,
          method: true,
          note: true,
          createdByName: true,
          createdAt: true,
        },
      }),
    ]);

    // Sales (GST invoices have no payment split; they're listed, not summed).
    const sales = bills.filter((b) => !b.withGst);
    const sum = (pick: (b: (typeof sales)[number]) => number) =>
      round2(sales.reduce((total, b) => total + (pick(b) || 0), 0));
    const cash = sum((b) => b.cashAmount);
    const online = sum((b) => b.onlineAmount);
    const card = sum((b) => b.cardAmount);
    const finance = sum((b) => b.financeAmount + b.financeAmount2);
    const due = sum((b) => Math.max(b.dueAmount, 0));
    const total = sum((b) => b.payableAmount || b.grandTotal);
    const exchangeCash = sum((b) => b.exchangeCashReturn);

    const dueCash = round2(
      duePayments.filter((p) => p.method === "cash").reduce((s, p) => s + p.amount, 0),
    );
    const dueOnline = round2(
      duePayments.filter((p) => p.method === "online").reduce((s, p) => s + p.amount, 0),
    );
    const isCashOut = (m: (typeof money)[number]) =>
      (m.book === "EXPENSE" && m.method === "cash") || (m.book === "CASH" && m.kind === "OUT");
    const expensesCash = round2(money.filter(isCashOut).reduce((s, m) => s + m.amount, 0));
    const cashBookIn = round2(
      money.filter((m) => m.book === "CASH" && m.kind === "IN").reduce((s, m) => s + m.amount, 0),
    );

    // Who has the cash from today's sales.
    const holders = new Map<string, { name: string; amount: number; bills: number }>();
    for (const bill of sales) {
      if (bill.cashAmount <= 0) continue;
      const name = bill.cashHolder?.trim() || bill.createdByName || NOT_WRITTEN;
      const key = name.toLowerCase();
      const row = holders.get(key) ?? { name, amount: 0, bills: 0 };
      row.amount = round2(row.amount + bill.cashAmount);
      row.bills += 1;
      holders.set(key, row);
    }

    // What each person did today.
    type Person = { name: string; bills: number; sold: number; cash: number; stock: number; leases: number };
    const people = new Map<string, Person>();
    const person = (raw: string | null) => {
      const name = raw?.trim() || "Unknown";
      const key = name.toLowerCase();
      let row = people.get(key);
      if (!row) {
        row = { name, bills: 0, sold: 0, cash: 0, stock: 0, leases: 0 };
        people.set(key, row);
      }
      return row;
    };
    for (const bill of bills) {
      const row = person(bill.createdByName);
      row.bills += 1;
      if (!bill.withGst) {
        row.sold = round2(row.sold + (bill.payableAmount || bill.grandTotal));
        row.cash = round2(row.cash + bill.cashAmount);
      }
    }
    for (const unit of stock) person(unit.createdByName).stock += 1;
    for (const lease of leases) person(lease.createdByName).leases += 1;

    const label = (i: (typeof bills)[number]["items"][number]) =>
      [i.productName, i.color, i.storage, i.ram].filter(Boolean).join(" ");

    // Timeline, newest first.
    type Event = { id: string; at: string; type: string; who: string | null; title: string; detail: string; amount: number | null; link: string | null };
    const events: Event[] = [
      ...bills.map((b) => ({
        id: `bill-${b.id}`,
        at: b.billDate.toISOString(),
        type: b.withGst ? "gst" : "bill",
        who: b.createdByName,
        title: `${b.withGst ? "GST invoice" : "Sold"} · ${b.items.map(label).join(", ") || "Bill"}`,
        detail: `${b.customerName} · ${b.invoiceNumber}`,
        amount: round2(b.payableAmount || b.grandTotal),
        link: `/bills/${b.id}`,
      })),
      ...duePayments.map((p) => ({
        id: `due-${p.id}`,
        at: p.paidAt.toISOString(),
        type: "due",
        who: null,
        title: `Due collected · ${p.method === "na" ? "N/A" : p.method}`,
        detail: [p.bill.customerName, p.note].filter(Boolean).join(" · "),
        amount: round2(p.amount),
        link: `/dues/${p.bill.id}`,
      })),
      ...stockEvents(stock),
      ...leases.map((l) => ({
        id: `lease-${l.id}`,
        at: l.createdAt.toISOString(),
        type: "lease",
        who: l.createdByName,
        title: `Lease · ${l.mobileName || "Mobile"}`,
        detail: l.customerName,
        amount: null,
        link: `/leases/${l.id}`,
      })),
      ...money.map((m) => ({
        id: `money-${m.id}`,
        at: m.createdAt.toISOString(),
        type: m.book === "EXPENSE" ? "expense" : m.kind === "OUT" ? "cash-out" : "cash-in",
        who: m.createdByName,
        title:
          m.book === "EXPENSE"
            ? `Expense · ${m.category || "Other"}`
            : `${m.book === "CASH" ? "Cash" : "Online"} ${m.kind === "OUT" ? "given" : "got"}`,
        detail: [m.method === "cash" ? "Paid in cash" : m.method, m.note].filter(Boolean).join(" · "),
        amount: round2(m.amount),
        link: null,
      })),
    ].sort((a, b) => b.at.localeCompare(a.at));

    res.json({
      data: {
        date: day,
        isToday: day === today,
        totals: {
          bills: sales.length,
          gstInvoices: bills.length - sales.length,
          mobiles: sales.reduce(
            (n, b) => n + b.items.filter((i) => i.stockItem?.kind !== "ACCESSORY").reduce((q, i) => q + (i.quantity || 1), 0),
            0,
          ),
          total,
          cash,
          online,
          card,
          finance,
          due,
        },
        cashFlow: {
          sales: cash,
          dues: dueCash,
          cashBookIn,
          exchangePaid: exchangeCash,
          expenses: expensesCash,
          net: round2(cash + dueCash + cashBookIn - exchangeCash - expensesCash),
          duesOnline: dueOnline,
        },
        holders: [...holders.values()].sort((a, b) => b.amount - a.amount),
        sales: bills.map((b) => {
          const exchanges = parseExchangeItemsJson(b.exchangeItemsJson);
          return {
            id: b.id,
            invoiceNumber: b.invoiceNumber,
            at: b.billDate.toISOString(),
            customerName: b.customerName,
            customerPhone: b.customerPhone,
            withGst: b.withGst,
            total: round2(b.payableAmount || b.grandTotal),
            cash: round2(b.cashAmount),
            cashHolder: b.cashAmount > 0 ? b.cashHolder?.trim() || b.createdByName || NOT_WRITTEN : null,
            online: round2(b.onlineAmount),
            card: round2(b.cardAmount),
            finance: round2(b.financeAmount + b.financeAmount2),
            financeCompany: b.financeCompanyName,
            due: round2(Math.max(b.dueAmount, 0)),
            exchangeCash: round2(b.exchangeCashReturn),
            exchange: b.isExchange
              ? (exchanges.length ? exchanges.map((e) => e.model) : [b.exchangeModel]).filter(Boolean).join(", ")
              : null,
            createdByName: b.createdByName,
            items: b.items.map((i) => ({
              label: label(i),
              id: i.imei1 || i.serialNumber || null,
              accessory: i.stockItem?.kind === "ACCESSORY",
              amount: round2(i.amount),
            })),
          };
        }),
        people: [...people.values()].sort((a, b) => b.sold - a.sold || b.bills - a.bills),
        events,
      },
    });
  } catch (error) {
    next(error);
  }
});

/** Stock added: one event per add (same person, same minute, same model grouped). */
function stockEvents(
  stock: Array<{
    id: string;
    kind: string;
    condition: string;
    mobileName: string;
    storage: string;
    purchasePrice: number;
    purchaseItem: { purchase: { note: string | null } } | null;
    createdByName: string | null;
    createdAt: Date;
  }>,
) {
  const groups = new Map<string, { first: (typeof stock)[number]; count: number; cost: number }>();
  for (const unit of stock) {
    const key = [unit.createdByName, unit.createdAt.toISOString().slice(0, 16), unit.mobileName, unit.kind].join("|");
    const row = groups.get(key) ?? { first: unit, count: 0, cost: 0 };
    row.count += 1;
    row.cost = round2(row.cost + unit.purchasePrice);
    groups.set(key, row);
  }
  return [...groups.values()].map(({ first, count, cost }) => {
    const exchange = (first.purchaseItem?.purchase.note ?? "").toUpperCase().includes("EXCHANGE");
    return {
      id: `stock-${first.id}`,
      at: first.createdAt.toISOString(),
      type: "stock",
      who: first.createdByName,
      title: `${exchange ? "Exchange phone in stock" : "Stock added"} · ${first.mobileName}${first.storage ? ` ${first.storage}` : ""}`,
      detail: `${count} ${first.kind === "ACCESSORY" ? "pc" : "unit"}${count === 1 ? "" : "s"} · ${first.condition === "USED" ? "Second-hand" : "New"}`,
      amount: cost,
      link: null,
    };
  });
}
