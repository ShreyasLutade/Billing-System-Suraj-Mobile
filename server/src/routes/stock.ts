import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { normalizeCapacity } from "../lib/capacity";
import { requireAdmin } from "../middleware/auth";
import { upsertSupplierByName } from "../services/suppliers";
import { intakeKindFromNote, retireStockImei } from "../services/stockSync";
import { parseIncludedAccessories, serializeIncludedAccessories } from "../lib/exchangeItems";
import { holdsId } from "../lib/stockStatus";
import { PhotoError, cleanPhotoIds, setStockPhotos, stockPhotos } from "../services/photoStore";
import { clearShopfront } from "../services/shopfront";
import { binStockItem } from "../services/recycleBin";
import { buildStockExportPdf } from "../services/stockExportPdf";
import { applyPendingReturnCredits } from "../services/productReturns";
import {
  paymentAtPurchaseError,
  paymentAtPurchaseSchema,
  recordPaymentAtPurchase,
  setPurchaseTotal,
} from "../services/purchasePayment";

export const stockRouter = Router();

function parseSuppliers(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((value) => (typeof value === "string" ? value.trim() : ""))
      .filter(Boolean);
  } catch {
    return [];
  }
}

function serializeSuppliers(names: string[]): string {
  return JSON.stringify(names.map((name) => name.trim()).filter(Boolean));
}

function mapStockItem(item: {
  id: string;
  kind?: string | null;
  condition: string;
  platform: string;
  mobileName: string;
  storage: string;
  ram: string;
  color: string;
  imei: string | null;
  serialNumber?: string | null;
  purchasePrice: number;
  receivedAccessories?: string | null;
  suppliers: string;
  supplierId?: string | null;
  status: string;
  createdByUserId?: string | null;
  createdByName?: string | null;
  createdAt: Date;
  updatedAt: Date;
  supplier?: { id: string; name: string; isExchange?: boolean } | null;
  purchaseItem?: { purchase?: { note?: string | null } | null } | null;
}) {
  const fromJson = parseSuppliers(item.suppliers);
  const supplierName = item.supplier?.name;
  const note = item.purchaseItem?.purchase?.note || null;
  const intakeKind = intakeKindFromNote(note);
  return {
    ...item,
    kind: item.kind === "ACCESSORY" ? "ACCESSORY" : "MOBILE",
    imei: item.imei || null,
    serialNumber: item.serialNumber || null,
    supplierId: item.supplierId || null,
    supplierName: supplierName || fromJson[0] || null,
    supplierIsExchange: Boolean(item.supplier?.isExchange),
    intakeKind,
    suppliers: supplierName
      ? [supplierName]
      : fromJson.length
        ? fromJson
        : [],
  };
}

function cleanId(value: string | undefined | null) {
  return (value || "").replace(/\s+/g, "").trim();
}

const createStockSchema = z
  .object({
    condition: z.enum(["NEW", "USED"]),
    platform: z.enum(["IOS", "ANDROID"]),
    mobileName: z.string().trim().min(2, "Mobile name is required").max(100),
    storage: z.string().trim().min(1, "Storage is required").max(30),
    ram: z.string().trim().max(30).optional().default(""),
    color: z.string().trim().min(1, "Color is required").max(50),
    imei: z.string().trim().max(20).optional().default(""),
    serialNumber: z.string().trim().max(40).optional().default(""),
    purchasePrice: z.coerce
      .number({ invalid_type_error: "Purchase price is required" })
      .positive("Purchase price must be greater than 0"),
    supplierId: z.string().trim().optional().nullable(),
    suppliers: z
      .array(z.string().trim().min(1).max(80))
      .max(1)
      .optional()
      .default([]),
  })
  .superRefine((data, ctx) => {
    if (data.platform === "ANDROID" && !data.ram?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "RAM is required for Android mobiles",
        path: ["ram"],
      });
    }
    if (!data.supplierId?.trim() && !data.suppliers?.[0]?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Supplier is required",
        path: ["supplierId"],
      });
    }
    const imei = cleanId(data.imei);
    const serial = cleanId(data.serialNumber);
    if (!imei && !serial) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Enter IMEI or serial number",
        path: ["imei"],
      });
    }
    if (imei && imei.length < 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "IMEI must be at least 8 characters",
        path: ["imei"],
      });
    }
    if (serial && serial.length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Serial number looks too short",
        path: ["serialNumber"],
      });
    }
  });

stockRouter.get("/", async (req, res, next) => {
  try {
    const condition =
      typeof req.query.condition === "string"
        ? req.query.condition.toUpperCase()
        : undefined;
    const kind =
      typeof req.query.kind === "string"
        ? req.query.kind.toUpperCase()
        : undefined;
    const includeIds =
      typeof req.query.includeIds === "string"
        ? req.query.includeIds
            .split(",")
            .map((id) => id.trim())
            .filter(Boolean)
        : [];
    const supplierId =
      typeof req.query.supplierId === "string" ? req.query.supplierId : undefined;

    const kindFilter =
      kind === "ACCESSORY"
        ? { kind: "ACCESSORY" }
        : kind === "ALL"
          ? {}
          : { NOT: { kind: "ACCESSORY" } };

    const items = await prisma.stockItem.findMany({
      where: {
        AND: [
          kindFilter,
          condition === "NEW" || condition === "USED" ? { condition } : {},
          supplierId ? { supplierId } : {},
          includeIds.length
            ? {
                OR: [{ status: "AVAILABLE" }, { id: { in: includeIds } }],
              }
            : { status: "AVAILABLE" },
        ],
      },
      include: {
        supplier: { select: { id: true, name: true, isExchange: true } },
        purchaseItem: { select: { purchase: { select: { note: true } } } },
      },
      orderBy: [{ createdAt: "desc" }, { mobileName: "asc" }],
    });

    // Mobiles first, then accessories (create-bill dropdown search order).
    const sorted =
      kind === "ALL"
        ? [...items].sort((a, b) => {
            const aAcc = a.kind === "ACCESSORY" ? 1 : 0;
            const bAcc = b.kind === "ACCESSORY" ? 1 : 0;
            if (aAcc !== bAcc) return aAcc - bAcc;
            return 0;
          })
        : items;

    // Second-hand phones taken in exchange: the photos from that exchange.
    const usedImeis = sorted
      .filter((item) => item.condition === "USED" && item.imei)
      .map((item) => item.imei!);
    const photoRows = usedImeis.length
      ? await prisma.photo.findMany({
          where: { status: "ATTACHED", ownerType: "EXCHANGE", ownerKey: { in: usedImeis } },
          select: { id: true, ownerKey: true },
          orderBy: { createdAt: "asc" },
        })
      : [];
    const photosByImei = new Map<string, string[]>();
    for (const row of photoRows) {
      if (row.ownerKey) photosByImei.set(row.ownerKey, [...(photosByImei.get(row.ownerKey) ?? []), row.id]);
    }

    const sitePhotos = await stockPhotos(sorted.filter((item) => item.kind !== "ACCESSORY"));

    res.json({
      data: sorted.map((item) => ({
        ...mapStockItem(item),
        sitePhotoIds: sitePhotos.get(item.id) ?? [],
        photoIds: item.condition === "USED" && item.imei ? photosByImei.get(item.imei) ?? [] : [],
      })),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * PDF of the mobiles in stock for one condition (Stock page → download).
 * Costs are included only for admins, matching what the page itself shows.
 */
stockRouter.get("/export", async (req, res, next) => {
  try {
    const raw =
      typeof req.query.condition === "string"
        ? req.query.condition.toUpperCase()
        : "";
    if (raw !== "NEW" && raw !== "USED") {
      res.status(400).json({ error: "Pass ?condition=NEW or ?condition=USED" });
      return;
    }

    const withCost = req.user?.role === "ADMIN";
    const exportFile = await buildStockExportPdf(raw, withCost);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${exportFile.filename}"`,
    );
    res.setHeader("X-Unit-Count", String(exportFile.unitCount));
    res.setHeader("X-Model-Count", String(exportFile.modelCount));
    res.setHeader(
      "Access-Control-Expose-Headers",
      "Content-Disposition, X-Unit-Count, X-Model-Count",
    );
    res.send(exportFile.pdf);
  } catch (error) {
    next(error);
  }
});

/** Distinct accessory names for typeahead suggestions. */
stockRouter.get("/accessory-names", async (req, res, next) => {
  try {
    if (req.query.detail === "1") {
      // Per name: how many are in stock and what the latest one cost / came from.
      const items = await prisma.stockItem.findMany({
        where: { kind: "ACCESSORY" },
        select: {
          mobileName: true,
          status: true,
          purchasePrice: true,
          supplier: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 3000,
      });
      const byName = new Map<
        string,
        { name: string; inStock: number; lastPrice: number; lastSupplier: string | null }
      >();
      for (const item of items) {
        const name = item.mobileName.trim();
        if (!name) continue;
        const key = name.toLowerCase();
        let row = byName.get(key);
        if (!row) {
          row = {
            name,
            inStock: 0,
            lastPrice: item.purchasePrice,
            lastSupplier: item.supplier?.name ?? null,
          };
          byName.set(key, row);
        }
        if (row.lastPrice <= 0 && item.purchasePrice > 0) row.lastPrice = item.purchasePrice;
        if (item.status === "AVAILABLE") row.inStock += 1;
      }
      res.json({
        data: [...byName.values()].sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
        ),
      });
      return;
    }
    const rows = await prisma.stockItem.findMany({
      where: { kind: "ACCESSORY" },
      select: { mobileName: true },
      distinct: ["mobileName"],
      orderBy: { mobileName: "asc" },
      take: 200,
    });
    res.json({
      data: rows
        .map((row) => row.mobileName.trim())
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })),
    });
  } catch (error) {
    next(error);
  }
});

const createAccessoriesSchema = z
  .object({
    name: z.string().trim().min(2, "Accessory name is required").max(100),
    purchasePrice: z.coerce
      .number({ invalid_type_error: "Purchase price is required" })
      .min(0, "Purchase price cannot be negative"),
    /** One entry per unit; a blank one = that unit has no serial number. */
    serials: z
      .array(z.string().trim().max(40))
      .min(1, "Add at least one unit")
      .max(50),
    supplierId: z.string().trim().optional().nullable(),
    supplierName: z.string().trim().min(2).max(100).optional().nullable(),
    supplierPhone: z.string().trim().max(15).optional().nullable(),
    /** Paid while entering the purchase (admin only). Omit = unpaid. */
    payment: paymentAtPurchaseSchema.optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (!data.supplierId?.trim() && !data.supplierName?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Select or enter a supplier",
        path: ["supplierId"],
      });
    }
  });

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

stockRouter.post("/accessories", async (req, res, next) => {
  try {
    const parsed = createAccessoriesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Validation failed",
        details: parsed.error.flatten(),
      });
      return;
    }
    const payment = parsed.data.payment;
    if (payment && payment.mode !== "UNPAID" && req.user?.role !== "ADMIN") {
      res.status(403).json({ error: "Only an admin can record a payment" });
      return;
    }

    const name = parsed.data.name.trim();
    const purchasePrice = parsed.data.purchasePrice;
    // Serial numbers are optional for accessories: blank = no serial.
    const units = parsed.data.serials.map((s) => cleanId(s));
    const serials = units.filter(Boolean);

    if (serials.some((s) => s.length < 3)) {
      res.status(400).json({ error: "Each serial number must be at least 3 characters" });
      return;
    }

    const unique = new Set(serials.map((s) => s.toLowerCase()));
    if (unique.size !== serials.length) {
      res.status(400).json({ error: "Duplicate serial numbers in this entry" });
      return;
    }

    // Only in-stock serials block; sold ones are retired in the transaction.
    const soldSerialOwners: Array<{ id: string; serialNumber: string }> = [];
    for (const serial of serials) {
      const existing = await prisma.stockItem.findUnique({
        where: { serialNumber: serial },
        select: { id: true, status: true },
      });
      if (existing && holdsId(existing.status)) {
        res.status(409).json({ error: `Serial ${serial} is already in stock` });
        return;
      }
      if (existing) soldSerialOwners.push({ id: existing.id, serialNumber: serial });
    }

    let supplier = parsed.data.supplierId
      ? await prisma.supplier.findUnique({
          where: { id: parsed.data.supplierId },
        })
      : null;

    if (!supplier && parsed.data.supplierName?.trim()) {
      const phoneDigits =
        parsed.data.supplierPhone?.replace(/\D/g, "") || null;
      supplier = await upsertSupplierByName(prisma, parsed.data.supplierName, {
        phone: phoneDigits,
      });
    }

    if (!supplier) {
      res.status(400).json({ error: "Select or enter a supplier" });
      return;
    }

    const purchaseDate = new Date();
    const totalAmount = round2(purchasePrice * units.length);
    const paymentError = paymentAtPurchaseError(payment, totalAmount);
    if (paymentError) {
      res.status(400).json({ error: paymentError });
      return;
    }

    const created = await prisma.$transaction(async (tx) => {
      for (const owner of soldSerialOwners) {
        await tx.stockItem.update({
          where: { id: owner.id },
          data: { serialNumber: retireStockImei(owner.serialNumber, owner.id) },
        });
      }

      const purchase = await tx.purchase.create({
        data: {
          supplierId: supplier!.id,
          purchaseDate,
          note: "ACCESSORIES",
          condition: "NEW",
          totalAmount,
          createdByUserId: req.user?.id || null,
          createdByName: req.user?.name || null,
        },
      });

      const items = [];
      for (const serial of units) {
        const serialNumber = serial || null;
        const item = await tx.stockItem.create({
          data: {
            kind: "ACCESSORY",
            condition: "NEW",
            platform: "ACCESSORY",
            mobileName: name,
            storage: "",
            ram: "",
            color: "",
            imei: null,
            serialNumber,
            purchasePrice,
            suppliers: serializeSuppliers([supplier!.name]),
            supplierId: supplier!.id,
            status: "AVAILABLE",
            createdAt: purchaseDate,
            createdByUserId: req.user?.id || null,
            createdByName: req.user?.name || null,
          },
          include: {
            supplier: { select: { id: true, name: true, isExchange: true } },
            purchaseItem: {
              select: { purchase: { select: { note: true } } },
            },
          },
        });
        await tx.purchaseItem.create({
          data: {
            purchaseId: purchase.id,
            stockItemId: item.id,
          },
        });
        items.push(item);
      }
      await recordPaymentAtPurchase(tx, purchase, payment);
      // Supplier credit from returned products clears what's left unpaid.
      await applyPendingReturnCredits(tx, purchase.supplierId);
      return items;
    });

    res.status(201).json({ data: created.map(mapStockItem) });
  } catch (error) {
    next(error);
  }
});

/** Look up one AVAILABLE stock unit by IMEI or serial (create-bill autofill). */
stockRouter.get("/lookup", async (req, res, next) => {
  try {
    const imeiRaw =
      typeof req.query.imei === "string" ? req.query.imei.trim() : "";
    const serialRaw =
      typeof req.query.serial === "string" ? req.query.serial.trim() : "";
    const imei = imeiRaw.replace(/\D/g, "");
    const serial = cleanId(serialRaw);

    if (!imei && !serial) {
      res.status(400).json({ error: "IMEI or serial number is required" });
      return;
    }
    if (imei && imei.length < 8 && !serial) {
      res.status(400).json({ error: "IMEI is required" });
      return;
    }
    if (serial && serial.length < 3 && !imei) {
      res.status(400).json({ error: "Serial number is required" });
      return;
    }

    const item = await prisma.stockItem.findFirst({
      where: {
        status: "AVAILABLE",
        OR: [
          ...(imei.length >= 8 ? [{ imei }] : []),
          ...(serial.length >= 3 ? [{ serialNumber: serial }] : []),
        ],
      },
      include: {
        supplier: { select: { id: true, name: true, isExchange: true } },
        purchaseItem: { select: { purchase: { select: { note: true } } } },
      },
    });

    if (!item) {
      res.status(404).json({
        error: serial && !imei ? "No accessory found" : "No mobile found",
      });
      return;
    }

    res.json({ data: mapStockItem(item) });
  } catch (error) {
    next(error);
  }
});

/**
 * Trace any stock unit by IMEI (available or sold) — specs, supplier,
 * purchase date/cost, and sale price + bill link when sold.
 */
stockRouter.get("/trace", async (req, res, next) => {
  try {
    const raw =
      typeof req.query.imei === "string" ? req.query.imei.trim() : "";
    const imei = raw.replace(/\D/g, "");
    if (imei.length < 8) {
      res.status(400).json({ error: "IMEI is required" });
      return;
    }

    const item = await prisma.stockItem.findFirst({
      where: { imei },
      include: {
        supplier: {
          select: {
            id: true,
            name: true,
            phone: true,
            isExchange: true,
          },
        },
        purchaseItem: {
          include: {
            purchase: {
              include: {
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
        billItems: {
          include: {
            bill: {
              select: {
                id: true,
                invoiceNumber: true,
                billDate: true,
                customerName: true,
                customerPhone: true,
              },
            },
          },
          orderBy: { bill: { billDate: "desc" } },
          take: 1,
        },
      },
    });

    if (!item) {
      res.status(404).json({ error: "No mobile found for this IMEI" });
      return;
    }

    const purchase = item.purchaseItem?.purchase || null;
    const supplier =
      item.supplier ||
      purchase?.supplier ||
      null;
    const billItem = item.billItems[0] || null;
    const sale = billItem?.bill || null;

    res.json({
      data: {
        stock: mapStockItem(item),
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
          : item.createdAt.toISOString(),
        costPrice: item.purchasePrice,
        sale: sale
          ? {
              billId: sale.id,
              invoiceNumber: sale.invoiceNumber,
              billDate: sale.billDate.toISOString(),
              customerName: sale.customerName,
              customerPhone: sale.customerPhone,
              sellingPrice: Number(billItem?.rate ?? billItem?.amount ?? 0),
            }
          : null,
      },
    });
  } catch (error) {
    next(error);
  }
});

stockRouter.get("/:id/history", async (req, res, next) => {
  try {
    const item = await prisma.stockItem.findUnique({
      where: { id: req.params.id },
      include: {
        supplier: true,
        purchaseItem: {
          include: {
            purchase: {
              include: { supplier: true },
            },
          },
        },
        billItems: {
          include: {
            bill: {
              select: {
                id: true,
                invoiceNumber: true,
                billDate: true,
                customerName: true,
                customerPhone: true,
              },
            },
          },
          orderBy: { bill: { billDate: "desc" } },
          take: 5,
        },
      },
    });

    if (!item) {
      res.status(404).json({ error: "Stock item not found" });
      return;
    }

    const purchase = item.purchaseItem?.purchase;
    const sale = item.billItems[0]?.bill || null;

    res.json({
      data: {
        stock: mapStockItem(item),
        purchase: purchase
          ? {
              id: purchase.id,
              purchaseDate: purchase.purchaseDate,
              note: purchase.note,
              supplier: purchase.supplier,
            }
          : null,
        supplier: item.supplier
          ? { id: item.supplier.id, name: item.supplier.name }
          : purchase?.supplier
            ? { id: purchase.supplier.id, name: purchase.supplier.name }
            : null,
        sale: sale
          ? {
              billId: sale.id,
              invoiceNumber: sale.invoiceNumber,
              billDate: sale.billDate,
              customerName: sale.customerName,
              customerPhone: sale.customerPhone,
            }
          : null,
      },
    });
  } catch (error) {
    next(error);
  }
});

stockRouter.post("/", async (req, res, next) => {
  try {
    const parsed = createStockSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Validation failed",
        details: parsed.error.flatten(),
      });
      return;
    }

    const data = parsed.data;
    const imei = cleanId(data.imei) || null;
    const serialNumber = cleanId(data.serialNumber) || null;

    // Only an in-stock IMEI/serial blocks; sold ones are retired below.
    const soldImeiOwner = imei
      ? await prisma.stockItem.findUnique({ where: { imei } })
      : null;
    if (soldImeiOwner && holdsId(soldImeiOwner.status)) {
      res.status(409).json({ error: `IMEI ${imei} is already in stock` });
      return;
    }
    const soldSerialOwner = serialNumber
      ? await prisma.stockItem.findUnique({ where: { serialNumber } })
      : null;
    if (soldSerialOwner && holdsId(soldSerialOwner.status)) {
      res
        .status(409)
        .json({ error: `Serial ${serialNumber} is already in stock` });
      return;
    }

    let supplier = data.supplierId
      ? await prisma.supplier.findUnique({ where: { id: data.supplierId } })
      : null;

    if (!supplier && data.suppliers?.[0]) {
      supplier = await upsertSupplierByName(prisma, data.suppliers[0]);
    }

    if (!supplier) {
      res.status(400).json({ error: "Supplier is required" });
      return;
    }

    const result = await prisma.$transaction(async (tx) => {
      if (soldImeiOwner && imei) {
        await tx.stockItem.update({
          where: { id: soldImeiOwner.id },
          data: { imei: retireStockImei(imei, soldImeiOwner.id) },
        });
      }
      if (soldSerialOwner && serialNumber) {
        await tx.stockItem.update({
          where: { id: soldSerialOwner.id },
          data: {
            serialNumber: retireStockImei(serialNumber, soldSerialOwner.id),
          },
        });
      }

      const purchase = await tx.purchase.create({
        data: {
          supplierId: supplier!.id,
          condition: data.condition,
          totalAmount: data.purchasePrice,
          purchaseDate: new Date(),
          createdByUserId: req.user?.id || null,
          createdByName: req.user?.name || null,
        },
      });

      const item = await tx.stockItem.create({
        data: {
          kind: "MOBILE",
          condition: data.condition,
          platform: data.platform,
          mobileName: data.mobileName.trim(),
          storage: normalizeCapacity(data.storage),
          ram:
            data.platform === "ANDROID"
              ? normalizeCapacity(data.ram)
              : "",
            color: data.color.trim(),
            imei,
            serialNumber,
            purchasePrice: data.purchasePrice,
          suppliers: serializeSuppliers([supplier!.name]),
          supplierId: supplier!.id,
          status: "AVAILABLE",
          createdByUserId: req.user?.id || null,
          createdByName: req.user?.name || null,
        },
        include: { supplier: { select: { id: true, name: true, isExchange: true } } },
      });

      await tx.purchaseItem.create({
        data: { purchaseId: purchase.id, stockItemId: item.id },
      });

      return item;
    });

    res.status(201).json({ data: mapStockItem(result) });
  } catch (error) {
    next(error);
  }
});

const updateStockSchema = z
  .object({
    mobileName: z.string().trim().min(2, "Mobile name is required").max(100),
    platform: z.enum(["IOS", "ANDROID"]).optional().default("IOS"),
    /** NEW | USED — omit to keep the unit's current condition. */
    condition: z.enum(["NEW", "USED"]).optional(),
    storage: z.string().trim().max(30).optional().default(""),
    ram: z.string().trim().max(30).optional().default(""),
    color: z.string().trim().max(40).optional().default(""),
    purchasePrice: z.coerce
      .number({ invalid_type_error: "Purchase price is required" })
      .positive("Purchase price must be greater than 0"),
    imei: z.string().trim().max(20).optional().default(""),
    serialNumber: z.string().trim().max(40).optional().default(""),
    supplierId: z.string().trim().optional().nullable(),
    suppliers: z
      .array(z.string().trim().min(1).max(80))
      .max(1)
      .optional()
      .default([]),
    /** Second hand: what came with it; omit to keep. */
    receivedAccessories: z.string().trim().max(60).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.platform === "ANDROID" && !data.ram?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "RAM is required for Android",
        path: ["ram"],
      });
    }
    if (!data.supplierId?.trim() && !data.suppliers?.[0]?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Supplier is required",
        path: ["supplierId"],
      });
    }
    const imei = cleanId(data.imei);
    const serial = cleanId(data.serialNumber);
    if (imei && imei.length < 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "IMEI must be at least 8 characters",
        path: ["imei"],
      });
    }
    if (serial && serial.length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Serial number looks too short",
        path: ["serialNumber"],
      });
    }
  });

const repairSchema = z.object({
  repairCost: z.coerce.number().min(0).max(10_000_000).finite(),
  repairNote: z.string().trim().max(200).optional().nullable(),
});

/** Website photos of a phone in stock (any staff). Replaces the saved set. */
stockRouter.put("/:id/photos", async (req, res, next) => {
  try {
    const ids = cleanPhotoIds(req.body?.photoIds);
    const unit = await prisma.stockItem.findUnique({
      where: { id: req.params.id },
      select: {
        id: true, kind: true, condition: true, status: true,
        mobileName: true, storage: true, ram: true, color: true,
      },
    });
    if (!unit || unit.kind === "ACCESSORY") {
      res.status(404).json({ error: "Phone not found in stock" });
      return;
    }
    const saved = await setStockPhotos(unit, ids);
    clearShopfront();
    res.json({ data: { id: unit.id, sitePhotoIds: saved } });
  } catch (error) {
    if (error instanceof PhotoError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    next(error);
  }
});

/**
 * Admin: money spent repairing this phone (set the total; 0 clears it). It is
 * added to the phone's cost, so the profit on its sale is less by this much.
 */
stockRouter.patch("/:id/repair", requireAdmin, async (req, res, next) => {
  try {
    const parsed = repairSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "Enter a valid repairing cost" });
      return;
    }
    const unit = await prisma.stockItem.findUnique({
      where: { id: req.params.id },
      select: { id: true, kind: true, condition: true, repairCost: true },
    });
    if (!unit) {
      res.status(404).json({ error: "Stock item not found" });
      return;
    }
    // Only second-hand phones are repaired (clearing an old value is allowed).
    if ((unit.kind !== "MOBILE" || unit.condition !== "USED") && parsed.data.repairCost > 0) {
      res.status(400).json({ error: "Repairing cost is only for second-hand phones" });
      return;
    }
    const cost = Math.round(parsed.data.repairCost * 100) / 100;
    const updated = await prisma.stockItem.update({
      where: { id: unit.id },
      data: {
        repairCost: cost,
        repairNote: cost > 0 ? parsed.data.repairNote?.trim() || null : null,
      },
      select: { id: true, purchasePrice: true, repairCost: true, repairNote: true },
    });
    res.json({ data: updated });
  } catch (error) {
    next(error);
  }
});

stockRouter.patch("/:id", requireAdmin, async (req, res, next) => {
  try {
    const existing = await prisma.stockItem.findUnique({
      where: { id: req.params.id },
      include: {
        purchaseItem: {
          select: {
            purchaseId: true,
            purchase: { select: { id: true, supplierId: true } },
          },
        },
      },
    });

    if (!existing) {
      res.status(404).json({ error: "Stock item not found" });
      return;
    }

    const parsed = updateStockSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Validation failed",
        details: parsed.error.flatten(),
      });
      return;
    }

    const data = parsed.data;
    const isAcc = existing.kind === "ACCESSORY";
    if (!isAcc) {
      const need = !data.storage.trim()
        ? "Storage is required"
        : !data.color.trim()
          ? "Color is required"
          : !cleanId(data.imei) && !cleanId(data.serialNumber)
            ? "Enter IMEI or serial number"
            : null;
      if (need) {
        res.status(400).json({ error: need });
        return;
      }
    }
    const imei = isAcc ? null : cleanId(data.imei) || null;
    const serialNumber = cleanId(data.serialNumber) || null;

    if (imei) {
      const clash = await prisma.stockItem.findFirst({
        where: { imei, NOT: { id: existing.id } },
        select: { id: true },
      });
      if (clash) {
        res.status(409).json({ error: `IMEI ${imei} is already in stock` });
        return;
      }
    }
    if (serialNumber) {
      const clash = await prisma.stockItem.findFirst({
        where: { serialNumber, NOT: { id: existing.id } },
        select: { id: true },
      });
      if (clash) {
        res
          .status(409)
          .json({ error: `Serial ${serialNumber} is already in stock` });
        return;
      }
    }

    let supplier = data.supplierId
      ? await prisma.supplier.findUnique({ where: { id: data.supplierId } })
      : null;

    if (!supplier && data.suppliers?.[0]) {
      supplier = await upsertSupplierByName(prisma, data.suppliers[0]);
    }

    if (!supplier) {
      res.status(400).json({ error: "Supplier is required" });
      return;
    }

    const mobileName = data.mobileName.trim();
    const purchasePrice = data.purchasePrice;
    const platform = isAcc ? "ACCESSORY" : data.platform;
    const storage = isAcc ? "" : normalizeCapacity(data.storage);
    const ram =
      platform === "ANDROID" ? normalizeCapacity(data.ram || "") : "";
    const color = isAcc ? "" : data.color.trim();
    const condition = isAcc ? "NEW" : (data.condition ?? existing.condition);

    const result = await prisma.$transaction(async (tx) => {
      const item = await tx.stockItem.update({
        where: { id: existing.id },
        data: {
          condition,
          mobileName,
          platform,
          storage,
          ram,
          color,
          purchasePrice,
          imei,
          serialNumber,
          suppliers: serializeSuppliers([supplier!.name]),
          supplierId: supplier!.id,
          ...(data.receivedAccessories !== undefined
            ? {
                receivedAccessories:
                  condition === "USED"
                    ? serializeIncludedAccessories(
                        parseIncludedAccessories(data.receivedAccessories),
                      )
                    : null,
              }
            : {}),
        },
        include: {
          supplier: { select: { id: true, name: true, isExchange: true } },
          purchaseItem: {
            select: { purchase: { select: { note: true } } },
          },
        },
      });

      const purchaseId = existing.purchaseItem?.purchaseId;
      if (purchaseId) {
        const siblings = await tx.purchaseItem.findMany({
          where: { purchaseId },
          include: {
            stockItem: {
              select: { id: true, purchasePrice: true, condition: true },
            },
          },
        });
        const totalAmount = siblings.reduce((sum, row) => {
          const price =
            row.stockItemId === existing.id
              ? purchasePrice
              : row.stockItem.purchasePrice;
          return sum + price;
        }, 0);

        // The purchase is labelled New / Second hand as a whole: follow the
        // unit only once every unit in it has the same condition.
        const allSameCondition = siblings.every(
          (row) =>
            row.stockItemId === existing.id ||
            row.stockItem.condition === condition,
        );

        await tx.purchase.update({
          where: { id: purchaseId },
          data: {
            supplierId: supplier!.id,
            ...(allSameCondition ? { condition } : {}),
          },
        });
        await setPurchaseTotal(tx, purchaseId, totalAmount);
      }

      // Keep sold bills in sync when identity fields change.
      await tx.billItem.updateMany({
        where: { stockItemId: existing.id },
        data: {
          productName: mobileName,
          condition,
          platform,
          storage,
          ram,
          color,
          imei1: imei,
          serialNumber,
        },
      });

      return item;
    });

    res.json({ data: mapStockItem(result) });
  } catch (error) {
    next(error);
  }
});

stockRouter.delete("/:id", requireAdmin, async (req, res, next) => {
  try {
    const existing = await prisma.stockItem.findUnique({
      where: { id: req.params.id },
      include: {
        purchaseItem: { select: { purchaseId: true } },
        billItems: { select: { id: true }, take: 1 },
      },
    });
    if (!existing) {
      res.status(404).json({ error: "Stock item not found" });
      return;
    }
    if (existing.status === "SOLD" || existing.billItems.length > 0) {
      res.status(400).json({
        error: "This phone is sold. Remove it from the bill first.",
      });
      return;
    }

    const purchaseId = existing.purchaseItem?.purchaseId || null;
    let purchaseDeleted = false;

    await prisma.$transaction(async (tx) => {
      await binStockItem(tx, existing.id, req.user);
      await tx.stockItem.delete({ where: { id: existing.id } });

      if (!purchaseId) return;

      const siblings = await tx.purchaseItem.findMany({
        where: { purchaseId },
        include: { stockItem: { select: { purchasePrice: true } } },
      });

      if (!siblings.length) {
        await tx.purchase.delete({ where: { id: purchaseId } });
        purchaseDeleted = true;
        return;
      }

      const totalAmount = siblings.reduce(
        (sum, row) => sum + row.stockItem.purchasePrice,
        0,
      );
      await setPurchaseTotal(tx, purchaseId, totalAmount);
    });

    res.json({
      data: {
        id: existing.id,
        purchaseId,
        purchaseDeleted,
      },
    });
  } catch (error) {
    next(error);
  }
});
