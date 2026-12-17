import { Router } from "express";
import { z } from "zod";
import { requireAdmin } from "../middleware/auth";
import { prisma } from "../lib/prisma";
import { upsertSupplierByName } from "../services/suppliers";
import { PhotoError, attachPhotos, cleanPhotoIds, deleteOwnerPhotos, photosByOwner } from "../services/photoStore";

/**
 * Quick buy: staff buy accessories nearby, take a photo and type a name and a
 * quantity. Each unit goes straight into accessory stock (price ₹0 until the
 * owner sets it). The owner sees it in the bell, adds the per-piece price once,
 * and it stays as a history row.
 */
export const quickBuysRouter = Router();

export const QUICK_BUY_SHOPS = ["Pankaj Shopee", "Babu Mobile", "Tally"] as const;

const createSchema = z.object({
  shop: z.enum(QUICK_BUY_SHOPS, { errorMap: () => ({ message: "Pick the shop" }) }),
  name: z.string().trim().min(2, "Write the accessory name").max(100),
  quantity: z.coerce.number().int().min(1, "Quantity must be at least 1").max(200),
  photoIds: z.array(z.string()).optional(),
});

const serialize = (row: {
  id: string;
  name: string;
  quantity: number;
  shop: string | null;
  status: string;
  pricePerPiece: number | null;
  addedByName: string | null;
  createdAt: Date;
  pricedByName: string | null;
  pricedAt: Date | null;
}, photoIds: string[]) => ({
  id: row.id,
  name: row.name,
  quantity: row.quantity,
  shop: row.shop,
  status: row.status,
  pricePerPiece: row.pricePerPiece,
  addedByName: row.addedByName,
  createdAt: row.createdAt.toISOString(),
  pricedByName: row.pricedByName,
  pricedAt: row.pricedAt?.toISOString() ?? null,
  photoIds,
});

/** Anyone signed in: save a quick buy and put the units in stock. */
quickBuysRouter.post("/", async (req, res, next) => {
  try {
    const parsed = createSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Check the details" });
      return;
    }
    const { name, quantity, shop } = parsed.data;
    const photoIds = cleanPhotoIds(parsed.data.photoIds ?? []);
    const created = await prisma.$transaction(async (tx) => {
      // The shop is a normal supplier: this buy becomes a purchase on its ledger.
      const supplier = await upsertSupplierByName(tx, shop);
      const purchase = await tx.purchase.create({
        data: {
          supplierId: supplier.id,
          note: `Quick buy: ${name} ×${quantity}`,
          totalAmount: 0,
          condition: "NEW",
          createdByUserId: req.user?.id ?? null,
          createdByName: req.user?.name ?? null,
        },
      });
      const buy = await tx.quickBuy.create({
        data: {
          name,
          quantity,
          shop,
          purchaseId: purchase.id,
          addedByUserId: req.user?.id ?? null,
          addedByName: req.user?.name ?? null,
        },
      });
      for (let i = 0; i < quantity; i += 1) {
        const unit = await tx.stockItem.create({
          data: {
            kind: "ACCESSORY",
            condition: "NEW",
            platform: "ACCESSORY",
            mobileName: name,
            storage: "",
            ram: "",
            color: "",
            imei: null,
            serialNumber: null,
            purchasePrice: 0,
            suppliers: JSON.stringify([shop]),
            status: "AVAILABLE",
            quickBuyId: buy.id,
            supplierId: supplier.id,
            createdByUserId: req.user?.id ?? null,
            createdByName: req.user?.name ?? null,
          },
        });
        await tx.purchaseItem.create({ data: { purchaseId: purchase.id, stockItemId: unit.id } });
      }
      const linked = await attachPhotos(tx, photoIds, { type: "QUICK_BUY", id: buy.id });
      return { buy, linked };
    });
    res.status(201).json({ data: serialize(created.buy, created.linked) });
  } catch (error) {
    if (error instanceof PhotoError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    next(error);
  }
});

/** Owner: how many still need a price (for the bell). */
quickBuysRouter.get("/pending-count", requireAdmin, async (_req, res, next) => {
  try {
    res.json({ data: { pending: await prisma.quickBuy.count({ where: { status: "PENDING" } }) } });
  } catch (error) {
    next(error);
  }
});

/** Owner: the ones to price first, then the latest history. */
quickBuysRouter.get("/", requireAdmin, async (_req, res, next) => {
  try {
    const [pending, history] = await Promise.all([
      prisma.quickBuy.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "desc" }, take: 100 }),
      prisma.quickBuy.findMany({ where: { status: "PRICED" }, orderBy: { pricedAt: "desc" }, take: 40 }),
    ]);
    const photos = await photosByOwner("QUICK_BUY", [...pending, ...history].map((r) => r.id));
    // Priced ones keep only their info (also clears any priced before photos were dropped).
    for (const r of history) {
      if (photos.get(r.id)?.length) {
        await deleteOwnerPhotos("QUICK_BUY", r.id);
        photos.delete(r.id);
      }
    }
    const pack = (rows: typeof pending) => rows.map((r) => serialize(r, photos.get(r.id) ?? []));
    res.json({ data: { pending: pack(pending), history: pack(history) } });
  } catch (error) {
    next(error);
  }
});

const editSchema = z.object({
  shop: z.enum(QUICK_BUY_SHOPS).optional(),
  name: z.string().trim().min(2, "Write the accessory name").max(100).optional(),
  quantity: z.coerce.number().int().min(1, "Quantity must be at least 1").max(200).optional(),
  pricePerPiece: z.coerce.number().min(0.01, "Write the price per piece").max(10_000_000).optional(),
});

/**
 * Owner: change a quick buy: shop, name, quantity, price. Stock and the shop's
 * ledger follow: units are renamed / moved, extra units are added, or unsold
 * units removed (sold ones stay, so the quantity can't go below them).
 */
quickBuysRouter.patch("/:id", requireAdmin, async (req, res, next) => {
  try {
    const parsed = editSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Check the details" });
      return;
    }
    const buy = await prisma.quickBuy.findUnique({ where: { id: req.params.id } });
    if (!buy) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const input = parsed.data;
    const updated = await prisma.$transaction(async (tx) => {
      const name = input.name ?? buy.name;
      const shop = input.shop ?? buy.shop ?? null;
      const quantity = input.quantity ?? buy.quantity;
      const price = input.pricePerPiece !== undefined ? Math.round(input.pricePerPiece * 100) / 100 : buy.pricePerPiece;
      const supplier = shop ? await upsertSupplierByName(tx, shop) : null;
      const units = await tx.stockItem.findMany({
        where: { quickBuyId: buy.id },
        select: { id: true, status: true },
        orderBy: { createdAt: "asc" },
      });

      if (quantity < units.length) {
        const removable = units.filter((u) => u.status === "AVAILABLE");
        const remove = units.length - quantity;
        if (removable.length < remove) {
          const keep = units.length - removable.length;
          throw new QuickBuyEditError(`${keep} already sold — the quantity can't go below ${keep}`);
        }
        const ids = removable.slice(-remove).map((u) => u.id);
        await tx.stockItem.deleteMany({ where: { id: { in: ids } } });
      }

      // The unchanged units follow the new name, shop and price.
      await tx.stockItem.updateMany({
        where: { quickBuyId: buy.id },
        data: {
          mobileName: name,
          ...(supplier && shop ? { supplierId: supplier.id, suppliers: JSON.stringify([shop]) } : {}),
          ...(price ? { purchasePrice: price } : {}),
        },
      });

      for (let i = units.length; i < quantity; i += 1) {
        const unit = await tx.stockItem.create({
          data: {
            kind: "ACCESSORY",
            condition: "NEW",
            platform: "ACCESSORY",
            mobileName: name,
            storage: "",
            ram: "",
            color: "",
            imei: null,
            serialNumber: null,
            purchasePrice: price ?? 0,
            suppliers: JSON.stringify(shop ? [shop] : []),
            status: "AVAILABLE",
            quickBuyId: buy.id,
            supplierId: supplier?.id ?? null,
            createdByUserId: req.user?.id ?? null,
            createdByName: req.user?.name ?? null,
          },
        });
        if (buy.purchaseId) {
          await tx.purchaseItem.create({ data: { purchaseId: buy.purchaseId, stockItemId: unit.id } });
        }
      }

      if (buy.purchaseId) {
        await tx.purchase.updateMany({
          where: { id: buy.purchaseId },
          data: {
            note: `Quick buy: ${name} ×${quantity}`,
            totalAmount: price ? Math.round(price * quantity * 100) / 100 : 0,
            ...(supplier ? { supplierId: supplier.id } : {}),
          },
        });
      }

      return tx.quickBuy.update({
        where: { id: buy.id },
        data: {
          name,
          quantity,
          shop,
          ...(input.pricePerPiece !== undefined
            ? { status: "PRICED", pricePerPiece: price, pricedByName: req.user?.name ?? null, pricedAt: new Date() }
            : {}),
        },
      });
    });
    if (updated.status === "PRICED") await deleteOwnerPhotos("QUICK_BUY", buy.id);
    const photos = updated.status === "PRICED" ? [] : (await photosByOwner("QUICK_BUY", [buy.id])).get(buy.id) ?? [];
    res.json({ data: serialize(updated, photos) });
  } catch (error) {
    if (error instanceof QuickBuyEditError) {
      res.status(400).json({ error: error.message });
      return;
    }
    next(error);
  }
});

class QuickBuyEditError extends Error {}

/** Owner: set (or fix) the per-piece price. Sets the cost of every unit. */
quickBuysRouter.patch("/:id/price", requireAdmin, async (req, res, next) => {
  try {
    const parsed = z
      .object({ pricePerPiece: z.coerce.number().min(0.01, "Write the price per piece").max(10_000_000) })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Write the price per piece" });
      return;
    }
    const buy = await prisma.quickBuy.findUnique({ where: { id: req.params.id } });
    if (!buy) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const price = Math.round(parsed.data.pricePerPiece * 100) / 100;
    const updated = await prisma.$transaction(async (tx) => {
      await tx.stockItem.updateMany({ where: { quickBuyId: buy.id }, data: { purchasePrice: price } });
      // What we owe the shop for this buy, on its supplier ledger.
      if (buy.purchaseId) {
        await tx.purchase.updateMany({
          where: { id: buy.purchaseId },
          data: { totalAmount: Math.round(price * buy.quantity * 100) / 100 },
        });
      }
      return tx.quickBuy.update({
        where: { id: buy.id },
        data: { status: "PRICED", pricePerPiece: price, pricedByName: req.user?.name ?? null, pricedAt: new Date() },
      });
    });
    // The photo only helps the owner identify the item; once priced, only the info stays.
    await deleteOwnerPhotos("QUICK_BUY", buy.id);
    res.json({ data: serialize(updated, []) });
  } catch (error) {
    next(error);
  }
});

/**
 * New Bill "Add on": accessories in stock, grouped by name, with a photo (when
 * it came from a quick buy), how many are left, and the last price it sold for.
 */
quickBuysRouter.get("/add-ons", async (_req, res, next) => {
  try {
    const units = await prisma.stockItem.findMany({
      where: { kind: "ACCESSORY", status: "AVAILABLE" },
      select: { id: true, mobileName: true, quickBuyId: true },
      orderBy: { createdAt: "asc" },
    });
    const groups = new Map<string, { name: string; ids: string[]; quickBuyIds: Set<string> }>();
    for (const u of units) {
      const key = u.mobileName.trim().toLowerCase();
      const g = groups.get(key) ?? { name: u.mobileName.trim(), ids: [], quickBuyIds: new Set<string>() };
      g.ids.push(u.id);
      if (u.quickBuyId) g.quickBuyIds.add(u.quickBuyId);
      groups.set(key, g);
    }
    const names = [...groups.values()].map((g) => g.name);
    const lastSold = new Map<string, number>();
    if (names.length) {
      const rows = await prisma.billItem.findMany({
        where: { productName: { in: names }, stockItem: { is: { kind: "ACCESSORY" } } },
        orderBy: { bill: { billDate: "desc" } },
        take: 600,
        select: { productName: true, rate: true },
      });
      for (const r of rows) if (!lastSold.has(r.productName.trim().toLowerCase())) lastSold.set(r.productName.trim().toLowerCase(), r.rate);
    }
    const allQuickIds = [...groups.values()].flatMap((g) => [...g.quickBuyIds]);
    const photos = await photosByOwner("QUICK_BUY", allQuickIds);
    const data = [...groups.entries()]
      .map(([key, g]) => {
        const photoId = [...g.quickBuyIds].map((id) => photos.get(id)?.[0]).find(Boolean) ?? null;
        return { name: g.name, available: g.ids.length, ids: g.ids, photoId, lastPrice: lastSold.get(key) ?? null };
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    res.json({ data });
  } catch (error) {
    next(error);
  }
});
