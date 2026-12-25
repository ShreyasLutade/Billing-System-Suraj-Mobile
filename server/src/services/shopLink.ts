import crypto from "crypto";
import { prisma } from "../lib/prisma";

/**
 * The wholesale website link is /shop/w/<code>. Anyone holding it sees
 * wholesale prices, so the code can't be guessed and admin can replace it.
 */
const KEY = "wholesaleCode";
const newCode = () => crypto.randomBytes(9).toString("base64url").replace(/[-_]/g, "x");

export async function wholesaleCode() {
  const row = await prisma.shopSetting.upsert({ where: { key: KEY }, create: { key: KEY, value: newCode() }, update: {} });
  return row.value;
}

export async function resetWholesaleCode() {
  const value = newCode();
  await prisma.shopSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
  return value;
}

export async function isWholesaleCode(code: string) {
  const row = await prisma.shopSetting.findUnique({ where: { key: KEY } });
  if (!row) return false;
  const [a, b] = [code, row.value].map((v) => crypto.createHash("sha256").update(v).digest());
  return crypto.timingSafeEqual(a, b);
}
