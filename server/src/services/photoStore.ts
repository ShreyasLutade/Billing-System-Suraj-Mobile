import crypto from "crypto";
import fs from "fs";
import path from "path";
import sharp from "sharp";
import type { Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { isDemoRequest, runWithTenant } from "../lib/tenant";
import { demoDatabaseUrl } from "../lib/prisma";
import { getSqliteFilePath, isSqliteDatabaseUrl } from "./sqliteBackup";

/**
 * Photos are compressed AVIF files (older ones WebP) on the same volume as the database
 * (never inside it, so the .db stays small and backups stay fast). A Photo
 * row tracks each file: TEMP while the entry isn't saved yet, ATTACHED once
 * it belongs to an exchange phone / khata entry, DETACHED when no longer used
 * (kept PURGE_DAYS so a Recycle-bin restore still has its photos).
 */

type Tx = Prisma.TransactionClient;

export const MAX_PHOTOS_PER_ENTRY = 8;
/** Longest side of the stored photo / thumbnail (px). */
const FULL_SIZE = 1600;
const THUMB_SIZE = 360;
/** AVIF: as good to the eye as the WebP (78) used before, at about 60% of its size. */
const FULL_QUALITY = 50;
const THUMB_QUALITY = 68;
/** Uploads not saved with an entry within this time are removed. */
const TEMP_HOURS = 24;
/** Photos of removed / deleted entries are kept this long (Recycle bin is 30 days). */
const PURGE_DAYS = 45;

export type PhotoOwnerType = "EXCHANGE" | "DUE_CHARGE" | "DUE_PAYMENT" | "LEASE" | "QUICK_BUY" | "STOCK";

/** Folder for the photos: PHOTOS_DIR, else "photos" next to the database. */
export function photosRoot() {
  const base = process.env.PHOTOS_DIR?.trim()
    ? path.resolve(process.env.PHOTOS_DIR.trim())
    : isSqliteDatabaseUrl()
      ? path.join(path.dirname(getSqliteFilePath()), "photos")
      : path.resolve(__dirname, "../../uploads/photos");
  // The demo login keeps its photos apart from the shop's.
  return isDemoRequest() ? `${base}-demo` : base;
}

function filePaths(id: string) {
  if (!/^[a-z0-9]{10,40}$/i.test(id)) throw new Error("Bad photo id");
  const dir = path.join(photosRoot(), id.slice(-2));
  return {
    dir,
    full: path.join(dir, `${id}.avif`),
    /** Photos saved before AVIF. */
    oldFull: path.join(dir, `${id}.webp`),
    thumb: path.join(dir, `${id}.thumb.webp`),
  };
}

/** Write a file so it is never half-written: temp file, fsync, then rename. */
async function writeAtomic(target: string, data: Buffer) {
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  const handle = await fs.promises.open(tmp, "w", 0o640);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.promises.rename(tmp, target);
}

async function removeFiles(id: string) {
  const { full, oldFull, thumb } = filePaths(id);
  await Promise.all(
    [full, oldFull, thumb].map((file) => fs.promises.rm(file, { force: true }).catch(() => undefined)),
  );
}

/** Delete every photo of one entry for good (file and row), e.g. once its price is set. */
export async function deleteOwnerPhotos(type: PhotoOwnerType, ownerId: string) {
  const rows = await prisma.photo.findMany({ where: { ownerType: type, ownerId }, select: { id: true } });
  for (const row of rows) {
    await prisma.photo.delete({ where: { id: row.id } }).catch(() => undefined);
    await removeFiles(row.id);
  }
  return rows.length;
}

export class PhotoError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * Compress and store one uploaded image. Anything that isn't a real image is
 * refused; orientation is fixed and metadata (GPS etc.) is stripped.
 */
export async function savePhoto(
  input: Buffer,
  user: { id?: string | null; name?: string | null } | null | undefined,
) {
  let full: { data: Buffer; info: sharp.OutputInfo };
  let thumb: Buffer;
  try {
    const source = sharp(input, { failOn: "error", limitInputPixels: 80_000_000 }).rotate();
    full = await source
      .clone()
      .resize({ width: FULL_SIZE, height: FULL_SIZE, fit: "inside", withoutEnlargement: true })
      .avif({ quality: FULL_QUALITY, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    thumb = await source
      .clone()
      .resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: THUMB_QUALITY, effort: 4 })
      .toBuffer();
  } catch {
    throw new PhotoError("This file is not a photo we can read. Try a JPG or PNG photo.");
  }

  const sha256 = crypto.createHash("sha256").update(full.data).digest("hex");
  const row = await prisma.photo.create({
    data: {
      status: "TEMP",
      bytes: full.data.length,
      thumbBytes: thumb.length,
      width: full.info.width,
      height: full.info.height,
      sha256,
      createdByUserId: user?.id ?? null,
      createdByName: user?.name ?? null,
    },
  });
  const paths = filePaths(row.id);
  try {
    await fs.promises.mkdir(paths.dir, { recursive: true });
    await writeAtomic(paths.full, full.data);
    await writeAtomic(paths.thumb, thumb);
  } catch (error) {
    // No file → no row: never leave a photo that can't be shown.
    await removeFiles(row.id);
    await prisma.photo.delete({ where: { id: row.id } }).catch(() => undefined);
    throw error;
  }
  return { id: row.id, width: row.width, height: row.height, bytes: row.bytes };
}

/** Path of a stored photo (or its thumbnail), or null when missing. */
export async function photoFile(id: string, size: "full" | "thumb") {
  const row = await prisma.photo.findUnique({ where: { id }, select: { id: true } });
  if (!row) return null;
  const paths = filePaths(id);
  for (const file of size === "thumb" ? [paths.thumb] : [paths.full, paths.oldFull]) {
    try {
      await fs.promises.access(file, fs.constants.R_OK);
      return file;
    } catch {
      // Try the next one.
    }
  }
  return null;
}

/** Send a stored photo; browsers that can't show AVIF get it as WebP. */
export async function sendPhoto(req: Request, res: Response, file: string) {
  res.vary("Accept");
  if (!file.endsWith(".avif")) {
    res.type("image/webp").sendFile(file);
  } else if ((req.headers.accept ?? "").includes("image/avif")) {
    res.type("image/avif").sendFile(file);
  } else {
    res.type("image/webp").send(await sharp(file).webp({ quality: 80 }).toBuffer());
  }
}

/** Unique, valid-looking ids, at most MAX_PHOTOS_PER_ENTRY. */
export function cleanPhotoIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const ids = [
    ...new Set(
      raw.filter((v): v is string => typeof v === "string" && /^[a-z0-9]{10,40}$/i.test(v)),
    ),
  ];
  if (ids.length > MAX_PHOTOS_PER_ENTRY) {
    throw new PhotoError(`Up to ${MAX_PHOTOS_PER_ENTRY} photos per entry`);
  }
  return ids;
}

/**
 * Link uploaded photos to their entry (inside the entry's own transaction).
 * Only photos that exist and are free (TEMP / DETACHED) or already this
 * owner's can be linked; anything else is ignored.
 */
export async function attachPhotos(
  tx: Tx,
  ids: string[],
  owner: { type: PhotoOwnerType; id: string; key?: string | null },
) {
  if (!ids.length) return [] as string[];
  const rows = await tx.photo.findMany({
    where: { id: { in: ids } },
    select: { id: true, status: true, ownerType: true, ownerId: true, ownerKey: true },
  });
  // Free photos, or ones already on this entry (an edit may change the key).
  const usable = rows.filter(
    (row) =>
      row.status !== "ATTACHED" || (row.ownerType === owner.type && row.ownerId === owner.id),
  );
  const usableIds = usable.map((row) => row.id);
  if (usableIds.length) {
    await tx.photo.updateMany({
      where: { id: { in: usableIds } },
      data: {
        status: "ATTACHED",
        ownerType: owner.type,
        ownerId: owner.id,
        ownerKey: owner.key ?? null,
        detachedAt: null,
      },
    });
  }
  // Keep the order the user picked.
  return ids.filter((id) => usableIds.includes(id));
}

/**
 * Link each exchange phone's photos to its bill. Returns true when some ids
 * could not be used, so the caller re-saves the bill's JSON without them.
 */
export async function attachExchangePhotos(
  tx: Tx,
  billId: string,
  items: Array<{ imei1: string; photoIds?: string[] }>,
) {
  let changed = false;
  for (const item of items) {
    const wanted = cleanPhotoIds(item.photoIds ?? []);
    const linked = await attachPhotos(tx, wanted, { type: "EXCHANGE", id: billId, key: item.imei1 });
    if (linked.length !== (item.photoIds?.length ?? 0)) {
      item.photoIds = linked;
      changed = true;
    }
  }
  return changed;
}

/** Photo ids per owner id, in upload order (for khata entries). */
export async function photosByOwner(type: PhotoOwnerType, ownerIds: string[]) {
  const map = new Map<string, string[]>();
  if (!ownerIds.length) return map;
  const rows = await prisma.photo.findMany({
    where: { status: "ATTACHED", ownerType: type, ownerId: { in: ownerIds } },
    select: { id: true, ownerId: true },
    orderBy: { createdAt: "asc" },
  });
  for (const row of rows) {
    if (!row.ownerId) continue;
    map.set(row.ownerId, [...(map.get(row.ownerId) ?? []), row.id]);
  }
  return map;
}

type StockPhotoUnit = {
  id: string;
  condition: string;
  mobileName: string;
  storage: string;
  ram: string;
  color: string;
};

/**
 * New phones of the same model, storage, RAM and colour look the same, so
 * they share one set of website photos (this key). A second-hand phone's
 * photos are only its own (null).
 */
export function stockPhotoKey(unit: Omit<StockPhotoUnit, "id">) {
  if (unit.condition !== "NEW") return null;
  return [unit.mobileName, unit.storage, unit.ram, unit.color]
    .map((part) => (part || "").toLowerCase().replace(/\s+/g, ""))
    .join("|");
}

/** Website photo ids per stock unit: its own, else the same new model's. */
export async function stockPhotos(units: StockPhotoUnit[]) {
  const map = new Map<string, string[]>();
  if (!units.length) return map;
  // Read them all: only phones photographed for the website have these rows,
  // and an id list as long as the stock could pass SQLite's variable limit.
  const rows = await prisma.photo.findMany({
    where: { ownerType: "STOCK", status: { in: ["ATTACHED", "DETACHED"] } },
    select: { id: true, ownerId: true, ownerKey: true },
    orderBy: { createdAt: "asc" },
  });
  const byOwner = new Map<string, string[]>();
  const ownerOfKey = new Map<string, string>();
  for (const row of rows) {
    if (!row.ownerId) continue;
    byOwner.set(row.ownerId, [...(byOwner.get(row.ownerId) ?? []), row.id]);
    if (row.ownerKey) ownerOfKey.set(row.ownerKey, row.ownerId);
  }
  for (const unit of units) {
    const key = stockPhotoKey(unit);
    const ids = byOwner.get(unit.id) ?? (key ? byOwner.get(ownerOfKey.get(key) ?? "") : undefined);
    if (ids) map.set(unit.id, ids);
  }
  return map;
}

/** Save the website photos of one stock unit; ones left out are deleted. */
export async function setStockPhotos(unit: StockPhotoUnit, ids: string[]) {
  const current = (await stockPhotos([unit])).get(unit.id) ?? [];
  const rows = await prisma.photo.findMany({
    where: { id: { in: ids } },
    select: { id: true, status: true },
  });
  const usable = new Set(
    rows.filter((row) => row.status === "TEMP" || current.includes(row.id)).map((row) => row.id),
  );
  const keep = ids.filter((id) => usable.has(id));
  await prisma.photo.updateMany({
    where: { id: { in: keep } },
    data: {
      status: "ATTACHED",
      ownerType: "STOCK",
      ownerId: unit.id,
      ownerKey: stockPhotoKey(unit),
      detachedAt: null,
    },
  });
  for (const id of current.filter((old) => !keep.includes(old))) {
    await prisma.photo.delete({ where: { id } }).catch(() => undefined);
    await removeFiles(id);
  }
  return keep;
}

/** Remove an upload that was never saved (only TEMP ones, by anyone signed in). */
export async function discardTempPhoto(id: string) {
  const row = await prisma.photo.findUnique({ where: { id }, select: { status: true } });
  if (!row || row.status !== "TEMP") return false;
  await prisma.photo.delete({ where: { id } });
  await removeFiles(id);
  return true;
}

/**
 * Keep the photo table and the files in step with what entries use:
 * - in use → ATTACHED; not in use → DETACHED (dated);
 * - TEMP older than a day and DETACHED older than PURGE_DAYS are deleted
 *   (row and files).
 * Safe to run any time; it only ever deletes things nothing points to.
 */
export async function reconcilePhotos() {
  const photos = await prisma.photo.findMany({
    select: {
      id: true,
      status: true,
      ownerType: true,
      ownerId: true,
      ownerKey: true,
      createdAt: true,
      detachedAt: true,
    },
  });
  if (!photos.length) return { attached: 0, detached: 0, purged: 0 };

  const exchangeBillIds = [
    ...new Set(photos.filter((p) => p.ownerType === "EXCHANGE" && p.ownerId).map((p) => p.ownerId!)),
  ];
  const chargeIds = photos.filter((p) => p.ownerType === "DUE_CHARGE" && p.ownerId).map((p) => p.ownerId!);
  const paymentIds = photos.filter((p) => p.ownerType === "DUE_PAYMENT" && p.ownerId).map((p) => p.ownerId!);

  const leaseIds = photos.filter((p) => p.ownerType === "LEASE" && p.ownerId).map((p) => p.ownerId!);
  const liveLeases = new Set(
    (leaseIds.length
      ? await prisma.lease.findMany({ where: { id: { in: leaseIds } }, select: { id: true } })
      : []
    ).map((l) => l.id),
  );
  const quickIds = photos.filter((p) => p.ownerType === "QUICK_BUY" && p.ownerId).map((p) => p.ownerId!);
  const liveQuick = new Set(
    (quickIds.length
      ? await prisma.quickBuy.findMany({ where: { id: { in: quickIds } }, select: { id: true } })
      : []
    ).map((q) => q.id),
  );
  // Website photos stay while the phone (or the same new model) is in stock.
  const stockUnits = photos.some((p) => p.ownerType === "STOCK")
    ? await prisma.stockItem.findMany({
        where: { status: { in: ["AVAILABLE", "LEASED"] }, NOT: { kind: "ACCESSORY" } },
        select: { id: true, condition: true, mobileName: true, storage: true, ram: true, color: true },
      })
    : [];
  const liveStock = new Set(stockUnits.map((unit) => unit.id));
  const liveStockKeys = new Set(stockUnits.map((unit) => stockPhotoKey(unit)).filter(Boolean));
  const [bills, charges, payments] = await Promise.all([
    exchangeBillIds.length
      ? prisma.bill.findMany({
          where: { id: { in: exchangeBillIds } },
          select: { id: true, exchangeItemsJson: true },
        })
      : [],
    chargeIds.length
      ? prisma.dueCharge.findMany({ where: { id: { in: chargeIds } }, select: { id: true } })
      : [],
    paymentIds.length
      ? prisma.duePayment.findMany({ where: { id: { in: paymentIds } }, select: { id: true } })
      : [],
  ]);
  const usedOnBills = new Set<string>();
  for (const bill of bills) {
    for (const id of (bill.exchangeItemsJson || "").match(/[a-z0-9]{20,40}/gi) ?? []) {
      usedOnBills.add(`${bill.id}:${id}`);
    }
  }
  const liveCharges = new Set(charges.map((c) => c.id));
  const livePayments = new Set(payments.map((p) => p.id));

  const now = Date.now();
  const toAttach: string[] = [];
  const toDetach: string[] = [];
  const toPurge: string[] = [];
  for (const photo of photos) {
    const used =
      photo.ownerType === "EXCHANGE"
        ? usedOnBills.has(`${photo.ownerId}:${photo.id}`)
        : photo.ownerType === "DUE_CHARGE"
          ? liveCharges.has(photo.ownerId ?? "")
          : photo.ownerType === "QUICK_BUY"
            ? liveQuick.has(photo.ownerId ?? "")
            : photo.ownerType === "LEASE"
            ? liveLeases.has(photo.ownerId ?? "")
            : photo.ownerType === "DUE_PAYMENT"
            ? livePayments.has(photo.ownerId ?? "")
            : photo.ownerType === "STOCK"
            ? liveStock.has(photo.ownerId ?? "") || liveStockKeys.has(photo.ownerKey ?? "")
            : false;
    if (used) {
      if (photo.status !== "ATTACHED") toAttach.push(photo.id);
      continue;
    }
    if (photo.status === "TEMP") {
      if (now - photo.createdAt.getTime() > TEMP_HOURS * 3600_000) toPurge.push(photo.id);
      continue;
    }
    if (photo.status === "ATTACHED" || !photo.detachedAt) {
      toDetach.push(photo.id);
      continue;
    }
    if (now - photo.detachedAt.getTime() > PURGE_DAYS * 86_400_000) toPurge.push(photo.id);
  }

  if (toAttach.length) {
    await prisma.photo.updateMany({
      where: { id: { in: toAttach } },
      data: { status: "ATTACHED", detachedAt: null },
    });
  }
  if (toDetach.length) {
    await prisma.photo.updateMany({
      where: { id: { in: toDetach } },
      data: { status: "DETACHED", detachedAt: new Date() },
    });
  }
  for (const id of toPurge) {
    await prisma.photo.delete({ where: { id } }).catch(() => undefined);
    await removeFiles(id);
  }
  return { attached: toAttach.length, detached: toDetach.length, purged: toPurge.length };
}

/** Storage used by photos (from the table, so it's instant), by the database, and what the disk has. */
export async function photoUsage() {
  const agg = await prisma.photo.aggregate({
    where: { status: { not: "TEMP" } },
    _count: { _all: true },
    _sum: { bytes: true, thumbBytes: true },
  });
  const live = isSqliteDatabaseUrl() ? getSqliteFilePath() : null;
  const sizes = await Promise.all(
    (live ? [live, `${live}-wal`] : []).map((file) =>
      fs.promises.stat(file).then((s) => s.size, () => 0),
    ),
  );
  const disk = await fs.promises
    .statfs(live ? path.dirname(live) : photosRoot())
    .then((d) => ({ total: d.blocks * d.bsize, free: d.bavail * d.bsize }))
    .catch(() => null);
  return {
    count: agg._count._all,
    bytes: (agg._sum.bytes ?? 0) + (agg._sum.thumbBytes ?? 0),
    databaseBytes: sizes.reduce((sum, size) => sum + size, 0),
    disk,
  };
}

/** Every stored photo file (for the photos backup zip). */
export async function listPhotoFiles() {
  const rows = await prisma.photo.findMany({
    where: { status: { not: "TEMP" } },
    select: { id: true, sha256: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((row) => {
    const { full, oldFull } = filePaths(row.id);
    return { ...row, file: !fs.existsSync(full) && fs.existsSync(oldFull) ? oldFull : full };
  });
}

/** Run reconcile at start and then every 6 hours. */
export function startPhotoMaintenance() {
  const run = () =>
    reconcilePhotos()
      .then(async (result) => {
        // The demo login's photos are tidied the same way.
        if (demoDatabaseUrl()) {
          await runWithTenant(true, () => reconcilePhotos()).catch(() => undefined);
        }
        if (result.purged || result.detached) {
          console.log(
            `[photos] cleanup: ${result.detached} unused, ${result.purged} removed`,
          );
        }
      })
      .catch((error) => console.warn("[photos] cleanup skipped:", error));
  setTimeout(run, 60_000);
  setInterval(run, 6 * 3600_000).unref();
}
