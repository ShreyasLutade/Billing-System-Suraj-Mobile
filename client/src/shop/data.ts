import { useEffect, useSyncExternalStore } from "react";

export type Phone = {
  id: string;
  name: string;
  brand: string;
  condition: "new" | "old";
  storage: string;
  ram: string;
  color: string;
  lastOne: boolean;
  photos: string[];
  addedAt: string;
};
export type Item = {
  id: string;
  categoryId: string;
  name: string;
  type: string;
  brand: string;
  color: string;
  fits: string[];
  fitBrands: string[];
  price: number | null;
  photos: string[];
  addedAt: string;
};
export type Category = { id: string; name: string; icon: string };
export type Shop = { name: string; phone: string; address: string; instagram: string; gstin: string };
export type Catalog = { shop: Shop; phones: Phone[]; categories: Category[]; items: Item[] };

const API = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");

export const photoUrl = (id: string, size: "full" | "thumb") => `${API}/shop/photo/${id}/${size}`;

type State = { data: Catalog | null; failed: boolean };
let state: State = { data: null, failed: false };
let loadedAt = 0;
let loading = false;
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  listeners.forEach((l) => l());
}

export async function loadCatalog() {
  if (loading) return;
  loading = true;
  try {
    const response = await fetch(`${API}/shop/catalog`);
    if (!response.ok) throw new Error(String(response.status));
    set({ data: ((await response.json()) as { data: Catalog }).data, failed: false });
    loadedAt = Date.now();
  } catch {
    set({ data: state.data, failed: !state.data });
  } finally {
    loading = false;
  }
}

/** The whole shop in one small request, refreshed when the tab is reopened. */
export function useCatalog() {
  const snapshot = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden && Date.now() - loadedAt > 60_000) void loadCatalog();
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);
  return snapshot;
}

export async function fetchPhone(id: string) {
  const response = await fetch(`${API}/shop/phone/${encodeURIComponent(id)}`);
  if (!response.ok) return null;
  return ((await response.json()) as { data: { phone: Phone; soldOut: boolean } }).data;
}

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

/** "128" → "128 GB"; values staff typed with a unit stay as they are. */
export const gb = (v: string) => (/^\d+$/.test(v) ? `${v} GB` : v.replace(/(\d)([GT]B)/i, "$1 $2").toUpperCase());

export const phoneSpecs = (p: Phone) =>
  [p.ram && `${gb(p.ram)} RAM`, p.storage && gb(p.storage), p.color].filter(Boolean) as string[];

export function tally<T>(list: T[], of: (row: T) => string | string[]) {
  const map = new Map<string, number>();
  for (const row of list) for (const key of [of(row)].flat()) if (key) map.set(key, (map.get(key) ?? 0) + 1);
  return [...map].sort((a, b) => Number(a[0] === "Other") - Number(b[0] === "Other") || b[1] - a[1] || a[0].localeCompare(b[0]));
}

/* ---- Accessory categories, in the words a customer looks for ---- */

type Look = { icon: string; label: string; hint: string; group: GroupKey; tint: string };
type GroupKey = "protect" | "listen" | "power" | "more";

export const GROUPS: Array<{ key: GroupKey; title: string; text: string }> = [
  { key: "protect", title: "Protect your phone", text: "Covers and screen glass" },
  { key: "listen", title: "Listen", text: "Earbuds, neckbands, headphones and speakers" },
  { key: "power", title: "Charge", text: "Chargers, cables and power banks" },
  { key: "more", title: "Wear and more", text: "Watches and everything else" },
];

const LOOKS: Record<string, Omit<Look, "icon">> = {
  smartphone: { label: "Covers", hint: "Back covers", group: "protect", tint: "#dcd6fb" },
  shield: { label: "Screen glass", hint: "Tempered and privacy glass", group: "protect", tint: "#c5ecec" },
  headphones: { label: "Headphones", hint: "Over the ear", group: "listen", tint: "#cfdcf8" },
  neckband: { label: "Neckbands", hint: "Wireless, round the neck", group: "listen", tint: "#c9eadb" },
  ear: { label: "Earbuds", hint: "True wireless", group: "listen", tint: "#e3e6e6" },
  speaker: { label: "Speakers", hint: "Bluetooth speakers", group: "listen", tint: "#f6dbc8" },
  plug: { label: "Chargers", hint: "Adapters and fast chargers", group: "power", tint: "#d5e5e8" },
  cable: { label: "Cables", hint: "Type-C, Lightning and more", group: "power", tint: "#d3e9d8" },
  battery: { label: "Power banks", hint: "Charge on the go", group: "power", tint: "#d2def5" },
  watch: { label: "Smart watches", hint: "On your wrist", group: "more", tint: "#e6dbf3" },
};
const STARTER: Record<string, string> = {
  cover: "smartphone",
  glass: "shield",
  headphone: "headphones",
  neckband: "neckband",
  earbuds: "ear",
  charger: "plug",
  cable: "cable",
  speaker: "speaker",
  "power bank": "battery",
  "smart watch": "watch",
};

/** Starter categories get a fuller name; ones the shop made keep their own. */
export function look(c: Category): Look {
  const starter = STARTER[c.name.trim().toLowerCase()];
  if (starter) return { icon: starter, ...LOOKS[starter] };
  const near = LOOKS[c.icon];
  return { icon: c.icon, label: c.name, hint: "", group: near?.group ?? "more", tint: near?.tint ?? "#d9e4e2" };
}

/** Covers without a photo are drawn in different colours, so a shelf of them doesn't look copied. */
export function artHue(item: Item, icon?: string) {
  if (icon !== "smartphone" || item.photos.length) return undefined;
  let n = 0;
  for (const ch of item.id) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return `hue-rotate(${(n % 9) * 40}deg)`;
}

/* ---- WhatsApp enquiry ---- */

export function enquiryUrl(shop: Shop, what: { phone?: Phone; item?: Item; photos?: boolean }) {
  const { phone, item } = what;
  const lines = [
    `Hi ${shop.name}, I want to purchase this. Please give me more details.`,
    "",
    ...(phone
      ? [`*${phone.name}* (${phone.condition === "new" ? "New" : "Old"})`, phoneSpecs(phone).join(" · ")]
      : item
        ? [`*${item.name}*`, item.price ? rupees(item.price) : ""]
        : []),
    phone || item ? `${location.origin}/shop/${phone ? "m" : "a"}/${(phone ?? item)!.id}` : "",
    what.photos ? "\nPlease send me its photos also." : "",
  ];
  const text = lines.filter((l, i) => l || i === 1).join("\n").trim();
  return `https://wa.me/91${shop.phone}?text=${encodeURIComponent(phone || item ? text : `Hi ${shop.name}, I need some help.`)}`;
}

export const mapsUrl = (shop: Shop) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.name}, ${shop.address}`)}`;

/* ---- "My phone" brand, remembered on this device ---- */
const MY = "shop_my_phone";
export const readMyBrand = () => {
  try {
    return localStorage.getItem(MY) ?? "";
  } catch {
    return "";
  }
};
export const saveMyBrand = (brand: string) => {
  try {
    localStorage.setItem(MY, brand);
  } catch {
    /* private mode */
  }
};
