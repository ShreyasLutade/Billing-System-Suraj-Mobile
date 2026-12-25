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
  price: number | null;
  photos: string[];
  addedAt: string;
};
export type Category = { id: string; name: string; icon: string };
export type Shop = { name: string; phone: string; address: string; instagram: string; gstin: string };
export type Catalog = { wholesale: boolean; shop: Shop; phones: Phone[]; categories: Category[]; items: Item[] };

/** /shop is the retail site; /shop/w/<code> is the same shop at wholesale rates. */
export const CODE = location.pathname.match(/^\/shop\/w\/([^/]+)/)?.[1] ?? "";
export const WHOLESALE = Boolean(CODE);
export const BASE = CODE ? `/shop/w/${CODE}` : "/shop";
/** Safe to pass on: always the retail page. */
export const publicUrl = (path: string) => `${location.origin}/shop${path}`;

export const API = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");

export const photoUrl = (id: string, size: "full" | "thumb") => `${API}/shop/photo/${id}/${size}`;

type State = { data: Catalog | null; failed: boolean; closed?: boolean };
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
    const response = await fetch(`${API}/shop/catalog${CODE ? `?w=${CODE}` : ""}`);
    if (response.status === 403) return set({ data: null, failed: true, closed: true });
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

/** One short line for cards: "6/128 GB · Black". */
export const shortSpecs = (p: Phone) =>
  [/^\d+$/.test(p.ram) && /^\d+$/.test(p.storage) ? `${p.ram}/${p.storage} GB` : [p.ram, p.storage].filter(Boolean).map(gb).join("/"), p.color]
    .filter(Boolean)
    .join(" · ");
export function tally<T>(list: T[], of: (row: T) => string | string[]) {
  const map = new Map<string, number>();
  for (const row of list) for (const key of [of(row)].flat()) if (key) map.set(key, (map.get(key) ?? 0) + 1);
  return [...map].sort((a, b) => Number(a[0] === "Other") - Number(b[0] === "Other") || b[1] - a[1] || a[0].localeCompare(b[0]));
}

/* ---- Accessory categories, in the words a customer looks for ---- */

type Look = { icon: string; label: string; hint: string; tint: string };
const LOOKS: Record<string, Omit<Look, "icon">> = {
  smartphone: { label: "Covers", hint: "Back covers", tint: "#dcd6fb" },
  shield: { label: "Screen glass", hint: "Tempered and privacy glass", tint: "#c5ecec" },
  headphones: { label: "Headphones", hint: "Over the ear", tint: "#cfdcf8" },
  neckband: { label: "Neckbands", hint: "Wireless, round the neck", tint: "#c9eadb" },
  ear: { label: "Earbuds", hint: "True wireless", tint: "#e3e6e6" },
  speaker: { label: "Speakers", hint: "Bluetooth speakers", tint: "#f6dbc8" },
  plug: { label: "Chargers", hint: "Adapters and fast chargers", tint: "#d5e5e8" },
  cable: { label: "Cables", hint: "Type-C, Lightning and more", tint: "#d3e9d8" },
  battery: { label: "Power banks", hint: "Charge on the go", tint: "#d2def5" },
  watch: { label: "Smart watches", hint: "On your wrist", tint: "#e6dbf3" },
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
  return { icon: c.icon, label: c.name, hint: "", tint: near?.tint ?? "#d9e4e2" };
}

/**
 * The shelf an item sits on inside its category. The type staff saved wins;
 * cables, chargers and power banks are saved by brand, so read it off the name.
 */
const SHELVES: Record<string, Array<[RegExp, string]>> = {
  cable: [
    [/\b(3|4|2)\s*-?\s*in\s*-?\s*1\b|multi/i, "3-in-1 and multi"],
    [/\b(aux|hdmi|otg|audio|3\.5)/i, "AUX, OTG and HDMI"],
    [/lightning|iphone|apple|\bios\b|c\s*(to|-)\s*l\b/i, "For iPhone"],
    [/(type\s*-?\s*)?\bc\s*(to|-|2)\s*(type\s*-?\s*)?c\b/i, "Type-C to Type-C"],
    [/type\s*-?\s*c\b|usb\s*-?\s*c\b|\bc\s*-?\s*type\b/i, "Type-C"],
    [/micro|\bv8\b/i, "Micro USB"],
  ],
  plug: [
    [/\bcar\b/i, "Car chargers"],
    [/wireless|magsafe/i, "Wireless chargers"],
    [/iphone|apple|lightning/i, "For iPhone"],
    [/\b([2-9]\d|1\d\d)\s*w\b|fast|turbo|dart|vooc|warp|gan|\bpd\b/i, "Fast chargers"],
  ],
  battery: [
    [/magsafe|wireless/i, "Wireless"],
    [/\b[2-9]\d[ ,]?000|\b[2-9]\dk\b/i, "20,000 mAh and above"],
    [/\b1\d[ ,]?000|\b1\dk\b/i, "10,000 mAh"],
  ],
};
export function shelfOf(item: Item, category?: Category) {
  if (item.type) return item.type;
  const rules = category && SHELVES[look(category).icon];
  if (!rules) return "";
  return rules.find(([re]) => re.test(item.name))?.[1] ?? `Other ${look(category).label.toLowerCase()}`;
}

/** Covers without a photo are drawn in different colours, so a shelf of them doesn't look copied. */
export function artHue(item: Item, icon?: string) {
  if (icon !== "smartphone" || item.photos.length) return undefined;
  let n = 0;
  for (const ch of item.id) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return `hue-rotate(${(n % 9) * 40}deg)`;
}

/* ---- WhatsApp enquiry ---- */

export function enquiryUrl(shop: Shop, what: { phone?: Phone; item?: Item; photos?: boolean; need?: string; model?: string }) {
  const { phone, item } = what;
  const lines = [
    `Hi ${shop.name}, I want to purchase this${WHOLESALE ? " in wholesale" : ""}. Please give me more details.`,
    "",
    ...(phone
      ? [`*${phone.name}* (${phone.condition === "new" ? "New" : "Old"})`, phoneSpecs(phone).join(" · ")]
      : item
        ? [`*${item.name}*`, item.price ? `${rupees(item.price)}${WHOLESALE ? " per piece (wholesale)" : ""}` : ""]
        : []),
    phone || item ? publicUrl(`/${phone ? "m" : "a"}/${(phone ?? item)!.id}`) : "",
    what.model ? `My mobile: ${what.model}` : "",
    what.photos ? "\nPlease send me its photos also." : "",
  ];
  const text = lines.filter((l, i) => l || i === 1).join("\n").trim();
  return `https://wa.me/91${shop.phone}?text=${encodeURIComponent(phone || item ? text : what.need ? `Hi ${shop.name}, I need ${what.need}. Do you have it?` : `Hi ${shop.name}, I need some help.`)}`;
}

export const mapsUrl = (shop: Shop) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.name}, ${shop.address}`)}`;
