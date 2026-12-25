import { ApiError, getAuthToken } from "./api";
import { compressImage } from "./imageCompress";

/** Website photos (/shop) of a stock mobile or an accessory. */
export type ShopPhotoKind = "MOBILE" | "ACC";
export type ShopPhotoSlot = 1 | 2;
export type ShopPhoto = { id: string; refId: string; slot: number };

const API_BASE = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");

export const shopPhotoUrl = (id: string, size: "full" | "thumb") => `${API_BASE}/shop/photo/${id}/${size}`;

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/shop-photos/${path}`, {
      ...init,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection.", 0);
  }
  const body = (await response.json().catch(() => ({}))) as { data?: T; error?: string };
  if (!response.ok) throw new ApiError(body.error || "Could not save the photo", response.status);
  return body.data as T;
}

export const listShopPhotos = (kind: ShopPhotoKind) => call<ShopPhoto[]>(kind);

/** The secret code in the wholesale website link. */
export type WholesaleLink = { code: string; canReset: boolean };
export const getWholesaleLink = () => call<WholesaleLink>("wholesale-link");
export const resetWholesaleLink = () => call<WholesaleLink>("wholesale-link", { method: "POST" });

/** Shrinks the photo on the phone (large + small copy) and saves it. */
export async function uploadShopPhoto(kind: ShopPhotoKind, refId: string, slot: ShopPhotoSlot, file: File) {
  const [full, thumb] = [await compressImage(file), await compressImage(file, 520)];
  const form = new FormData();
  form.append("full", full.blob, "full");
  form.append("thumb", thumb.blob, "thumb");
  return call<ShopPhoto>(`${kind}/${refId}/${slot}`, { method: "POST", body: form });
}

export const removeShopPhoto = (id: string) => call<{ ok: boolean }>(id, { method: "DELETE" });
