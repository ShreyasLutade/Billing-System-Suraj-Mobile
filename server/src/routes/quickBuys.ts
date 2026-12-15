import { Router } from "express";
import { z } from "zod";
import { requireAdmin } from "../middleware/auth";
import { prisma } from "../lib/prisma";
import { PhotoError, attachPhotos, cleanPhotoIds, deleteOwnerPhotos, photosByOwner } from "../services/photoStore";

/**
 * Quick buy: staff buy accessories nearby, take a photo and type a name and a
 * quantity. Each unit goes straight into accessory stock (price ₹0 until the
 * owner sets it). The owner sees it in the bell, adds the per-piece price once,
 * and it stays as a history row.
 */
export const quickBuysRouter = Router();

const createSchema = z.object({
  name: z.string().trim().min(2, "Write the accessory name").max(100),
  quantity: z.coerce.number().int().min(1, "Quantity must be at least 1").max(200),
  photoIds: z.array(z.string()).optional(),
});

const serialize = (row: {
  id: string;
  name: string;
  quantity: number;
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
    const { name, quantity } = parsed.data;
    const photoIds = cleanPhotoIds(parsed.data.photoIds ?? []);
    const created = await prisma.$transaction(async (tx) => {
      const buy = await tx.quickBuy.create({
        data: {
          name,
          quantity,
          addedByUserId: req.user?.id ?? null,
          addedByName: req.user?.name ?? null,
        },
      });
      for (let i = 0; i < quantity; i += 1) {
        await tx.stockItem.create({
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
            suppliers: "[]",
            status: "AVAILABLE",
            quickBuyId: buy.id,
            createdByUserId: req.user?.id ?? null,
            createdByName: req.user?.name ?? null,
          },
        });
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
