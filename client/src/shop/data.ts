import { useCallback, useEffect, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "/api";

export type ShopPhone = {
  id: string;
  name: string;
  brand: string;
  condition: "NEW" | "USED";
  storage: string;
  ram: string;
  color: string;
  includes: string[];
  photos: string[];
  addedAt: string;
};

export type ShopInfo = {
  name: string;
  address: string;
  phone: string;
  instagram: string;
  gstin: string;
  whatsapp: string;
};

export type Shopfront = { shop: ShopInfo; phones: ShopPhone[] };

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE}/shop${path}`);
  if (!response.ok) throw new Error(String(response.status));
  return ((await response.json()) as { data: T }).data;
}

/** The stock, read again when the visitor comes back to the tab. */
export function useShopfront() {
  const [data, setData] = useState<Shopfront | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await get<Shopfront>(""));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  return { data, failed: failed && !data, reload: load };
}

/** One phone by id: also for links to phones that are already sold. */
export const fetchPhone = (id: string) =>
  get<{ phone: ShopPhone; sold: boolean }>(`/phones/${encodeURIComponent(id)}`);

export const photoUrl = (id: string, size: "card" | "full") =>
  `${API_BASE}/shop/photos/${id}${size === "card" ? "?size=card" : ""}`;

export const conditionLabel = (phone: ShopPhone) =>
  phone.condition === "NEW" ? "New" : "Second hand";

export const memoryLabel = (phone: ShopPhone) =>
  [phone.ram, phone.storage].filter(Boolean).join(" + ");

export const specLine = (phone: ShopPhone) =>
  [memoryLabel(phone), phone.color].filter(Boolean).join(" · ");

export const phoneUrl = (phone: ShopPhone) => `${window.location.origin}/shop/${phone.id}`;

const whatsappLink = (shop: ShopInfo, text: string) =>
  `https://wa.me/${shop.whatsapp}?text=${encodeURIComponent(text)}`;

export function enquiryLink(shop: ShopInfo, phone: ShopPhone) {
  return whatsappLink(
    shop,
    `Hi ${shop.name}, I want to purchase this phone.\n\n*${phone.name}*\n${specLine(phone)} · ${conditionLabel(phone)}\n${phoneUrl(phone)}\n\nPlease give me more details.`,
  );
}

/** One message for several favourites. */
export const enquiryLinkForAll = (shop: ShopInfo, phones: ShopPhone[]) =>
  whatsappLink(
    shop,
    `Hi ${shop.name}, I want to purchase one of these phones.\n\n${phones
      .map((phone, i) => `${i + 1}. *${phone.name}*\n${specLine(phone)} · ${conditionLabel(phone)}\n${phoneUrl(phone)}`)
      .join("\n\n")}\n\nPlease give me more details.`,
  );

export const askLink = (shop: ShopInfo, wanted?: string) =>
  whatsappLink(
    shop,
    wanted
      ? `Hi ${shop.name}, I am looking for: ${wanted}. Do you have it?`
      : `Hi ${shop.name}, I want to buy a phone.`,
  );

export const mapLink = (shop: ShopInfo) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.name}, ${shop.address}`)}`;

const DAY = 86_400_000;
export const isJustIn = (phone: ShopPhone) => Date.now() - Date.parse(phone.addedAt) < 7 * DAY;

export function matchesSearch(phone: ShopPhone, query: string) {
  const text = [phone.brand, phone.name, phone.storage, phone.ram, phone.color, conditionLabel(phone)]
    .join(" ")
    .toLowerCase();
  const joined = text.replace(/\s+/g, "");
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word) || joined.includes(word));
}

/** "9516533556" → "95165 33556" */
export const readablePhone = (digits: string) => digits.slice(-10).replace(/^(\d{5})/, "$1 ");
