import { prisma } from "../lib/prisma";
import { capacityDigits } from "../lib/capacity";
import { includedAccessoriesList } from "../lib/exchangeItems";
import { PHONE_MODEL_SEEDS } from "../data/phoneModels";
import { stockPhotoKey, stockPhotos } from "./photoStore";
import { shopContact } from "./pdf";

/**
 * What the public website shows. Everything here can be seen by anyone, so
 * only these fields ever leave the server: never cost, supplier, IMEI,
 * serial number, staff names or how many units there are.
 */
export type ShopPhone = {
  id: string;
  name: string;
  brand: string;
  condition: "NEW" | "USED";
  storage: string;
  ram: string;
  color: string;
  /** Second hand: "Box", "Charger", … that come with it. */
  includes: string[];
  photos: string[];
  addedAt: string;
};

export function shopInfo() {
  return {
    name: shopContact.name,
    address: shopContact.address,
    phone: shopContact.phone,
    instagram: shopContact.instagram.replace(/^@/, ""),
    gstin: shopContact.gstin,
    /** One number for calls and WhatsApp. */
    whatsapp: `91${shopContact.phone.replace(/\D/g, "").slice(-10)}`,
  };
}

const BRANDS: Array<[RegExp, string]> = [
  [/^(apple|iphone|ipad)/i, "Apple"],
  [/^(samsung|galaxy)/i, "Samsung"],
  [/^(redmi|xiaomi|mi)\b/i, "Xiaomi"],
  [/^poco/i, "POCO"],
  [/^(realme|relame)/i, "realme"],
  [/^iqoo/i, "iQOO"],
  [/^vivo/i, "vivo"],
  [/^(oppo|reno)/i, "OPPO"],
  [/^one\s?plus/i, "OnePlus"],
  [/^(moto|motorola)/i, "Motorola"],
  [/^(nothing|cmf)/i, "Nothing"],
  [/^(google|pixel)/i, "Google"],
  [/^nokia/i, "Nokia"],
  [/^infinix/i, "Infinix"],
  [/^tech?no/i, "Tecno"],
  [/^itel/i, "itel"],
  [/^lava/i, "Lava"],
  [/^honor/i, "Honor"],
  [/^huawei/i, "Huawei"],
  [/^jio/i, "Jio"],
];

const squash = (value: string) => value.toLowerCase().replace(/\s+/g, "");

/** "y19s5g" → vivo, for names typed without the brand. */
const SEED_BRANDS = new Map<string, string>();
for (const seed of PHONE_MODEL_SEEDS) {
  const [first, ...rest] = seed.name.split(" ");
  const brand = BRANDS.find(([rule]) => rule.test(first))?.[1];
  if (brand && rest.length) SEED_BRANDS.set(squash(rest.join(" ")), brand);
}

function brandOf(name: string, platform: string) {
  // The name wins: some Android phones were saved under iPhone by mistake.
  const named = BRANDS.find(([rule]) => rule.test(name.trim()))?.[1];
  if (named) return named;
  return platform === "IOS" ? "Apple" : (SEED_BRANDS.get(squash(name)) ?? "Other");
}

const WORDS: Record<string, string> = {
  iphone: "iPhone", ipad: "iPad", oppo: "OPPO", vivo: "vivo", iqoo: "iQOO", poco: "POCO",
  realme: "realme", oneplus: "OnePlus", cmf: "CMF",
  relame: "realme", techno: "Tecno", se: "SE", fe: "FE", ce: "CE", gt: "GT",
};

/** Tidy names typed in all small or all capital letters: "IPHONE 13 PRO" → "iPhone 13 Pro". */
function displayName(raw: string) {
  const name = raw.trim().replace(/\s+/g, " ");
  return name
    .split(" ")
    .map((word) => {
      const known = WORDS[word.toLowerCase()];
      if (known) return known;
      if (/^[45]g$/i.test(word)) return word.toUpperCase();
      const oneCase = name === name.toLowerCase() || name === name.toUpperCase();
      if (!oneCase) return word;
      if (/\d/.test(word)) return word.toUpperCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

function displayColor(raw: string) {
  return raw
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

function displayCapacity(raw: string) {
  const digits = capacityDigits(raw || "");
  if (!/^\d+$/.test(digits)) return digits;
  const gb = Number(digits);
  return gb >= 1024 && gb % 1024 === 0 ? `${gb / 1024} TB` : `${gb} GB`;
}

const unitSelect = {
  id: true,
  platform: true,
  condition: true,
  mobileName: true,
  storage: true,
  ram: true,
  color: true,
  receivedAccessories: true,
  createdAt: true,
  status: true,
} as const;

type Unit = {
  id: string;
  platform: string;
  condition: string;
  mobileName: string;
  storage: string;
  ram: string;
  color: string;
  receivedAccessories: string | null;
  createdAt: Date;
  status: string;
};

function toShopPhone(unit: Unit, photos: string[]): ShopPhone {
  const used = unit.condition === "USED";
  return {
    id: unit.id,
    name: displayName(unit.mobileName),
    brand: brandOf(unit.mobileName, unit.platform),
    condition: used ? "USED" : "NEW",
    storage: displayCapacity(unit.storage),
    ram: unit.platform === "ANDROID" ? displayCapacity(unit.ram) : "",
    color: displayColor(unit.color),
    includes: used ? includedAccessoriesList(unit.receivedAccessories) : [],
    photos,
    addedAt: unit.createdAt.toISOString(),
  };
}

type Snapshot = {
  phones: ShopPhone[];
  /** Every unit id → the phone it is listed as (new ones are listed once per model). */
  listedAs: Map<string, ShopPhone>;
  photoIds: Set<string>;
};

/** Many visitors share one read of the stock. */
const FRESH_MS = 15_000;
let cached: { at: number; data: Promise<Snapshot> } | null = null;

export function clearShopfront() {
  cached = null;
}

/**
 * For now the website shows only the makers' pictures. The shop's own photos
 * stay saved in stock, but are neither listed nor served publicly.
 */
const SHOW_OWN_PHOTOS = false;
/** For now the website lists second-hand phones only. */
const SHOW_NEW_PHONES = false;

async function loadSnapshot(): Promise<Snapshot> {
  const units = await prisma.stockItem.findMany({
    where: { status: "AVAILABLE", NOT: { kind: "ACCESSORY" } },
    select: unitSelect,
    orderBy: { createdAt: "desc" },
  });
  const photos = SHOW_OWN_PHOTOS ? await stockPhotos(units) : new Map<string, string[]>();
  const phones: ShopPhone[] = [];
  const listedAs = new Map<string, ShopPhone>();
  const byModel = new Map<string, ShopPhone>();
  for (const unit of units) {
    const key = stockPhotoKey(unit);
    const same = key ? byModel.get(key) : undefined;
    if (same) {
      listedAs.set(unit.id, same);
      continue;
    }
    const phone = toShopPhone(unit, photos.get(unit.id) ?? []);
    if (!SHOW_NEW_PHONES && phone.condition === "NEW") continue;
    phones.push(phone);
    listedAs.set(unit.id, phone);
    if (key) byModel.set(key, phone);
  }
  return { phones, listedAs, photoIds: new Set(phones.flatMap((phone) => phone.photos)) };
}

export function shopfront() {
  if (cached && Date.now() - cached.at < FRESH_MS) return cached.data;
  const entry = { at: Date.now(), data: loadSnapshot() };
  cached = entry;
  entry.data.catch(() => {
    if (cached === entry) cached = null;
  });
  return entry.data;
}

/** A phone by id, even after it is sold (then without its photos). */
export async function shopPhone(id: string): Promise<{ phone: ShopPhone; sold: boolean } | null> {
  const listed = (await shopfront()).listedAs.get(id);
  if (listed) return { phone: listed, sold: false };
  const unit = await prisma.stockItem.findFirst({
    where: { id, NOT: { kind: "ACCESSORY" } },
    select: unitSelect,
  });
  if (!unit) return null;
  if (!SHOW_NEW_PHONES && toShopPhone(unit, []).condition === "NEW") return null;
  // The same new model may still be here as another unit.
  const key = stockPhotoKey(unit);
  if (key) {
    const same = (await shopfront()).phones.find(
      (phone) =>
        phone.condition === "NEW" &&
        phone.name === displayName(unit.mobileName) &&
        phone.storage === displayCapacity(unit.storage) &&
        phone.color === displayColor(unit.color) &&
        (unit.platform !== "ANDROID" || phone.ram === displayCapacity(unit.ram)),
    );
    if (same) return { phone: same, sold: false };
  }
  return { phone: toShopPhone(unit, []), sold: true };
}

/** "iPhone 13 · 128 GB · Blue" */
export function phoneSpec(phone: ShopPhone) {
  return [phone.ram && `${phone.ram} RAM`, phone.storage, phone.color].filter(Boolean).join(" · ");
}
