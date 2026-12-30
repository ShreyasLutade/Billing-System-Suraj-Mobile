import { Router } from "express";
import {
  differenceInCalendarDays,
  endOfDay,
  startOfDay,
  subDays,
  subMonths,
  subWeeks,
} from "date-fns";
import { prisma } from "../lib/prisma";
import { endOfDayIST, istDateString } from "../lib/ist";
import {
  getPeriodRange,
  isActivityPeriod,
  customPeriodLabel,
  parseDayParam,
  periodLabel,
  toDateFilter,
  type ActivityPeriod,
  type PeriodRange,
} from "../lib/period";
import { EXCHANGE_NOTE_PREFIX, RETURN_NOTE_PREFIX } from "../services/stockSync";
import {
  buildCustomerPayoutsPdf,
  loadCustomerPayouts,
} from "../services/customerPayouts";

export const analyticsRouter = Router();

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Period-over-period % change. Returns null when the baseline is too weak to compare. */
function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous <= 0) return null;

  const raw = ((current - previous) / previous) * 100;
  if (!Number.isFinite(raw)) return null;

  // Near-zero prior periods produce absurd values (e.g. 184832%).
  // Hide those instead of claiming a meaningful trend.
  if (Math.abs(raw) > 1000) return null;

  return round2(raw);
}

function pct(part: number, total: number) {
  if (total <= 0) return 0;
  return round2((part / total) * 100);
}

type BillItemRow = {
  productName: string;
  quantity: number;
  rate: number;
  stockItemId: string | null;
  stockItem: { purchasePrice: number; repairCost?: number | null; kind?: string | null } | null;
};

type BillRow = {
  id: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  billDate: Date;
  grandTotal: number;
  payableAmount: number;
  companyDiscount?: number;
  cashAmount: number;
  onlineAmount: number;
  cardAmount: number;
  financeAmount: number;
  financeAmount2: number;
  dueAmount: number;
  dueDate?: Date | null;
  dueSettled?: boolean;
  financeCompanyName?: string | null;
  financeCompanyName2?: string | null;
  isExchange?: boolean;
  exchangeValue?: number | null;
  items: BillItemRow[];
  /** Dues paid later. Settling a due also adds it to the bill's cash /
   *  online / card, so these are taken back out to get what was paid at sale. */
  duePayments?: Array<{ amount: number; method: string; chargePart?: number }>;
};

type PayMethod = "cash" | "online" | "card";

/** A due paid in the period: money received that day, for an older (or same-day) bill, or for a person's due with no bill. */
type DueCollection = {
  id: string;
  billId: string;
  invoiceNumber: string;
  customerName: string;
  billDate: Date;
  billTotal: number;
  noBill: boolean;
  paidAt: Date;
  method: PayMethod;
  amount: number;
};

/** Cash / online / card paid when the bill was made (without later due payments). */
function paidAtSale(bill: BillRow) {
  const later = { cash: 0, online: 0, card: 0 };
  for (const payment of bill.duePayments ?? []) {
    if (payment.method === "cash" || payment.method === "online" || payment.method === "card") {
      // Only the part paid against the bill went on its cash / online / card.
      later[payment.method] += Number(payment.amount || 0) - Number(payment.chargePart || 0);
    }
  }
  return {
    cash: round2(Math.max(Number(bill.cashAmount || 0) - later.cash, 0)),
    online: round2(Math.max(Number(bill.onlineAmount || 0) - later.online, 0)),
    card: round2(Math.max(Number(bill.cardAmount || 0) - later.card, 0)),
  };
}

function isStockMobile(item: BillItemRow) {
  return Boolean(item.stockItemId || item.stockItem);
}

function splitBillItems(items: BillItemRow[]) {
  let mobileSales = 0;
  let accessorySales = 0;
  let accessoryQty = 0;
  let cost = 0;
  /** Margin on accessories sold on their own (selling price − what they cost). */
  let accessoryProfit = 0;
  const mobileNames: string[] = [];
  const addOns: { name: string; price: number }[] = [];
  const hasPhone = items.some((i) => isStockMobile(i) && i.stockItem?.kind !== "ACCESSORY");
  /** Accessories sold on their own (no phone on the bill), grouped by name. */
  const accessoryLines = new Map<string, { name: string; quantity: number; amount: number }>();

  for (const item of items) {
    const amount = round2(Number(item.rate || 0) * Number(item.quantity || 1));
    if (isStockMobile(item) && item.stockItem?.kind === "ACCESSORY" && !hasPhone) {
      // Over-the-counter accessory: its own revenue and margin, not a "phone".
      const key = item.productName.trim().toLowerCase();
      const line = accessoryLines.get(key) ?? { name: item.productName.trim(), quantity: 0, amount: 0 };
      line.quantity += Number(item.quantity || 1);
      line.amount = round2(line.amount + amount);
      accessoryLines.set(key, line);
      accessorySales += amount;
      accessoryQty += Number(item.quantity || 1);
      accessoryProfit += amount - Number(item.stockItem?.purchasePrice || 0);
    } else if (isStockMobile(item)) {
      mobileSales += amount;
      // Repair money spent on the phone is part of its cost.
      cost += Number(item.stockItem?.purchasePrice || 0) + Number(item.stockItem?.repairCost || 0);
      if (item.productName) {
        // Add-ons sold with a phone are listed under it, not as extra phones.
        if (item.stockItem?.kind === "ACCESSORY") addOns.push({ name: item.productName, price: amount });
        else mobileNames.push(item.productName);
      }
    } else {
      accessorySales += amount;
      accessoryQty += Number(item.quantity || 1);
    }
  }

  return {
    mobileSales: round2(mobileSales),
    accessorySales: round2(accessorySales),
    accessoryQty,
    accessoryProfit: round2(accessoryProfit),
    cost: round2(cost),
    mobileNames,
    addOns,
    accessoryLines: [...accessoryLines.values()],
  };
}

function summarizeBills(bills: BillRow[], collections: DueCollection[] = []) {
  const summary = bills.reduce(
    (acc, bill) => {
      const finance =
        Number(bill.financeAmount || 0) + Number(bill.financeAmount2 || 0);
      const payable = bill.payableAmount || bill.grandTotal;
      const companyDiscount = Number(bill.companyDiscount || 0);
      const split = splitBillItems(bill.items);
      const atSale = paidAtSale(bill);
      acc.sales += split.mobileSales;
      acc.payable += payable;
      acc.cash += atSale.cash;
      acc.online += atSale.online;
      acc.card += atSale.card;
      acc.finance += finance;
      acc.due += bill.dueAmount;
      acc.cost += split.cost;
      if (split.mobileSales > 0 || split.cost > 0) {
        acc.profit += split.mobileSales + companyDiscount - split.cost;
      }
      acc.profit += split.accessoryProfit;
      acc.accessoriesRevenue += split.accessorySales;
      acc.accessoriesSold += split.accessoryQty;
      acc.bills += 1;
      return acc;
    },
    {
      sales: 0,
      payable: 0,
      cash: 0,
      online: 0,
      card: 0,
      finance: 0,
      due: 0,
      cost: 0,
      profit: 0,
      accessoriesRevenue: 0,
      accessoriesSold: 0,
      bills: 0,
    },
  );

  // Dues received in the period count on the day they were paid.
  const dueReceived = { cash: 0, online: 0, card: 0 };
  for (const collection of collections) {
    summary[collection.method] += collection.amount;
    dueReceived[collection.method] += collection.amount;
  }

  const mixTotal =
    summary.cash +
    summary.online +
    summary.card +
    summary.finance +
    summary.due;

  return {
    sales: round2(summary.sales),
    payable: round2(summary.payable),
    cash: round2(summary.cash),
    online: round2(summary.online),
    card: round2(summary.card),
    finance: round2(summary.finance),
    due: round2(summary.due),
    // Already counted in cash / online / card above.
    dueReceived: {
      total: round2(dueReceived.cash + dueReceived.online + dueReceived.card),
      cash: round2(dueReceived.cash),
      online: round2(dueReceived.online),
      card: round2(dueReceived.card),
    },
    bills: summary.bills,
    cost: round2(summary.cost),
    profit: round2(summary.profit),
    accessoriesRevenue: round2(summary.accessoriesRevenue),
    accessoriesSold: summary.accessoriesSold,
    collected: round2(
      summary.cash + summary.online + summary.card + summary.finance,
    ),
    mixTotal: round2(mixTotal),
    shares: {
      cash: pct(summary.cash, mixTotal),
      online: pct(summary.online, mixTotal),
      card: pct(summary.card, mixTotal),
      finance: pct(summary.finance, mixTotal),
      due: pct(summary.due, mixTotal),
    },
  };
}

/** A row in the period's bills list: a sale, or a replacement / return. */
type PeriodBillRow = {
  /** Bill to open. */
  id: string;
  /** Unique row key (return entries share their bill's id). */
  entryId: string;
  kind: "SALE" | "REPLACED" | "RETURNED";
  refundMethod?: "cash" | "online";
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  billDate: string;
  productLabel: string;
  costPrice: number;
  sellingPrice: number;
  companyDiscount: number;
  exchangeValue: number;
  profit: number;
  /** Accessories sold together with the phone. */
  addOns?: { name: string; price: number }[];
};

function mapPeriodBills(bills: BillRow[]): PeriodBillRow[] {
  return bills
    .map((bill): PeriodBillRow | null => {
      const split = splitBillItems(bill.items);
      if (split.mobileSales <= 0 && split.cost <= 0) return null;
      const companyDiscount = round2(bill.companyDiscount || 0);
      const sellingPrice = round2(split.mobileSales + companyDiscount);
      const exchangeValue =
        bill.isExchange && Number(bill.exchangeValue || 0) > 0
          ? round2(Number(bill.exchangeValue || 0))
          : 0;
      const productLabel =
        split.mobileNames.length === 0
          ? "—"
          : split.mobileNames.length === 1
            ? split.mobileNames[0]
            : `${split.mobileNames[0]} +${split.mobileNames.length - 1} more`;

      return {
        id: bill.id,
        entryId: bill.id,
        kind: "SALE",
        invoiceNumber: bill.invoiceNumber,
        customerName: bill.customerName,
        customerPhone: bill.customerPhone,
        billDate: bill.billDate.toISOString(),
        productLabel,
        costPrice: split.cost,
        sellingPrice,
        companyDiscount,
        exchangeValue,
        profit: round2(sellingPrice - split.cost),
        ...(split.addOns.length ? { addOns: split.addOns } : {}),
      };
    })
    .filter((row): row is PeriodBillRow => Boolean(row));
}

/** One accessory sold on its own: a line of a bill that has no phone on it. */
export type AccessorySaleRow = {
  /** Bill to open. */
  id: string;
  entryId: string;
  invoiceNumber: string;
  customerName: string;
  billDate: string;
  name: string;
  quantity: number;
  /** What the customer paid (or owes) for this line. */
  amount: number;
  /** The bill still has money pending. */
  onDue: boolean;
};

function mapAccessorySales(bills: BillRow[]): AccessorySaleRow[] {
  return bills.flatMap((bill) => {
    const split = splitBillItems(bill.items);
    // Add-ons sold with a phone are listed under that phone instead.
    if (split.mobileNames.length > 0) return [];
    return split.accessoryLines.map((line) => ({
      id: bill.id,
      entryId: `${bill.id}:${line.name.toLowerCase()}`,
      invoiceNumber: bill.invoiceNumber,
      customerName: bill.customerName,
      billDate: bill.billDate.toISOString(),
      name: line.name,
      quantity: line.quantity,
      amount: line.amount,
      onDue: bill.dueAmount > 0,
    }));
  });
}

function financeLabel(bill: BillRow) {
  return [bill.financeCompanyName, bill.financeCompanyName2]
    .map((name) => name?.trim())
    .filter(Boolean)
    .join(" + ");
}

/**
 * Rows behind the Cash / Online / Card / Finance / Due cards: one per bill
 * (what was paid at sale) plus one per due received in the period
 * (`kind: "DUE_RECEIVED"`, dated when it was paid).
 */
function mapPaymentSources(bills: BillRow[], collections: DueCollection[] = []) {
  const sales = bills.map((bill) => {
    const finance =
      Number(bill.financeAmount || 0) + Number(bill.financeAmount2 || 0);
    const atSale = paidAtSale(bill);
    return {
      id: bill.id,
      entryId: bill.id,
      kind: "SALE" as const,
      invoiceNumber: bill.invoiceNumber,
      customerName: bill.customerName,
      billDate: bill.billDate.toISOString(),
      paidAt: null as string | null,
      billTotal: round2(bill.payableAmount || bill.grandTotal),
      cashAmount: atSale.cash,
      onlineAmount: atSale.online,
      cardAmount: atSale.card,
      financeAmount: round2(finance),
      financeLabel: financeLabel(bill) || null,
      dueAmount: round2(bill.dueAmount || 0),
      dueDate: bill.dueDate ? bill.dueDate.toISOString() : null,
    };
  });
  const received = collections.map((c) => ({
    id: c.billId,
    entryId: c.id,
    kind: "DUE_RECEIVED" as const,
    invoiceNumber: c.invoiceNumber,
    customerName: c.customerName,
    billDate: c.billDate.toISOString(),
    paidAt: c.paidAt.toISOString(),
    billTotal: c.billTotal,
    noBill: c.noBill,
    cashAmount: c.method === "cash" ? c.amount : 0,
    onlineAmount: c.method === "online" ? c.amount : 0,
    cardAmount: c.method === "card" ? c.amount : 0,
    financeAmount: 0,
    financeLabel: null,
    dueAmount: 0,
    dueDate: null,
  }));
  return [...sales, ...received];
}

/** Dues paid in the period by cash / online / card: shop bills and dues with no bill. */
async function loadDueCollections(
  paidAtFilter: ReturnType<typeof toDateFilter>,
): Promise<DueCollection[]> {
  const rows = await prisma.duePayment.findMany({
    where: {
      method: { in: ["cash", "online", "card"] },
      amount: { gt: 0 },
      bill: { OR: [{ withGst: false }, { noPurchase: true }] },
      ...(paidAtFilter ? { paidAt: paidAtFilter } : {}),
    },
    orderBy: { paidAt: "desc" },
    select: {
      id: true,
      amount: true,
      method: true,
      paidAt: true,
      bill: {
        select: {
          id: true,
          invoiceNumber: true,
          customerName: true,
          billDate: true,
          payableAmount: true,
          grandTotal: true,
          noPurchase: true,
        },
      },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    billId: row.bill.id,
    invoiceNumber: row.bill.invoiceNumber,
    customerName: row.bill.customerName,
    billDate: row.bill.billDate,
    billTotal: round2(row.bill.payableAmount || row.bill.grandTotal),
    noBill: row.bill.noPurchase,
    paidAt: row.paidAt,
    method: row.method as PayMethod,
    amount: round2(row.amount),
  }));
}

async function loadPeriodBills(
  billDateFilter: ReturnType<typeof toDateFilter>,
) {
  return prisma.bill.findMany({
    where: {
      withGst: false,
      noPurchase: false,
      ...(billDateFilter ? { billDate: billDateFilter } : {}),
    },
    orderBy: [{ billDate: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      invoiceNumber: true,
      customerName: true,
      customerPhone: true,
      billDate: true,
      grandTotal: true,
      payableAmount: true,
      companyDiscount: true,
      cashAmount: true,
      onlineAmount: true,
      cardAmount: true,
      financeAmount: true,
      financeAmount2: true,
      financeCompanyName: true,
      financeCompanyName2: true,
      dueAmount: true,
      dueDate: true,
      isExchange: true,
      exchangeValue: true,
      items: {
        select: {
          productName: true,
          quantity: true,
          rate: true,
          stockItemId: true,
          stockItem: { select: { purchasePrice: true, repairCost: true, kind: true } },
        },
      },
      duePayments: { select: { amount: true, method: true, chargePart: true } },
    },
  });
}

/**
 * Replace / Return entries made in the period (by the day they were made).
 *
 * Return: the customer got `refundAmount` back and the unit went to the
 * supplier, who credits its cost → revenue −refund, profit −refund +cost.
 * Replace: a swap — revenue and profit don't change; listed for the record.
 * Entries from before Replace / Return existed (kind null) change nothing.
 */
async function loadReturns(dateFilter: ReturnType<typeof toDateFilter>) {
  const rows = await prisma.productReturn.findMany({
    where: {
      kind: { not: null },
      ...(dateFilter ? { createdAt: dateFilter } : {}),
    },
    select: {
      id: true,
      kind: true,
      amount: true,
      refundAmount: true,
      refundMethod: true,
      billId: true,
      invoiceNumber: true,
      customerName: true,
      createdAt: true,
      stockItem: { select: { mobileName: true } },
      replacementStock: { select: { mobileName: true } },
    },
  });
  // Same scope as the rest of Analytics: shop bills, not GST invoices.
  const billIds = [...new Set(rows.map((r) => r.billId).filter((id): id is string => Boolean(id)))];
  const bills = new Map(
    (
      await prisma.bill.findMany({
        where: { id: { in: billIds } },
        select: { id: true, withGst: true, customerPhone: true },
      })
    ).map((b) => [b.id, b]),
  );

  let revenueAdjust = 0;
  let profitAdjust = 0;
  /** One row per return / replacement for the period's bills list. */
  const billRows: PeriodBillRow[] = [];
  for (const r of rows) {
    const bill = r.billId ? bills.get(r.billId) : undefined;
    if (bill?.withGst) continue;
    const cost = round2(Number(r.amount || 0));
    const base = {
      id: r.billId ?? r.id,
      entryId: r.id,
      invoiceNumber: r.invoiceNumber ?? "—",
      customerName: r.customerName ?? "—",
      customerPhone: bill?.customerPhone ?? "",
      billDate: r.createdAt.toISOString(),
      companyDiscount: 0,
      exchangeValue: 0,
    };
    if (r.kind === "RETURN") {
      // Refund given; the unit's cost comes back from the supplier.
      const refund = round2(Number(r.refundAmount || 0));
      revenueAdjust -= refund;
      profitAdjust += cost - refund;
      billRows.push({
        ...base,
        kind: "RETURNED",
        refundMethod: r.refundMethod === "online" ? "online" : "cash",
        productLabel: r.stockItem.mobileName,
        costPrice: -cost,
        sellingPrice: -refund,
        profit: round2(cost - refund),
      });
    } else if (r.kind === "REPLACE") {
      // A swap: revenue and profit stay as they were. Listed for the record
      // only (the bills list shows cost / selling / profit blank).
      billRows.push({
        ...base,
        kind: "REPLACED",
        productLabel: `${r.stockItem.mobileName} → ${r.replacementStock?.mobileName ?? "—"}`,
        costPrice: 0,
        sellingPrice: 0,
        profit: 0,
      });
    }
  }
  return {
    billRows,
    revenueAdjust: round2(revenueAdjust),
    profitAdjust: round2(profitAdjust),
  };
}

/** Phones sold (and Replace / Return entries) in the period, newest first. */
export async function loadSoldRows(dateFilter: ReturnType<typeof toDateFilter>) {
  const [bills, returns] = await Promise.all([
    loadPeriodBills(dateFilter),
    loadReturns(dateFilter),
  ]);
  return [...mapPeriodBills(bills), ...returns.billRows].sort((a, b) =>
    b.billDate.localeCompare(a.billDate),
  );
}

async function analyzePeriod(
  billDateFilter: ReturnType<typeof toDateFilter>,
) {
  const [bills, returns, collections] = await Promise.all([
    loadPeriodBills(billDateFilter),
    loadReturns(billDateFilter),
    loadDueCollections(billDateFilter),
  ]);
  const summary = summarizeBills(bills, collections);
  const bonusRows = await prisma.profitBonus.findMany({
    where: billDateFilter ? { entryDate: billDateFilter } : {},
    orderBy: { entryDate: "desc" },
  });
  const bonusTotal = round2(bonusRows.reduce((sum, b) => sum + b.amount, 0));
  // Returns / replacements are listed with the bills (newest first).
  const periodBills = [...mapPeriodBills(bills), ...returns.billRows].sort(
    (a, b) => b.billDate.localeCompare(a.billDate),
  );
  return {
    summary: {
      ...summary,
      sales: round2(summary.sales + returns.revenueAdjust),
      profit: round2(summary.profit + returns.profitAdjust + bonusTotal),
      bonusProfit: bonusTotal,
    },
    profitBonuses: bonusRows.map((b) => ({
      id: b.id,
      brand: b.brand,
      amount: b.amount,
      note: b.note,
      createdByName: b.createdByName,
      entryDate: b.entryDate.toISOString(),
    })),
    periodBills,
    accessorySales: mapAccessorySales(bills),
    paymentSources: mapPaymentSources(bills, collections),
  };
}

/**
 * Mobiles bought from suppliers in the period (by purchase date). Skips
 * customer exchange/return intakes (own card) and accessories.
 */
async function loadPurchaseHistory(
  purchaseDateFilter: ReturnType<typeof toDateFilter>,
) {
  const rows = await prisma.purchaseItem.findMany({
    where: {
      stockItem: { kind: "MOBILE" },
      purchase: {
        ...(purchaseDateFilter ? { purchaseDate: purchaseDateFilter } : {}),
        // A plain NOT would also drop purchases with no note (SQL NULL).
        OR: [
          { note: null },
          {
            NOT: [
              { note: { startsWith: EXCHANGE_NOTE_PREFIX } },
              { note: { startsWith: RETURN_NOTE_PREFIX } },
            ],
          },
        ],
      },
    },
    orderBy: [
      { purchase: { purchaseDate: "desc" } },
      { purchase: { createdAt: "desc" } },
    ],
    select: {
      purchase: {
        select: {
          id: true,
          purchaseDate: true,
          supplier: { select: { id: true, name: true } },
        },
      },
      stockItem: {
        select: {
          id: true,
          mobileName: true,
          color: true,
          storage: true,
          ram: true,
          platform: true,
          condition: true,
          imei: true,
          serialNumber: true,
          purchasePrice: true,
          status: true,
        },
      },
    },
  });

  const items = rows.map(({ purchase, stockItem: stock }) => ({
    id: stock.id,
    purchaseId: purchase.id,
    purchaseDate: purchase.purchaseDate.toISOString(),
    supplierId: purchase.supplier.id,
    supplierName: purchase.supplier.name,
    mobileName: stock.mobileName,
    color: stock.color,
    storage: stock.storage,
    ram: stock.ram,
    platform: stock.platform,
    condition: stock.condition,
    imei: stock.imei,
    serialNumber: stock.serialNumber,
    price: round2(stock.purchasePrice || 0),
    status: stock.status,
  }));

  return {
    count: items.length,
    totalValue: round2(items.reduce((sum, item) => sum + item.price, 0)),
    items,
  };
}

export async function loadExchangeIntake(
  purchaseDateFilter: ReturnType<typeof toDateFilter>,
) {
  const purchases = await prisma.purchase.findMany({
    where: {
      note: { startsWith: EXCHANGE_NOTE_PREFIX },
      ...(purchaseDateFilter ? { purchaseDate: purchaseDateFilter } : {}),
    },
    orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      note: true,
      purchaseDate: true,
      supplierId: true,
      supplier: { select: { id: true, name: true, phone: true } },
      items: {
        select: {
          stockItem: {
            select: {
              id: true,
              mobileName: true,
              color: true,
              storage: true,
              ram: true,
              platform: true,
              condition: true,
              imei: true,
              serialNumber: true,
              purchasePrice: true,
              status: true,
            },
          },
        },
      },
    },
  });

  const invoiceNumbers = [
    ...new Set(
      purchases
        .map((purchase) =>
          (purchase.note || "").startsWith(EXCHANGE_NOTE_PREFIX)
            ? purchase.note!.slice(EXCHANGE_NOTE_PREFIX.length).trim()
            : "",
        )
        .filter(Boolean),
    ),
  ];

  const bills = invoiceNumbers.length
    ? await prisma.bill.findMany({
        where: { invoiceNumber: { in: invoiceNumbers } },
        select: { id: true, invoiceNumber: true },
      })
    : [];
  const billIdByInvoice = new Map(
    bills.map((bill) => [bill.invoiceNumber, bill.id]),
  );

  const items = purchases.flatMap((purchase) => {
    const invoiceNumber = (purchase.note || "")
      .slice(EXCHANGE_NOTE_PREFIX.length)
      .trim();
    return purchase.items
      .filter((row) => row.stockItem)
      .map((row) => {
        const stock = row.stockItem!;
        return {
          id: stock.id,
          purchaseId: purchase.id,
          purchaseDate: purchase.purchaseDate.toISOString(),
          invoiceNumber,
          billId: billIdByInvoice.get(invoiceNumber) || null,
          customerName: purchase.supplier.name,
          customerPhone: purchase.supplier.phone || null,
          supplierId: purchase.supplierId,
          mobileName: stock.mobileName,
          color: stock.color,
          storage: stock.storage,
          ram: stock.ram,
          platform: stock.platform,
          condition: stock.condition,
          imei: stock.imei,
          serialNumber: stock.serialNumber,
          value: round2(stock.purchasePrice || 0),
          status: stock.status,
        };
      });
  });

  const totalValue = round2(
    items.reduce((sum, item) => sum + item.value, 0),
  );

  return {
    count: items.length,
    totalValue,
    items,
  };
}

function previousComparableRange(
  period: ActivityPeriod,
  now = new Date(),
): PeriodRange | null {
  const current = getPeriodRange(period, now);
  if (period === "today") {
    const day = subDays(now, 1);
    return { from: startOfDay(day), to: endOfDay(day) };
  }
  if (period === "yesterday") {
    const day = subDays(now, 2);
    return { from: startOfDay(day), to: endOfDay(day) };
  }
  // This week / month only has data up to today, so compare it with the
  // same days of the previous week / month (not the whole of it).
  if (period === "week" && current.from) {
    return {
      from: subWeeks(current.from, 1),
      to: endOfDay(subWeeks(now, 1)),
    };
  }
  if (period === "month" && current.from) {
    return {
      from: subMonths(current.from, 1),
      to: endOfDay(subMonths(now, 1)),
    };
  }
  return null;
}

analyticsRouter.get("/summary", async (req, res, next) => {
  try {
    const customFrom = parseDayParam(req.query.from, false);
    const customTo = parseDayParam(req.query.to, true);
    const hasCustomRange = Boolean(customFrom || customTo);

    const period: ActivityPeriod | "custom" = hasCustomRange
      ? "custom"
      : isActivityPeriod(req.query.period)
        ? req.query.period
        : "all";

    const range: PeriodRange = hasCustomRange
      ? { from: customFrom, to: customTo }
      : getPeriodRange(period === "custom" ? "all" : period);

    const billDateFilter = toDateFilter(range);

    const { summary, periodBills, accessorySales, paymentSources, profitBonuses } = await analyzePeriod(
      period === "all" ? undefined : billDateFilter,
    );

    let vsPrevious: {
      mixTotalChangePct: number | null;
      label: string | null;
    } = { mixTotalChangePct: null, label: null };

    // "All time" totals are not period-matched. Comparing rolling 30-day windows
    // next to all-time collected/profit produced misleading swings like 184832%.
    if (period !== "custom" && period !== "all") {
      const prevRange = previousComparableRange(period);
      if (prevRange) {
        const previous = (
          await analyzePeriod(toDateFilter(prevRange))
        ).summary;
        const label =
          period === "month"
            ? "vs same days last month"
            : period === "week"
              ? "vs same days last week"
              : "vs prior day";

        const mixTotalChangePct = percentChange(
          summary.mixTotal,
          previous.mixTotal,
        );
        vsPrevious = {
          mixTotalChangePct,
          label: mixTotalChangePct == null ? null : label,
        };
      }
    }

    const outstandingRows = await prisma.bill.findMany({
      where: {
        withGst: false,
        noPurchase: false,
        dueAmount: { gt: 0 },
        dueSettled: false,
      },
      select: { dueAmount: true, dueDate: true, billDate: true },
    });

    const outstandingAmount = outstandingRows.reduce(
      (sum, row) => sum + row.dueAmount,
      0,
    );
    const todayStart = startOfDay(new Date());
    let oldestDueDays: number | null = null;
    for (const row of outstandingRows) {
      const anchor = row.dueDate || row.billDate;
      const days = differenceInCalendarDays(todayStart, startOfDay(anchor));
      if (days >= 0 && (oldestDueDays == null || days > oldestDueDays)) {
        oldestDueDays = days;
      }
    }

    const stockAgg = await prisma.stockItem.aggregate({
      where: { status: "AVAILABLE" },
      _count: { _all: true },
      _sum: { purchasePrice: true },
    });

    const exchangeIntake = await loadExchangeIntake(
      period === "all" ? undefined : billDateFilter,
    );
    const purchaseHistory = await loadPurchaseHistory(
      period === "all" ? undefined : billDateFilter,
    );
    const customerPayouts = await loadCustomerPayouts(
      period === "all" ? undefined : billDateFilter,
    );

    res.json({
      data: {
        period,
        periodLabel:
          period === "custom"
            ? customPeriodLabel(customFrom, customTo)
            : periodLabel(period),
        from: range.from ? range.from.toISOString() : null,
        to: range.to ? range.to.toISOString() : null,
        summary: {
          sales: summary.sales,
          payable: summary.payable,
          cash: summary.cash,
          online: summary.online,
          card: summary.card,
          finance: summary.finance,
          due: summary.due,
          dueReceived: summary.dueReceived,
          bills: summary.bills,
          cost: summary.cost,
          profit: summary.profit,
          bonusProfit: summary.bonusProfit,
          accessoriesRevenue: summary.accessoriesRevenue,
          accessoriesSold: summary.accessoriesSold,
          collected: summary.collected,
          mixTotal: summary.mixTotal,
          shares: summary.shares,
        },
        today: {
          sales: summary.sales,
          cash: summary.cash,
          online: summary.online,
          card: summary.card,
          finance: summary.finance,
          due: summary.due,
          bills: summary.bills,
        },
        vsPrevious,
        outstandingDue: {
          amount: round2(outstandingAmount),
          count: outstandingRows.length,
          oldestDueDays,
        },
        stockOnHand: {
          count: stockAgg._count._all,
          value: round2(stockAgg._sum.purchasePrice || 0),
        },
        exchangeIntake: {
          count: exchangeIntake.count,
          value: exchangeIntake.totalValue,
        },
        purchaseHistory: {
          count: purchaseHistory.count,
          value: purchaseHistory.totalValue,
        },
        customerPayouts: {
          count: customerPayouts.count,
          value: customerPayouts.totalAmount,
        },
        periodBills,
        accessorySales,
        profitBonuses,
        paymentSources,
      },
    });
  } catch (error) {
    next(error);
  }
});

analyticsRouter.get("/exchanges", async (req, res, next) => {
  try {
    const customFrom = parseDayParam(req.query.from, false);
    const customTo = parseDayParam(req.query.to, true);
    const hasCustomRange = Boolean(customFrom || customTo);

    const period: ActivityPeriod | "custom" = hasCustomRange
      ? "custom"
      : isActivityPeriod(req.query.period)
        ? req.query.period
        : "all";

    const range: PeriodRange = hasCustomRange
      ? { from: customFrom, to: customTo }
      : getPeriodRange(period === "custom" ? "all" : period);

    const purchaseDateFilter = toDateFilter(range);
    const exchangeIntake = await loadExchangeIntake(
      period === "all" ? undefined : purchaseDateFilter,
    );

    res.json({
      data: {
        period,
        periodLabel:
          period === "custom"
            ? customPeriodLabel(customFrom, customTo)
            : periodLabel(period),
        from: range.from ? range.from.toISOString() : null,
        to: range.to ? range.to.toISOString() : null,
        count: exchangeIntake.count,
        totalValue: exchangeIntake.totalValue,
        items: exchangeIntake.items,
      },
    });
  } catch (error) {
    next(error);
  }
});

analyticsRouter.get("/purchases", async (req, res, next) => {
  try {
    const customFrom = parseDayParam(req.query.from, false);
    const customTo = parseDayParam(req.query.to, true);
    const hasCustomRange = Boolean(customFrom || customTo);

    const period: ActivityPeriod | "custom" = hasCustomRange
      ? "custom"
      : isActivityPeriod(req.query.period)
        ? req.query.period
        : "all";

    const range: PeriodRange = hasCustomRange
      ? { from: customFrom, to: customTo }
      : getPeriodRange(period === "custom" ? "all" : period);

    const purchaseDateFilter = toDateFilter(range);
    const history = await loadPurchaseHistory(
      period === "all" ? undefined : purchaseDateFilter,
    );

    res.json({
      data: {
        period,
        periodLabel:
          period === "custom"
            ? customPeriodLabel(customFrom, customTo)
            : periodLabel(period),
        from: range.from ? range.from.toISOString() : null,
        to: range.to ? range.to.toISOString() : null,
        count: history.count,
        totalValue: history.totalValue,
        items: history.items,
      },
    });
  } catch (error) {
    next(error);
  }
});

/** Period from ?period= or ?from=&to=, as the other analytics lists read it. */
function readPeriodQuery(query: Record<string, unknown>) {
  const customFrom = parseDayParam(query.from, false);
  const customTo = parseDayParam(query.to, true);
  const hasCustomRange = Boolean(customFrom || customTo);
  const period: ActivityPeriod | "custom" = hasCustomRange
    ? "custom"
    : isActivityPeriod(query.period)
      ? query.period
      : "all";
  const range: PeriodRange = hasCustomRange
    ? { from: customFrom, to: customTo }
    : getPeriodRange(period === "custom" ? "all" : period);
  return {
    period,
    range,
    dateFilter: period === "all" ? undefined : toDateFilter(range),
    label:
      period === "custom"
        ? customPeriodLabel(customFrom, customTo)
        : periodLabel(period),
  };
}

/** Money given back to customers (exchange cash return / extra value, return refunds). */
analyticsRouter.get("/customer-payouts", async (req, res, next) => {
  try {
    const { period, range, dateFilter, label } = readPeriodQuery(req.query);
    const payouts = await loadCustomerPayouts(dateFilter);
    res.json({
      data: {
        period,
        periodLabel: label,
        from: range.from ? range.from.toISOString() : null,
        to: range.to ? range.to.toISOString() : null,
        count: payouts.count,
        totalAmount: payouts.totalAmount,
        items: payouts.items,
      },
    });
  } catch (error) {
    next(error);
  }
});

analyticsRouter.get("/customer-payouts/pdf", async (req, res, next) => {
  try {
    const { dateFilter, label } = readPeriodQuery(req.query);
    const payouts = await loadCustomerPayouts(dateFilter);
    const { pdf, filename } = await buildCustomerPayoutsPdf(payouts, label);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(pdf);
  } catch (error) {
    next(error);
  }
});

type TrendTotals = {
  sales: number;
  profit: number;
  collected: number;
  bills: number;
  phones: number;
};

function addTotals(into: TrendTotals, add: TrendTotals) {
  into.sales = round2(into.sales + add.sales);
  into.profit = round2(into.profit + add.profit);
  into.collected = round2(into.collected + add.collected);
  into.bills += add.bills;
  into.phones += add.phones;
}

function emptyTotals(): TrendTotals {
  return { sales: 0, profit: 0, collected: 0, bills: 0, phones: 0 };
}

/**
 * Month-by-month (and day-by-day) trend for the last `months` months, by
 * India date. Same maths as the summary: sales and profit include Replace /
 * Return adjustments, collected includes dues paid that day.
 */
analyticsRouter.get("/monthly", async (req, res, next) => {
  try {
    const months = Math.min(Math.max(Number(req.query.months) || 12, 1), 24);
    const now = new Date();
    const today = istDateString(now);
    const [thisYear, thisMonth] = today.split("-").map(Number);
    const monthKeys: string[] = [];
    for (let i = months - 1; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(thisYear, thisMonth - 1 - i, 1));
      monthKeys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
    }
    const filter = {
      gte: new Date(`${monthKeys[0]}-01T00:00:00.000+05:30`),
      lte: endOfDayIST(now),
    };

    const [bills, returns, collections] = await Promise.all([
      loadPeriodBills(filter),
      loadReturns(filter),
      loadDueCollections(filter),
    ]);

    const billsByDay = new Map<string, BillRow[]>();
    for (const bill of bills) {
      const day = istDateString(bill.billDate);
      billsByDay.set(day, [...(billsByDay.get(day) ?? []), bill]);
    }
    const collectionsByDay = new Map<string, DueCollection[]>();
    for (const row of collections) {
      const day = istDateString(row.paidAt);
      collectionsByDay.set(day, [...(collectionsByDay.get(day) ?? []), row]);
    }
    const returnsByDay = new Map<string, { sales: number; profit: number }>();
    for (const row of returns.billRows) {
      if (row.kind !== "RETURNED") continue;
      const day = istDateString(new Date(row.billDate));
      const acc = returnsByDay.get(day) ?? { sales: 0, profit: 0 };
      acc.sales += row.sellingPrice;
      acc.profit += row.profit;
      returnsByDay.set(day, acc);
    }

    const result = monthKeys.map((key) => {
      const [year, month] = key.split("-").map(Number);
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const total = emptyTotals();
      const days: Array<TrendTotals & { date: string }> = [];
      for (let d = 1; d <= daysInMonth; d += 1) {
        const date = `${key}-${String(d).padStart(2, "0")}`;
        if (date > today) break;
        const dayBills = billsByDay.get(date) ?? [];
        const dayCollections = collectionsByDay.get(date) ?? [];
        const adjust = returnsByDay.get(date) ?? { sales: 0, profit: 0 };
        const summary = summarizeBills(dayBills, dayCollections);
        const totals: TrendTotals = {
          sales: round2(summary.sales + adjust.sales),
          profit: round2(summary.profit + adjust.profit),
          collected: summary.collected,
          bills: summary.bills,
          phones: dayBills.reduce(
            (sum, bill) => sum + bill.items.filter(isStockMobile).length,
            0,
          ),
        };
        addTotals(total, totals);
        days.push({ date, ...totals });
      }
      return { key, ...total, days };
    });

    res.json({ data: { today, months: result } });
  } catch (error) {
    next(error);
  }
});
