import crypto from "crypto";
import type { Request } from "express";

/**
 * Public bill links: /b/<saleId>?k=<code>. The code is an HMAC of the bill id,
 * so a link opens only its own bill and can't be guessed for another one.
 * Nothing is stored; the PDF is made fresh when the link is opened.
 */
const SECRET = `${process.env.JWT_SECRET || "suraj-mobile-dev-secret-change-in-production"}:bill-link`;

export function billLinkCode(saleId: string) {
  return crypto.createHmac("sha256", SECRET).update(saleId).digest("base64url").slice(0, 22);
}

export function billLinkOk(saleId: string, code: unknown) {
  if (typeof code !== "string" || code.length !== 22) return false;
  const want = Buffer.from(billLinkCode(saleId));
  const got = Buffer.from(code);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

/** Full link on the address the app is opened from. */
export function billLinkUrl(req: Request, saleId: string) {
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol).split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  return `${proto}://${host}/b/${saleId}?k=${billLinkCode(saleId)}`;
}
