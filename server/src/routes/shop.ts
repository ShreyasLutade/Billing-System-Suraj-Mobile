import fs from "fs";
import zlib from "zlib";
import { Router, type Request } from "express";
import multer from "multer";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { canUseAccessories } from "../lib/accShop";
import {
  imageExt,
  removeShopPhotoFiles,
  saveShopPhotoFiles,
  shopPhotoPath,
  type ShopPhotoKind,
} from "../lib/shopPhotos";
import { clearShopCatalog, findShopPhone, shopCatalog, type ShopCatalog } from "../services/shopCatalog";

/** Public website data: no login. */
export const shopRouter = Router();

let zipped: { from: ShopCatalog; body: Buffer } | null = null;

shopRouter.get("/catalog", async (req, res, next) => {
  try {
    const data = await shopCatalog();
    res.setHeader("Cache-Control", "public, max-age=20");
    res.setHeader("Vary", "Accept-Encoding");
    if (!req.acceptsEncodings("gzip")) {
      res.json({ data });
      return;
    }
    if (zipped?.from !== data) zipped = { from: data, body: zlib.gzipSync(JSON.stringify({ data })) };
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Encoding", "gzip");
    res.send(zipped.body);
  } catch (error) {
    next(error);
  }
});

/** Phone model names only, for "Which mobile do you have?". */
shopRouter.get("/models", async (_req, res, next) => {
  try {
    const rows = await prisma.phoneModel.findMany({ distinct: ["name"], select: { name: true }, orderBy: { name: "asc" } });
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.json({ data: rows.map((r) => r.name) });
  } catch (error) {
    next(error);
  }
});

shopRouter.get("/phone/:id", async (req, res, next) => {
  try {
    const found = await findShopPhone(req.params.id);
    if (!found) {
      res.status(404).json({ error: "This phone was not found" });
      return;
    }
    res.json({ data: found });
  } catch (error) {
    next(error);
  }
});

/** A replaced photo gets a new id, so these can be cached for good. */
shopRouter.get("/photo/:id/:size", async (req, res, next) => {
  try {
    const size = req.params.size === "thumb" ? "thumb" : "full";
    const photo = await prisma.shopPhoto.findUnique({ where: { id: req.params.id } });
    const file = photo ? shopPhotoPath(photo, size) : null;
    if (!photo || !file || !fs.existsSync(file)) {
      res.status(404).json({ error: "No photo" });
      return;
    }
    res.setHeader("Content-Type", photo.ext === "jpg" ? "image/jpeg" : "image/webp");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    fs.createReadStream(file).on("error", next).pipe(res);
  } catch (error) {
    next(error);
  }
});

/** Staff side: add, replace and remove website photos. */
export const shopPhotosRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  // Compressed in the browser first (see client lib/imageCompress).
  limits: { fileSize: 700 * 1024, files: 2 },
});

function photoKind(req: Request): ShopPhotoKind | null {
  const kind = String(req.params.kind || "").toUpperCase();
  return kind === "MOBILE" || kind === "ACC" ? kind : null;
}

function mayUse(req: Request) {
  return Boolean(req.user && !req.user.repairShop && canUseAccessories(req.user));
}

shopPhotosRouter.use((req, res, next) => {
  if (!mayUse(req)) {
    res.status(403).json({ error: "This account can't change website photos" });
    return;
  }
  next();
});

shopPhotosRouter.get("/:kind", async (req, res, next) => {
  try {
    const kind = photoKind(req);
    if (!kind) {
      res.status(400).json({ error: "Unknown photo type" });
      return;
    }
    const rows = await prisma.shopPhoto.findMany({
      where: { kind, ...(typeof req.query.refId === "string" ? { refId: req.query.refId } : {}) },
      select: { id: true, refId: true, slot: true },
      orderBy: { slot: "asc" },
    });
    res.json({ data: rows });
  } catch (error) {
    next(error);
  }
});

shopPhotosRouter.post(
  "/:kind/:refId/:slot",
  (req, res, next) => {
    upload.fields([
      { name: "full", maxCount: 1 },
      { name: "thumb", maxCount: 1 },
    ])(req, res, (error: unknown) => {
      if (error) {
        res.status(400).json({ error: "Photo is too large. Try another photo." });
        return;
      }
      next();
    });
  },
  async (req, res, next) => {
    try {
      const kind = photoKind(req);
      const slot = Number(req.params.slot);
      const { refId } = req.params;
      if (!kind || (slot !== 1 && slot !== 2)) {
        res.status(400).json({ error: "Unknown photo type" });
        return;
      }
      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const full = files?.full?.[0]?.buffer;
      const thumb = files?.thumb?.[0]?.buffer;
      const ext = full && imageExt(full);
      if (!full || !thumb || !ext || imageExt(thumb) !== ext) {
        res.status(400).json({ error: "Choose a photo" });
        return;
      }
      const owner =
        kind === "MOBILE"
          ? await prisma.stockItem.findUnique({ where: { id: refId }, select: { id: true } })
          : await prisma.accProduct.findUnique({ where: { id: refId }, select: { id: true } });
      if (!owner) {
        res.status(404).json({ error: "This item was not found in stock" });
        return;
      }
      const where = { kind_refId_slot: { kind, refId, slot } };
      const old = await prisma.shopPhoto.findUnique({ where });
      const photo = await prisma.$transaction(async (tx) => {
        if (old) await tx.shopPhoto.delete({ where });
        const made = await tx.shopPhoto.create({
          data: { kind, refId, slot, ext, createdByName: req.user?.name || null },
          select: { id: true, refId: true, slot: true, ext: true },
        });
        // Inside the transaction: if the disk write fails, the old photo stays.
        await saveShopPhotoFiles(made, full, thumb);
        return made;
      });
      if (old) await removeShopPhotoFiles(old);
      clearShopCatalog();
      res.status(201).json({ data: { id: photo.id, refId, slot } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        res.status(409).json({ error: "Someone just added this photo. Refresh and try again." });
        return;
      }
      next(error);
    }
  },
);

shopPhotosRouter.delete("/:id", async (req, res, next) => {
  try {
    const photo = await prisma.shopPhoto.findUnique({ where: { id: req.params.id } });
    if (photo) {
      await prisma.shopPhoto.delete({ where: { id: photo.id } });
      await removeShopPhotoFiles(photo);
      clearShopCatalog();
    }
    res.json({ data: { ok: true } });
  } catch (error) {
    next(error);
  }
});
