import fs from "fs";
import path from "path";
import { getSqliteFilePath, isSqliteDatabaseUrl } from "../services/sqliteBackup";

export type ShopPhotoKind = "MOBILE" | "ACC";
export type ShopPhotoSize = "full" | "thumb";

/** Photo files live beside the database, so on Railway they are on the volume. */
export function shopPhotoDir() {
  if (process.env.SHOP_PHOTO_DIR) return process.env.SHOP_PHOTO_DIR;
  const base = isSqliteDatabaseUrl() ? path.dirname(getSqliteFilePath()) : process.cwd();
  return path.join(base, "shop-photos");
}

export function shopPhotoPath(photo: { id: string; ext: string }, size: ShopPhotoSize) {
  return path.join(shopPhotoDir(), `${photo.id}-${size}.${photo.ext}`);
}

export async function saveShopPhotoFiles(photo: { id: string; ext: string }, full: Buffer, thumb: Buffer) {
  await fs.promises.mkdir(shopPhotoDir(), { recursive: true });
  await fs.promises.writeFile(shopPhotoPath(photo, "full"), full);
  await fs.promises.writeFile(shopPhotoPath(photo, "thumb"), thumb);
}

export async function removeShopPhotoFiles(photo: { id: string; ext: string }) {
  await Promise.all(
    (["full", "thumb"] as const).map((size) => fs.promises.rm(shopPhotoPath(photo, size), { force: true })),
  );
}

/** What the file really is, from its first bytes (never the claimed type). */
export function imageExt(bytes: Buffer): "webp" | "jpg" | null {
  if (bytes.length < 16) return null;
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "webp";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  return null;
}
