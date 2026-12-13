import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  computeBillTotals,
  createBillSchema,
} from "../lib/billing";
import {
  getPeriodRange,
  isActivityPeriod,
  parseDayParam,
  toDateFilter,
} from "../lib/period";
import { buildInvoicePdf } from "../services/pdf";
import { attachExchangePhotos } from "../services/photoStore";
import { chargeBalance, splitDuePayment } from "../lib/dueCharges";
import { upsertMobileCatalog } from "../services/mobileCatalog";
import { upsertCustomerProfile } from "../services/customers";
import {
  clearExchangeStock,
  deleteStockIds,
  releaseStockIds,
  exchangePurchaseNote,
  returnBillStockToCustomer,
  syncExchangeStock,
  syncStockForBillItems,
} from "../services/stockSync";
import {
  EXCHANGE_ACCESSORY_KEYS,
  exchangeItemsFromInput,
  parseExchangeItemsJson,
  serializeExchangeItemsJson,
  parseIncludedAccessories,
  serializeIncludedAccessories,
  totalExchangeValue,
} from "../lib/exchangeItems";
import { requireAdmin } from "../middleware/auth";
import { canEditGstBills } from "../lib/gstEdit";
import { binBill } from "../services/recycleBin";

export const billsRouter = Router();

/**
 * New Bill / edit (admin): repairing cost typed on a second-hand stock phone is
 * saved on the phone, so this sale's profit is less by that much.
 */
async function saveRepairCosts(
  items: Array<{ stockItemId?: string | null; repairCost?: number | null }>,
  isAdmin: boolean,
) {
  if (!isAdmin) return;
  for (const item of items) {
    if (!item.stockItemId || item.repairCost === undefined || item.repairCost === null) continue;
    const cost = Math.round(Math.max(item.repairCost, 0) * 100) / 100;
    await prisma.stockItem.updateMany({
      where: { id: item.stockItemId, kind: "MOBILE", condition: "USED" },
      data: { repairCost: cost, ...(cost > 0 ? {} : { repairNote: null }) },
    });
  }
}

function parseDateInput(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day, 12, 0, 0);
  }
  return new Date(value);
}

async function nextInvoiceNumber(
  tx: Prisma.TransactionClient,
  withGst = false,
) {
  if (withGst) {
    // Separate series for GST submission invoices: SMS-GST-3000, 3001, …
    const sequence = await tx.invoiceSequence.upsert({
      where: { id: 2 },
      create: { id: 2, counter: 3000 },
      update: { counter: { increment: 1 } },
    });
    return `SMS-GST-${sequence.counter}`;
  }

  const year = new Date().getFullYear();
  const sequence = await tx.invoiceSequence.upsert({
    where: { id: 1 },
    create: { id: 1, counter: 1 },
    update: { counter: { increment: 1 } },
  });
  return `SMS-${year}-${String(sequence.counter).padStart(4, "0")}`;
}

function totalsForPersist(
  input: { withGst?: boolean },
  totals: ReturnType<typeof computeBillTotals>,
) {
  if (!input.withGst) return totals;
  // GST invoices are submission-only — no payments, dues, exchange, stock links,
  // or internal company-discount profit adjustments.
  return {
    ...totals,
    payableAmount: totals.grandTotal,
    cashAmount: 0,
    onlineAmount: 0,
    cardAmount: 0,
    financeAmount: 0,
    financeAmount2: 0,
    dueAmount: 0,
    items: totals.items.map((item) => ({
      ...item,
      stockItemId: null,
    })),
  };
}

function exchangeInputForPersist<T extends { withGst?: boolean; isExchange?: boolean }>(
  input: T,
): T {
  if (!input.withGst) return input;
  return { ...input, isExchange: false };
}

function companyDiscountForPersist(input: {
  withGst?: boolean;
  companyDiscount?: number;
}) {
  if (input.withGst) return 0;
  const value = Number(input.companyDiscount || 0);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function exchangeFieldsForPersist(input: {
  isExchange?: boolean;
  exchangeItems?: Parameters<typeof exchangeItemsFromInput>[0]["exchangeItems"];
  exchangeModel?: string | null;
  exchangePlatform?: "IOS" | "ANDROID" | null;
  exchangeColor?: string | null;
  exchangeStorage?: string | null;
  exchangeRam?: string | null;
  exchangeImei1?: string | null;
  exchangeImei2?: string | null;
  exchangeSerial?: string | null;
  exchangeValue?: number | null;
  exchangeNotes?: string | null;
}) {
  const items = exchangeItemsFromInput(input);
  const first = items[0];
  const total = totalExchangeValue(items);
  return {
    exchangeItemsJson:
      input.isExchange && items.length
        ? serializeExchangeItemsJson(items)
        : null,
    exchangeModel: first?.model ?? null,
    exchangePlatform: first?.platform ?? null,
    exchangeColor: first?.color ?? null,
    exchangeStorage: first?.storage ?? null,
    exchangeRam: first?.ram ?? null,
    exchangeImei1: first?.imei1 ?? null,
    exchangeValue: input.isExchange ? total : null,
    exchangeNotes: first?.notes ?? input.exchangeNotes?.trim() ?? null,
    exchangeItems: items,
  };
}

async function resolveExchangeCatalog(
  tx: Prisma.TransactionClient,
  input: {
    isExchange?: boolean;
    exchangeModel?: string | null;
    exchangePlatform?: "IOS" | "ANDROID" | null;
    exchangeColor?: string | null;
    exchangeStorage?: string | null;
    exchangeRam?: string | null;
  },
) {
  if (
    !input.isExchange ||
    !input.exchangeModel?.trim() ||
    !input.exchangePlatform ||
    !input.exchangeColor?.trim() ||
    !input.exchangeStorage?.trim()
  ) {
    return {
      exchangePlatform: null as string | null,
      exchangeColor: null as string | null,
      exchangeStorage: null as string | null,
      exchangeRam: null as string | null,
      exchangeMobileCatalogId: null as string | null,
      exchangeModel: input.isExchange
        ? input.exchangeModel?.trim() || null
        : null,
    };
  }

  const { mobile } = await upsertMobileCatalog(tx, {
    name: input.exchangeModel,
    platform: input.exchangePlatform,
    condition: "USED",
    color: input.exchangeColor,
    storage: input.exchangeStorage,
    ram: input.exchangeRam,
  });

  return {
    exchangeModel: mobile.name,
    exchangePlatform: mobile.platform,
    exchangeColor: mobile.color,
    exchangeStorage: mobile.storage,
    exchangeRam: mobile.ram || null,
    exchangeMobileCatalogId: mobile.id,
  };
}

function serializeBill<
  T extends {
    billDate: Date;
    dueDate: Date | null;
    createdAt: Date;
    updatedAt: Date;
    dueSettledAt?: Date | null;
    financeReceivedAt?: Date | null;
    financeReceivedAt2?: Date | null;
    exchangeItemsJson?: string | null;
    duePayments?: Array<{
      id: string;
      amount: number;
      method: string;
      kind: string;
      paidAt: Date;
      note?: string | null;
    }>;
  },
>(bill: T) {
  const { duePayments, exchangeItemsJson, ...rest } = bill;
  return {
    ...rest,
    exchangeItems: parseExchangeItemsJson(exchangeItemsJson),
    billDate: bill.billDate.toISOString(),
    dueDate: bill.dueDate ? bill.dueDate.toISOString() : null,
    dueSettledAt: bill.dueSettledAt ? bill.dueSettledAt.toISOString() : null,
    financeReceivedAt: bill.financeReceivedAt
      ? bill.financeReceivedAt.toISOString()
      : null,
    financeReceivedAt2: bill.financeReceivedAt2
      ? bill.financeReceivedAt2.toISOString()
      : null,
    createdAt: bill.createdAt.toISOString(),
    updatedAt: bill.updatedAt.toISOString(),
    duePayments: (duePayments || []).map((payment) => ({
      id: payment.id,
      amount: payment.amount,
      method: payment.method,
      kind: payment.kind,
      paidAt: payment.paidAt.toISOString(),
      note: payment.note ?? null,
    })),
  };
}

const billDetailInclude = {
  items: true,
  duePayments: { orderBy: { paidAt: "asc" as const } },
} satisfies Prisma.BillInclude;

billsRouter.get("/", async (req, res, next) => {
  try {
    const customFrom = parseDayParam(req.query.from, false);
    const customTo = parseDayParam(req.query.to, true);
    const hasCustomRange = Boolean(customFrom || customTo);

    const period = hasCustomRange
      ? "custom"
      : isActivityPeriod(req.query.period)
        ? req.query.period
        : "all";

    const billDateFilter = hasCustomRange
      ? toDateFilter({ from: customFrom, to: customTo })
      : toDateFilter(getPeriodRange(period === "custom" ? "all" : period));

    // Khata entries without a purchase live on the Dues page only.
    const where: Prisma.BillWhereInput = billDateFilter
      ? { billDate: billDateFilter, noPurchase: false }
      : { noPurchase: false };

    if (req.query.withGst === "true") {
      where.withGst = true;
    } else if (req.query.withGst === "false") {
      where.withGst = false;
    }

    const bills = await prisma.bill.findMany({
      where,
      include: {
        items: true,
        duePayments: { orderBy: { paidAt: "asc" } },
      },
      orderBy: { billDate: "desc" },
    });
    res.json({
      data: bills.map(serializeBill),
      period,
      from: customFrom ? customFrom.toISOString() : null,
      to: customTo ? customTo.toISOString() : null,
    });
  } catch (error) {
    next(error);
  }
});

/** Exchange accessories (box, charger…) customers still have to hand over. Oldest first. */
billsRouter.get("/pending-accessories", async (_req, res, next) => {
  try {
    const bills = await prisma.bill.findMany({
      where: {
        isExchange: true,
        exchangeItemsJson: { contains: '"PENDING"' },
      },
      orderBy: { billDate: "asc" },
      select: {
        id: true,
        invoiceNumber: true,
        billDate: true,
        customerName: true,
        customerPhone: true,
        exchangeItemsJson: true,
      },
    });

    const rows = bills
      .map((bill) => {
        const phones = parseExchangeItemsJson(bill.exchangeItemsJson)
          .map((item, itemIndex) => ({
            itemIndex,
            model: item.model,
            platform: item.platform,
            color: item.color,
            storage: item.storage,
            ram: item.ram ?? null,
            imei1: item.imei1,
            pending: (item.accessories ?? [])
              .filter((acc) => acc.status === "PENDING")
              .map((acc) => acc.key),
          }))
          .filter((phone) => phone.pending.length > 0);
        return {
          billId: bill.id,
          invoiceNumber: bill.invoiceNumber,
          billDate: bill.billDate.toISOString(),
          customerName: bill.customerName,
          customerPhone: bill.customerPhone,
          pendingCount: phones.reduce((sum, p) => sum + p.pending.length, 0),
          phones,
        };
      })
      .filter((row) => row.phones.length > 0);

    res.json({
      data: {
        billCount: rows.length,
        itemCount: rows.reduce((sum, row) => sum + row.pendingCount, 0),
        bills: rows,
      },
    });
  } catch (error) {
    next(error);
  }
});

/** What came in with a second-hand phone when it was taken on exchange (latest intake wins). */
billsRouter.get("/exchange-intake", async (req, res, next) => {
  try {
    const imei = String(req.query.imei || "").trim();
    if (imei.length < 8) {
      res.json({ data: null });
      return;
    }
    const bills = await prisma.bill.findMany({
      where: { isExchange: true, exchangeItemsJson: { contains: imei } },
      orderBy: { billDate: "desc" },
      take: 5,
      select: {
        id: true,
        invoiceNumber: true,
        billDate: true,
        customerName: true,
        exchangeItemsJson: true,
      },
    });
    for (const bill of bills) {
      const item = parseExchangeItemsJson(bill.exchangeItemsJson).find(
        (row) => row.imei1 === imei,
      );
      if (!item) continue;
      res.json({
        data: {
          source: "EXCHANGE",
          billId: bill.id,
          invoiceNumber: bill.invoiceNumber,
          billDate: bill.billDate.toISOString(),
          customerName: bill.customerName,
          accessories: item.accessories ?? [],
        },
      });
      return;
    }
    // Bought second hand from a seller: what was ticked when adding the stock.
    const unit = await prisma.stockItem.findFirst({
      where: { imei, condition: "USED", receivedAccessories: { not: null } },
      select: {
        receivedAccessories: true,
        createdAt: true,
        supplier: { select: { name: true } },
        purchaseItem: { select: { purchase: { select: { purchaseDate: true } } } },
      },
    });
    if (unit) {
      res.json({
        data: {
          source: "PURCHASE",
          billId: null,
          invoiceNumber: null,
          billDate: (unit.purchaseItem?.purchase.purchaseDate ?? unit.createdAt).toISOString(),
          customerName: unit.supplier?.name ?? "",
          accessories: parseIncludedAccessories(unit.receivedAccessories).map((key) => ({
            key,
            status: "GIVEN",
          })),
        },
      });
      return;
    }
    res.json({ data: null });
  } catch (error) {
    next(error);
  }
});

/** Fast customer autofill by phone — Customer profile first, then latest bill. */
/** New Bill: earlier customers whose name (or number) matches what is typed. */
billsRouter.get("/customer-search", async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim().slice(0, 40);
    const digits = q.replace(/\D/g, "");
    if (q.length < 2) {
      res.json({ data: [] });
      return;
    }
    const byDigits = digits.length >= 3 && digits.length === q.replace(/\s/g, "").length;
    const [customers, bills] = await Promise.all([
      prisma.customer.findMany({
        where: byDigits ? { phone: { contains: digits } } : { name: { contains: q } },
        orderBy: { updatedAt: "desc" },
        take: 20,
        select: { name: true, phone: true, address: true, updatedAt: true },
      }),
      // Customers billed before the Customer table existed.
      prisma.bill.findMany({
        where: byDigits
          ? { customerPhone: { contains: digits } }
          : { customerName: { contains: q } },
        orderBy: [{ billDate: "desc" }, { createdAt: "desc" }],
        take: 40,
        select: { customerName: true, customerPhone: true, customerAddress: true, billDate: true },
      }),
    ]);
    const seen = new Map<string, { name: string; phone: string; address: string | null; at: number }>();
    for (const c of customers) {
      if (!/^\d{10}$/.test(c.phone)) continue;
      seen.set(c.phone, { name: c.name, phone: c.phone, address: c.address, at: c.updatedAt.getTime() });
    }
    for (const b of bills) {
      if (!/^\d{10}$/.test(b.customerPhone) || seen.has(b.customerPhone)) continue;
      seen.set(b.customerPhone, {
        name: b.customerName,
        phone: b.customerPhone,
        address: b.customerAddress,
        at: b.billDate.getTime(),
      });
    }
    const lower = q.toLowerCase();
    const rows = [...seen.values()]
      // Names starting with what was typed first, then the most recent.
      .sort(
        (a, b) =>
          Number(b.name.toLowerCase().startsWith(lower)) - Number(a.name.toLowerCase().startsWith(lower)) ||
          b.at - a.at,
      )
      .slice(0, 8)
      .map(({ name, phone, address }) => ({ customerName: name, customerPhone: phone, customerAddress: address }));
    res.json({ data: rows });
  } catch (error) {
    next(error);
  }
});

billsRouter.get("/customer-lookup", async (req, res, next) => {
  try {
    const phone = String(req.query.phone || "")
      .replace(/\D/g, "")
      .slice(0, 10);
    if (phone.length !== 10) {
      res.json({ data: null });
      return;
    }

    const customer = await prisma.customer.findUnique({
      where: { phone },
      select: { name: true, phone: true, address: true },
    });
    if (customer) {
      res.json({
        data: {
          customerName: customer.name,
          customerPhone: customer.phone,
          customerAddress: customer.address,
        },
      });
      return;
    }

    // Backfill path for phones billed before Customer table existed
    const bill = await prisma.bill.findFirst({
      where: { customerPhone: phone },
      orderBy: [{ billDate: "desc" }, { createdAt: "desc" }],
      select: {
        customerName: true,
        customerPhone: true,
        customerAddress: true,
      },
    });

    res.json({
      data: bill
        ? {
            customerName: bill.customerName,
            customerPhone: bill.customerPhone,
            customerAddress: bill.customerAddress,
          }
        : null,
    });
  } catch (error) {
    next(error);
  }
});

function cleanImei(value: string | null | undefined) {
  return (value || "").replace(/\s+/g, "").trim();
}

async function enrichBillPurchaseHistory(
  items: Array<{
    id: string;
    productName: string;
    stockItemId: string | null;
    imei1: string | null;
    serialNumber: string | null;
    platform: string | null;
  }>,
) {
  if (!items.length) return [];

  const stockSelect = {
    id: true,
    condition: true,
    purchasePrice: true,
    repairCost: true,
    repairNote: true,
    createdAt: true,
    imei: true,
    serialNumber: true,
    supplier: {
      select: {
        id: true,
        name: true,
        phone: true,
        isExchange: true,
      },
    },
    purchaseItem: {
      select: {
        purchase: {
          select: {
            purchaseDate: true,
            supplier: {
              select: {
                id: true,
                name: true,
                phone: true,
                isExchange: true,
              },
            },
          },
        },
      },
    },
  } as const;

  type StockRow = {
    id: string;
    condition: string;
    purchasePrice: number;
    repairCost: number;
    repairNote: string | null;
    createdAt: Date;
    imei: string | null;
    serialNumber: string | null;
    supplier: {
      id: string;
      name: string;
      phone: string | null;
      isExchange: boolean;
    } | null;
    purchaseItem: {
      purchase: {
        purchaseDate: Date;
        supplier: {
          id: string;
          name: string;
          phone: string | null;
          isExchange: boolean;
        };
      };
    } | null;
  };

  const byId = new Map<string, StockRow>();
  const byImei = new Map<string, StockRow>();
  const bySerial = new Map<string, StockRow>();

  function indexStock(row: StockRow) {
    byId.set(row.id, row);
    const imei = cleanImei(row.imei);
    if (imei) byImei.set(imei, row);
    const serial = (row.serialNumber || "").replace(/\s+/g, "").trim();
    if (serial) bySerial.set(serial, row);
  }

  const stockIds = [
    ...new Set(
      items
        .map((item) => item.stockItemId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  if (stockIds.length) {
    const stockRows = await prisma.stockItem.findMany({
      where: { id: { in: stockIds } },
      select: stockSelect,
    });
    for (const row of stockRows) indexStock(row);
  }

  const missingImeis = [
    ...new Set(
      items
        .filter((item) => !item.stockItemId || !byId.has(item.stockItemId))
        .map((item) => cleanImei(item.imei1))
        .filter(Boolean),
    ),
  ];
  const missingSerials = [
    ...new Set(
      items
        .filter((item) => !item.stockItemId || !byId.has(item.stockItemId))
        .map((item) => (item.serialNumber || "").replace(/\s+/g, "").trim())
        .filter(Boolean),
    ),
  ];

  if (missingImeis.length || missingSerials.length) {
    const extras = await prisma.stockItem.findMany({
      where: {
        OR: [
          ...(missingImeis.length ? [{ imei: { in: missingImeis } }] : []),
          ...(missingSerials.length
            ? [{ serialNumber: { in: missingSerials } }]
            : []),
        ],
      },
      select: stockSelect,
    });
    for (const row of extras) indexStock(row);
  }

  return items
    .map((item) => {
      const stock =
        (item.stockItemId ? byId.get(item.stockItemId) : undefined) ||
        byImei.get(cleanImei(item.imei1)) ||
        bySerial.get((item.serialNumber || "").replace(/\s+/g, "").trim());
      if (!stock) return null;

      const purchase = stock.purchaseItem?.purchase || null;
      const supplier = stock.supplier || purchase?.supplier || null;
      return {
        billItemId: item.id,
        productName: item.productName,
        platform: item.platform,
        imei: item.imei1 || stock.imei,
        serialNumber: item.serialNumber || stock.serialNumber,
        supplier: supplier
          ? {
              id: supplier.id,
              name: supplier.name,
              phone: supplier.phone || null,
              isExchange: Boolean(supplier.isExchange),
            }
          : null,
        purchaseDate: purchase?.purchaseDate
          ? purchase.purchaseDate.toISOString()
          : stock.createdAt.toISOString(),
        stockItemId: stock.id,
        condition: stock.condition,
        purchasePrice: stock.purchasePrice,
        repairCost: stock.repairCost,
        repairNote: stock.repairNote,
        // Repair money is part of what the phone cost.
        costPrice: stock.purchasePrice + (stock.repairCost || 0),
      };
    })
    .filter((row): row is NonNullable<typeof row> => Boolean(row));
}

async function enrichExchangeItemsWithSaleStatus(
  invoiceNumber: string,
  items: ReturnType<typeof parseExchangeItemsJson>,
) {
  if (!items.length) return items;

  const purchase = await prisma.purchase.findFirst({
    where: { note: exchangePurchaseNote(invoiceNumber) },
    select: {
      items: {
        select: {
          stockItem: {
            select: {
              id: true,
              imei: true,
              status: true,
              billItems: {
                orderBy: { bill: { billDate: "desc" } },
                take: 1,
                select: {
                  billId: true,
                  bill: {
                    select: {
                      id: true,
                      invoiceNumber: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  const byImei = new Map(
    (purchase?.items || [])
      .map((row) => row.stockItem)
      .filter((stock): stock is NonNullable<typeof stock> => Boolean(stock))
      .map((stock) => {
        const raw = cleanImei(stock.imei);
        const key = raw.includes("~") ? raw.slice(0, raw.indexOf("~")) : raw;
        return [key, stock] as const;
      })
      .filter(([imei]) => Boolean(imei)),
  );

  // Fallback for older rows / missing purchase note: resolve by IMEI.
  const missingImeis = items
    .map((item) => cleanImei(item.imei1))
    .filter((imei) => imei && !byImei.has(imei));

  if (missingImeis.length) {
    const extras = await prisma.stockItem.findMany({
      where: { imei: { in: missingImeis } },
      select: {
        id: true,
        imei: true,
        status: true,
        billItems: {
          orderBy: { bill: { billDate: "desc" } },
          take: 1,
          select: {
            billId: true,
            bill: {
              select: {
                id: true,
                invoiceNumber: true,
              },
            },
          },
        },
      },
    });
    for (const stock of extras) {
      const key = cleanImei(stock.imei);
      if (key && !byImei.has(key)) byImei.set(key, stock);
    }
  }

  return items.map((item) => {
    const stock = byImei.get(cleanImei(item.imei1));
    if (!stock) return item;
    const sale = stock.billItems[0]?.bill;
    return {
      ...item,
      stockItemId: stock.id,
      stockStatus: stock.status,
      soldBillId: sale?.id ?? null,
      soldInvoiceNumber: sale?.invoiceNumber ?? null,
    };
  });
}

billsRouter.get("/:id", async (req, res, next) => {
  try {
    const bill = await prisma.bill.findUnique({
      where: { id: req.params.id },
      include: billDetailInclude,
    });
    if (!bill) {
      res.status(404).json({ error: "Bill not found" });
      return;
    }
    const data = serializeBill(bill);
    if (bill.isExchange && !bill.withGst) {
      data.exchangeItems = await enrichExchangeItemsWithSaleStatus(
        bill.invoiceNumber,
        data.exchangeItems,
      );
    }
    const purchaseHistory =
      req.user?.role === "ADMIN"
        ? await enrichBillPurchaseHistory(bill.items)
        : [];
    // Products on this bill that were replaced / returned to the supplier.
    const returns = await prisma.productReturn.findMany({
      where: { billId: bill.id },
      select: {
        billItemId: true,
        stockItemId: true,
        note: true,
        createdAt: true,
        createdByName: true,
        kind: true,
        refundAmount: true,
        refundMethod: true,
        replacementStock: {
          select: {
            id: true,
            mobileName: true,
            storage: true,
            ram: true,
            color: true,
            platform: true,
            condition: true,
            imei: true,
            serialNumber: true,
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    const productReturns = returns.map(({ replacementStock, ...r }) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
      replacement: replacementStock
        ? {
            ...replacementStock,
            imei: replacementStock.imei ? replacementStock.imei.split("~")[0] : null,
          }
        : null,
    }));

    // Purchase history also covers units given as replacements (they can
    // come from a different supplier), and labels the units sent back.
    let fullHistory: Array<(typeof purchaseHistory)[number] & { label?: string }> =
      purchaseHistory;
    if (purchaseHistory.length || returns.length) {
      // Keyed by the unit that went back (a replacement can be replaced again).
      const sentBack = new Map(
        returns.map((r) => [
          r.stockItemId,
          r.kind === "RETURN" ? "Returned · sent back to supplier" : "Replaced · sent back to supplier",
        ]),
      );
      fullHistory = purchaseHistory.map((row) => {
        const item = bill.items.find((i) => i.id === row.billItemId);
        const label = item?.stockItemId ? sentBack.get(item.stockItemId) : undefined;
        return label ? { ...row, label } : row;
      });
      if (req.user?.role === "ADMIN") {
        const replacementIds = returns
          .map((r) => r.replacementStock?.id)
          .filter((id): id is string => Boolean(id));
        const units = replacementIds.length
          ? await prisma.stockItem.findMany({
              where: { id: { in: replacementIds } },
              select: {
                id: true,
                mobileName: true,
                platform: true,
                imei: true,
                serialNumber: true,
                condition: true,
                purchasePrice: true,
                repairCost: true,
                repairNote: true,
                createdAt: true,
                supplier: { select: { id: true, name: true, phone: true, isExchange: true } },
                purchaseItem: {
                  select: {
                    purchase: {
                      select: {
                        purchaseDate: true,
                        supplier: { select: { id: true, name: true, phone: true, isExchange: true } },
                      },
                    },
                  },
                },
              },
            })
          : [];
        for (const unit of units) {
          const purchase = unit.purchaseItem?.purchase;
          fullHistory.push({
            billItemId: `replacement-${unit.id}`,
            productName: unit.mobileName,
            platform: unit.platform,
            imei: unit.imei ? unit.imei.split("~")[0] : null,
            serialNumber: unit.serialNumber,
            supplier: unit.supplier ?? purchase?.supplier ?? null,
            purchaseDate: (purchase?.purchaseDate ?? unit.createdAt).toISOString(),
            stockItemId: unit.id,
            condition: unit.condition,
            purchasePrice: unit.purchasePrice,
            repairCost: unit.repairCost,
            repairNote: unit.repairNote,
            costPrice: unit.purchasePrice + (unit.repairCost || 0),
            label: sentBack.get(unit.id) ?? "Given as replacement",
          });
        }
      }
    }
    res.json({ data: { ...data, purchaseHistory: fullHistory, productReturns } });
  } catch (error) {
    next(error);
  }
});

billsRouter.post("/", async (req, res, next) => {
  try {
    const parsed = createBillSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Validation failed",
        details: parsed.error.flatten(),
      });
      return;
    }

    const input = parsed.data;
    const totals = totalsForPersist(input, computeBillTotals(input));

    const bill = await prisma.$transaction(async (tx) => {
      const invoiceNumber = await nextInvoiceNumber(tx, Boolean(input.withGst));

      let financeCompanyId: string | null = null;
      let financeCompanyName: string | null = null;
      let financeCompanyId2: string | null = null;
      let financeCompanyName2: string | null = null;

      if (input.useFinance) {
        if (input.financeCompanyId) {
          const company = await tx.financeCompany.findUnique({
            where: { id: input.financeCompanyId },
          });
          if (!company) {
            throw new Error("FINANCE_COMPANY_NOT_FOUND");
          }
          financeCompanyId = company.id;
          financeCompanyName = company.name;
        } else if (input.financeCompanyName?.trim()) {
          const name = input.financeCompanyName.trim().replace(/\s+/g, " ");
          const company = await tx.financeCompany.upsert({
            where: { name },
            create: { name },
            update: {},
          });
          financeCompanyId = company.id;
          financeCompanyName = company.name;
        }

        if (totals.financeAmount2 > 0) {
          if (input.financeCompanyId2) {
            const company = await tx.financeCompany.findUnique({
              where: { id: input.financeCompanyId2 },
            });
            if (!company) {
              throw new Error("FINANCE_COMPANY_NOT_FOUND");
            }
            financeCompanyId2 = company.id;
            financeCompanyName2 = company.name;
          } else if (input.financeCompanyName2?.trim()) {
            const name = input.financeCompanyName2.trim().replace(/\s+/g, " ");
            const company = await tx.financeCompany.upsert({
              where: { name },
              create: { name },
              update: {},
            });
            financeCompanyId2 = company.id;
            financeCompanyName2 = company.name;
          }
        }
      }

      const persistInput = exchangeInputForPersist(input);
      const exchangePersist = exchangeFieldsForPersist(persistInput);
      const exchange = await resolveExchangeCatalog(tx, {
        ...persistInput,
        exchangeModel: exchangePersist.exchangeModel,
        exchangePlatform: exchangePersist.exchangePlatform as "IOS" | "ANDROID" | null,
        exchangeColor: exchangePersist.exchangeColor,
        exchangeStorage: exchangePersist.exchangeStorage,
        exchangeRam: exchangePersist.exchangeRam,
      });

      await syncStockForBillItems(tx, totals.items);

      await upsertCustomerProfile(tx, {
        customerPhone: input.customerPhone,
        customerName: input.customerName,
        customerAddress: input.customerAddress,
      });

      // Custom (back-dated) bill dates are admin only.
      const billDate =
        input.billDate && req.user?.role === "ADMIN"
          ? parseDateInput(input.billDate)
          : new Date();

      const bill = await tx.bill.create({
        data: {
          invoiceNumber,
          billDate,
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          customerAddress: input.customerAddress || null,
          notes: input.notes || null,
          withGst: Boolean(input.withGst),
          subtotal: totals.subtotal,
          gstAmount: totals.gstAmount,
          grandTotal: totals.grandTotal,
          payableAmount: totals.payableAmount,
          companyDiscount: companyDiscountForPersist(input),
          cashAmount: totals.cashAmount,
          // Who has the cash: written on New Bill (the biller if left blank).
          cashHolder: totals.cashAmount > 0 ? input.cashHolder?.trim() || req.user?.name || null : null,
          onlineAmount: totals.onlineAmount,
          cardAmount: totals.cardAmount,
          financeAmount: totals.financeAmount,
          financeAmount2: totals.financeAmount2,
          // Use relation connect — avoids Prisma validation errors when the
          // generated client is briefly out of sync with scalar FK fields.
          ...(financeCompanyId
            ? {
                financeCompany: { connect: { id: financeCompanyId } },
                financeCompanyName,
              }
            : { financeCompanyName: null }),
          financeCompanyId2,
          financeCompanyName2,
          isExchange: Boolean(persistInput.isExchange),
          exchangeModel: exchange.exchangeModel,
          exchangePlatform: exchange.exchangePlatform,
          exchangeColor: exchange.exchangeColor,
          exchangeStorage: exchange.exchangeStorage,
          exchangeRam: exchange.exchangeRam,
          exchangeMobileCatalogId: exchange.exchangeMobileCatalogId,
          exchangeImei1: persistInput.isExchange
            ? exchangePersist.exchangeImei1
            : null,
          exchangeImei2: persistInput.isExchange
            ? input.exchangeImei2?.trim() || null
            : null,
          exchangeSerial: persistInput.isExchange
            ? input.exchangeSerial?.trim() || null
            : null,
          exchangeValue: persistInput.isExchange
            ? exchangePersist.exchangeValue
            : null,
          exchangeCashReturn:
            persistInput.isExchange && !input.withGst
              ? Math.max(0, Number(input.exchangeCashReturn || 0) || 0)
              : 0,
          exchangeNotes: persistInput.isExchange
            ? exchangePersist.exchangeNotes
            : null,
          exchangeItemsJson: exchangePersist.exchangeItemsJson,
          dueAmount: totals.dueAmount,
          dueDate:
            totals.dueAmount > 0 && input.dueDate
              ? parseDateInput(input.dueDate)
              : null,
          duePrivate:
            req.user?.role === "ADMIN" &&
            totals.dueAmount > 0 &&
            Boolean(input.duePrivate),
          createdByUserId: req.user?.id || null,
          createdByName: req.user?.name || null,
          createdByRole: req.user?.role || null,
          items: {
            create: totals.items.map((item) => ({
              productName: item.productName,
              mobileCatalogId: item.mobileCatalogId,
              stockItemId: item.stockItemId || null,
              platform: item.platform,
              color: item.color,
              storage: item.storage,
              ram: item.ram,
              condition: item.condition,
              quantity: item.quantity,
              rate: item.rate,
              gstPercent: item.gstPercent,
              amount: item.amount,
              imei1: item.imei1,
              imei2: item.imei2,
              serialNumber: item.serialNumber,
              warrantyMonths: item.warrantyMonths,
              includedAccessories: serializeIncludedAccessories(
                parseIncludedAccessories(item.includedAccessories),
              ),
            })),
          },
        },
        include: { items: true },
      });

      await syncExchangeStock(tx, {
        invoiceNumber,
        isExchange: Boolean(persistInput.isExchange),
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        customerAddress: input.customerAddress,
        exchangeItems: exchangePersist.exchangeItems,
        exchangeModel: exchangePersist.exchangeModel,
        exchangePlatform: exchangePersist.exchangePlatform,
        exchangeColor: exchangePersist.exchangeColor,
        exchangeStorage: exchangePersist.exchangeStorage,
        exchangeRam: exchangePersist.exchangeRam,
        exchangeImei1: exchangePersist.exchangeImei1,
        exchangeValue: exchangePersist.exchangeValue,
        exchangeNotes: exchangePersist.exchangeNotes,
        purchaseDate: billDate,
        createdByUserId: req.user?.id || null,
        createdByName: req.user?.name || null,
      });

      // Photos of the exchange phones stay with this bill.
      if (
        await attachExchangePhotos(tx, bill.id, exchangePersist.exchangeItems)
      ) {
        await tx.bill.update({
          where: { id: bill.id },
          data: {
            exchangeItemsJson: exchangePersist.exchangeItems.length
              ? serializeExchangeItemsJson(exchangePersist.exchangeItems)
              : null,
          },
        });
      }

      return bill;
    });

    await saveRepairCosts(input.items, req.user?.role === "ADMIN");
    res.status(201).json({ data: serializeBill(bill) });
  } catch (error) {
    if (error instanceof Error && error.message === "FINANCE_COMPANY_NOT_FOUND") {
      res.status(400).json({ error: "Selected finance company was not found" });
      return;
    }
    if (error instanceof Error && error.message === "STOCK_NOT_FOUND") {
      res.status(400).json({ error: "Selected stock phone was not found" });
      return;
    }
    if (error instanceof Error && error.message === "STOCK_UNAVAILABLE") {
      res.status(400).json({
        error: "One of the selected phones is already sold or unavailable",
      });
      return;
    }
    if (error instanceof Error && error.message === "STOCK_DUPLICATE") {
      res.status(400).json({
        error: "The same stock phone cannot be added twice on one bill",
      });
      return;
    }
    if (error instanceof Error && error.message === "STOCK_IMEI_MISMATCH") {
      res.status(400).json({
        error: "IMEI does not match the selected stock phone",
      });
      return;
    }
    if (error instanceof Error && error.message === "EXCHANGE_IMEI_TAKEN") {
      res.status(409).json({
        error: "Exchange IMEI is already in available stock. Use a different IMEI.",
      });
      return;
    }
    if (error instanceof Error && error.message === "EXCHANGE_IMEI_DUPLICATE") {
      res.status(400).json({
        error: "Each exchange phone on this bill needs a unique IMEI.",
      });
      return;
    }
    next(error);
  }
});

billsRouter.put("/:id", async (req, res, next) => {
  try {
    const existing = await prisma.bill.findUnique({
      where: { id: req.params.id },
      include: { items: true },
    });
    if (!existing) {
      res.status(404).json({ error: "Bill not found" });
      return;
    }

    // Non-GST bills: admins only. GST invoices: admins and the allowed staff.
    if (!existing.withGst && req.user?.role !== "ADMIN") {
      res.status(403).json({ error: "Only admins can edit non-GST bills" });
      return;
    }
    if (existing.withGst && !canEditGstBills(req.user)) {
      res.status(403).json({ error: "You can't edit GST invoices" });
      return;
    }

    const parsed = createBillSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Validation failed",
        details: parsed.error.flatten(),
      });
      return;
    }

    const input = parsed.data;
    const billTotals = totalsForPersist(input, computeBillTotals(input));
    // "You gave" amounts still owed (or extra money kept as advance, below 0)
    // stay on the due after an edit.
    const owedExtra = input.withGst ? 0 : await chargeBalance(prisma, existing.id);
    const totals = {
      ...billTotals,
      dueAmount: Number((billTotals.dueAmount + owedExtra).toFixed(2)),
    };

    const bill = await prisma.$transaction(async (tx) => {
      let financeCompanyId: string | null = null;
      let financeCompanyName: string | null = null;
      let financeCompanyId2: string | null = null;
      let financeCompanyName2: string | null = null;

      if (input.useFinance) {
        if (input.financeCompanyId) {
          const company = await tx.financeCompany.findUnique({
            where: { id: input.financeCompanyId },
          });
          if (!company) {
            throw new Error("FINANCE_COMPANY_NOT_FOUND");
          }
          financeCompanyId = company.id;
          financeCompanyName = company.name;
        } else if (input.financeCompanyName?.trim()) {
          const name = input.financeCompanyName.trim().replace(/\s+/g, " ");
          const company = await tx.financeCompany.upsert({
            where: { name },
            create: { name },
            update: {},
          });
          financeCompanyId = company.id;
          financeCompanyName = company.name;
        }

        if (totals.financeAmount2 > 0) {
          if (input.financeCompanyId2) {
            const company = await tx.financeCompany.findUnique({
              where: { id: input.financeCompanyId2 },
            });
            if (!company) {
              throw new Error("FINANCE_COMPANY_NOT_FOUND");
            }
            financeCompanyId2 = company.id;
            financeCompanyName2 = company.name;
          } else if (input.financeCompanyName2?.trim()) {
            const name = input.financeCompanyName2.trim().replace(/\s+/g, " ");
            const company = await tx.financeCompany.upsert({
              where: { name },
              create: { name },
              update: {},
            });
            financeCompanyId2 = company.id;
            financeCompanyName2 = company.name;
          }
        }
      }

      await tx.billItem.deleteMany({ where: { billId: existing.id } });
      const financeDetailsUnchanged =
        input.useFinance &&
        existing.financeAmount === totals.financeAmount &&
        existing.financeAmount2 === totals.financeAmount2 &&
        existing.financeCompanyId === financeCompanyId &&
        existing.financeCompanyId2 === financeCompanyId2;

      const persistInput = exchangeInputForPersist(input);
      const exchangePersist = exchangeFieldsForPersist(persistInput);
      const exchange = await resolveExchangeCatalog(tx, {
        ...persistInput,
        exchangeModel: exchangePersist.exchangeModel,
        exchangePlatform: exchangePersist.exchangePlatform as "IOS" | "ANDROID" | null,
        exchangeColor: exchangePersist.exchangeColor,
        exchangeStorage: exchangePersist.exchangeStorage,
        exchangeRam: exchangePersist.exchangeRam,
      });

      const previousStockIds = existing.items
        .map((item) => item.stockItemId)
        .filter((id): id is string => Boolean(id));
      await syncStockForBillItems(tx, totals.items, previousStockIds);

      await upsertCustomerProfile(tx, {
        customerPhone: input.customerPhone,
        customerName: input.customerName,
        customerAddress: input.customerAddress,
      });

      const canSetDate = Boolean(input.billDate) && req.user?.role === "ADMIN";
      const billDate = canSetDate
        ? parseDateInput(input.billDate!)
        : existing.billDate;

      const bill = await tx.bill.update({
        where: { id: existing.id },
        data: {
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          customerAddress: input.customerAddress || null,
          notes: input.notes || null,
          withGst: Boolean(input.withGst),
          ...(canSetDate ? { billDate } : {}),
          subtotal: totals.subtotal,
          gstAmount: totals.gstAmount,
          grandTotal: totals.grandTotal,
          payableAmount: totals.payableAmount,
          companyDiscount: companyDiscountForPersist(input),
          cashAmount: totals.cashAmount,
          // Who has the cash: written on New Bill (the biller if left blank).
          cashHolder: totals.cashAmount > 0 ? input.cashHolder?.trim() || existing.cashHolder || existing.createdByName || null : null,
          onlineAmount: totals.onlineAmount,
          cardAmount: totals.cardAmount,
          financeAmount: totals.financeAmount,
          financeAmount2: totals.financeAmount2,
          ...(financeCompanyId
            ? {
                financeCompany: { connect: { id: financeCompanyId } },
                financeCompanyName,
              }
            : {
                financeCompany: { disconnect: true },
                financeCompanyName: null,
              }),
          financeCompanyId2,
          financeCompanyName2,
          financeReceived:
            financeDetailsUnchanged && existing.financeReceived,
          financeReceivedAt:
            financeDetailsUnchanged && existing.financeReceived
              ? existing.financeReceivedAt
              : null,
          financeReceived2:
            financeDetailsUnchanged && existing.financeReceived2,
          financeReceivedAt2:
            financeDetailsUnchanged && existing.financeReceived2
              ? existing.financeReceivedAt2
              : null,
          isExchange: Boolean(persistInput.isExchange),
          exchangeModel: exchange.exchangeModel,
          exchangePlatform: exchange.exchangePlatform,
          exchangeColor: exchange.exchangeColor,
          exchangeStorage: exchange.exchangeStorage,
          exchangeRam: exchange.exchangeRam,
          exchangeMobileCatalogId: exchange.exchangeMobileCatalogId,
          exchangeImei1: persistInput.isExchange
            ? exchangePersist.exchangeImei1
            : null,
          exchangeImei2: persistInput.isExchange
            ? input.exchangeImei2?.trim() || null
            : null,
          exchangeSerial: persistInput.isExchange
            ? input.exchangeSerial?.trim() || null
            : null,
          exchangeValue: persistInput.isExchange
            ? exchangePersist.exchangeValue
            : null,
          exchangeCashReturn:
            persistInput.isExchange && !input.withGst
              ? Math.max(0, Number(input.exchangeCashReturn || 0) || 0)
              : 0,
          exchangeNotes: persistInput.isExchange
            ? exchangePersist.exchangeNotes
            : null,
          exchangeItemsJson: exchangePersist.exchangeItemsJson,
          dueAmount: totals.dueAmount,
          dueDate:
            totals.dueAmount > 0 && input.dueDate
              ? parseDateInput(input.dueDate)
              : null,
          dueSettled: Math.abs(totals.dueAmount) < 0.005,
          // Only admins can change it; staff edits keep what an admin chose.
          duePrivate:
            totals.dueAmount > 0 &&
            (req.user?.role === "ADMIN" && input.duePrivate !== undefined
              ? input.duePrivate
              : existing.duePrivate),
          dueSettledMethod:
            totals.dueAmount <= 0 ? existing.dueSettledMethod : null,
          dueSettledAt: totals.dueAmount <= 0 ? existing.dueSettledAt : null,
          isPartialPaid:
            totals.dueAmount > 0 &&
            totals.cashAmount +
              totals.onlineAmount +
              totals.cardAmount +
              totals.financeAmount >
              0,
          items: {
            create: totals.items.map((item) => ({
              productName: item.productName,
              mobileCatalogId: item.mobileCatalogId,
              stockItemId: item.stockItemId || null,
              platform: item.platform,
              color: item.color,
              storage: item.storage,
              ram: item.ram,
              condition: item.condition,
              quantity: item.quantity,
              rate: item.rate,
              gstPercent: item.gstPercent,
              amount: item.amount,
              imei1: item.imei1,
              imei2: item.imei2,
              serialNumber: item.serialNumber,
              warrantyMonths: item.warrantyMonths,
              includedAccessories: serializeIncludedAccessories(
                parseIncludedAccessories(item.includedAccessories),
              ),
            })),
          },
        },
        include: { items: true },
      });

      await syncExchangeStock(tx, {
        invoiceNumber: existing.invoiceNumber,
        isExchange: Boolean(persistInput.isExchange),
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        customerAddress: input.customerAddress,
        exchangeItems: exchangePersist.exchangeItems,
        exchangeModel: exchangePersist.exchangeModel,
        exchangePlatform: exchangePersist.exchangePlatform,
        exchangeColor: exchangePersist.exchangeColor,
        exchangeStorage: exchangePersist.exchangeStorage,
        exchangeRam: exchangePersist.exchangeRam,
        exchangeImei1: exchangePersist.exchangeImei1,
        exchangeValue: exchangePersist.exchangeValue,
        exchangeNotes: exchangePersist.exchangeNotes,
        purchaseDate: billDate,
        createdByUserId: req.user?.id || null,
        createdByName: req.user?.name || null,
      });

      // Photos of the exchange phones stay with this bill.
      if (
        await attachExchangePhotos(tx, bill.id, exchangePersist.exchangeItems)
      ) {
        await tx.bill.update({
          where: { id: bill.id },
          data: {
            exchangeItemsJson: exchangePersist.exchangeItems.length
              ? serializeExchangeItemsJson(exchangePersist.exchangeItems)
              : null,
          },
        });
      }

      return bill;
    });

    await saveRepairCosts(input.items, req.user?.role === "ADMIN");
    res.json({ data: serializeBill(bill) });
  } catch (error) {
    if (error instanceof Error && error.message === "FINANCE_COMPANY_NOT_FOUND") {
      res.status(400).json({ error: "Selected finance company was not found" });
      return;
    }
    if (error instanceof Error && error.message === "STOCK_NOT_FOUND") {
      res.status(400).json({ error: "Selected stock phone was not found" });
      return;
    }
    if (error instanceof Error && error.message === "STOCK_UNAVAILABLE") {
      res.status(400).json({
        error: "One of the selected phones is already sold or unavailable",
      });
      return;
    }
    if (error instanceof Error && error.message === "STOCK_DUPLICATE") {
      res.status(400).json({
        error: "The same stock phone cannot be added twice on one bill",
      });
      return;
    }
    if (error instanceof Error && error.message === "STOCK_IMEI_MISMATCH") {
      res.status(400).json({
        error: "IMEI does not match the selected stock phone",
      });
      return;
    }
    if (error instanceof Error && error.message === "EXCHANGE_IMEI_TAKEN") {
      res.status(409).json({
        error: "Exchange IMEI is already in available stock. Use a different IMEI.",
      });
      return;
    }
    if (error instanceof Error && error.message === "EXCHANGE_IMEI_DUPLICATE") {
      res.status(400).json({
        error: "Each exchange phone on this bill needs a unique IMEI.",
      });
      return;
    }
    next(error);
  }
});

billsRouter.delete("/:id", requireAdmin, async (req, res, next) => {
  try {
    const existing = await prisma.bill.findUnique({
      where: { id: req.params.id },
      include: { items: true },
    });
    if (!existing) {
      res.status(404).json({ error: "Bill not found" });
      return;
    }

    // return  → phones become second-hand stock under the customer
    // restock → sale undone: phones go back to stock under their original
    //           supplier and purchase, as if never sold
    // delete  → phones removed from stock
    const requestedMode = req.body?.mode ?? req.query.mode;
    const mode =
      requestedMode === "return" || requestedMode === "restock"
        ? requestedMode
        : "delete";

    const stockIds = existing.items
      .map((item) => item.stockItemId)
      .filter((id): id is string => Boolean(id));

    await prisma.$transaction(async (tx) => {
      // Keep a copy in the recycle bin so the delete can be undone.
      await binBill(tx, existing.id, mode, req.user);
      if (mode === "return") {
        await returnBillStockToCustomer(tx, {
          ...existing,
          createdByUserId: req.user?.id || null,
          createdByName: req.user?.name || null,
        });
        await tx.bill.delete({ where: { id: existing.id } });
        return;
      }

      await clearExchangeStock(tx, existing.invoiceNumber);
      await tx.bill.delete({ where: { id: existing.id } });
      if (mode === "restock") {
        await releaseStockIds(tx, stockIds);
        return;
      }
      await deleteStockIds(tx, stockIds);
    });

    res.json({
      data: {
        id: existing.id,
        invoiceNumber: existing.invoiceNumber,
        mode,
      },
    });
  } catch (error) {
    next(error);
  }
});

billsRouter.get("/:id/pdf", async (req, res, next) => {
  try {
    const bill = await prisma.bill.findUnique({
      where: { id: req.params.id },
      include: { items: true },
    });
    if (!bill) {
      res.status(404).json({ error: "Bill not found" });
      return;
    }

    // The invoice shows the bill's own due, not "You gave" amounts.
    const extra = bill.withGst || bill.noPurchase ? 0 : await chargeBalance(prisma, bill.id);
    const pdf = await buildInvoicePdf(
      extra !== 0
        ? { ...bill, dueAmount: Math.max(Number((bill.dueAmount - extra).toFixed(2)), 0) }
        : bill,
    );
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${bill.invoiceNumber}.pdf"`,
    );
    res.send(pdf);
  } catch (error) {
    next(error);
  }
});

/** Admin: hide / show this bill's due for staff on the dues page. */
billsRouter.patch("/:id/due-private", requireAdmin, async (req, res, next) => {
  try {
    if (typeof req.body?.duePrivate !== "boolean") {
      res.status(400).json({ error: "duePrivate must be true or false" });
      return;
    }
    const bill = await prisma.bill.findUnique({
      where: { id: req.params.id },
      select: { id: true, dueAmount: true, dueSettled: true },
    });
    if (!bill) {
      res.status(404).json({ error: "Bill not found" });
      return;
    }
    if (req.body.duePrivate && (bill.dueAmount <= 0 || bill.dueSettled)) {
      res.status(400).json({ error: "This bill has no pending due" });
      return;
    }
    const updated = await prisma.bill.update({
      where: { id: bill.id },
      data: { duePrivate: req.body.duePrivate },
      select: { duePrivate: true },
    });
    res.json({ data: updated });
  } catch (error) {
    next(error);
  }
});

/** Flip one exchange accessory between GIVEN and PENDING (e.g. customer brought the box). */
billsRouter.patch("/:id/exchange-accessories", async (req, res, next) => {
  try {
    const itemIndex = Number(req.body?.itemIndex);
    const key = req.body?.key;
    const status = req.body?.status;
    if (
      !Number.isInteger(itemIndex) ||
      itemIndex < 0 ||
      !(EXCHANGE_ACCESSORY_KEYS as readonly string[]).includes(key) ||
      (status !== "GIVEN" && status !== "PENDING")
    ) {
      res.status(400).json({ error: "Invalid accessory update" });
      return;
    }

    const bill = await prisma.bill.findUnique({
      where: { id: req.params.id },
      select: { id: true, exchangeItemsJson: true },
    });
    if (!bill) {
      res.status(404).json({ error: "Bill not found" });
      return;
    }

    const items = parseExchangeItemsJson(bill.exchangeItemsJson);
    const item = items[itemIndex];
    const accessory = item?.accessories?.find((acc) => acc.key === key);
    if (!item || !accessory) {
      res.status(404).json({ error: "Accessory not found on this bill" });
      return;
    }

    accessory.status = status;
    accessory.receivedAt = status === "GIVEN" ? new Date().toISOString() : null;

    await prisma.bill.update({
      where: { id: bill.id },
      data: { exchangeItemsJson: serializeExchangeItemsJson(items) },
    });

    res.json({ data: { itemIndex, accessories: item.accessories } });
  } catch (error) {
    next(error);
  }
});

billsRouter.patch("/:id/settle-due", requireAdmin, async (req, res, next) => {
  try {
    const method =
      typeof req.body?.method === "string" ? req.body.method : "na";
    if (!["cash", "online", "card", "na"].includes(method)) {
      res.status(400).json({ error: "Invalid settlement method" });
      return;
    }

    const bill = await prisma.bill.findUnique({ where: { id: req.params.id } });
    if (!bill) {
      res.status(404).json({ error: "Bill not found" });
      return;
    }
    if (bill.dueAmount <= 0 || bill.dueSettled) {
      res.status(400).json({ error: "This bill has no pending due" });
      return;
    }

    const due = bill.dueAmount;
    const { billPart, chargePart } = splitDuePayment(
      due,
      due,
      await chargeBalance(prisma, bill.id),
    );
    const paidAt = new Date();
    const updated = await prisma.bill.update({
      where: { id: bill.id },
      data: {
        dueSettled: true,
        dueAmount: 0,
        dueSettledMethod: method,
        dueSettledAt: paidAt,
        isPartialPaid: false,
        cashAmount:
          method === "cash"
            ? Number((bill.cashAmount + billPart).toFixed(2))
            : bill.cashAmount,
        onlineAmount:
          method === "online"
            ? Number((bill.onlineAmount + billPart).toFixed(2))
            : bill.onlineAmount,
        cardAmount:
          method === "card"
            ? Number((bill.cardAmount + billPart).toFixed(2))
            : bill.cardAmount,
        duePayments: {
          create: {
            amount: due,
            method,
            kind: "full",
            paidAt,
            chargePart,
          },
        },
      },
      include: billDetailInclude,
    });

    res.json({ data: serializeBill(updated) });
  } catch (error) {
    next(error);
  }
});
