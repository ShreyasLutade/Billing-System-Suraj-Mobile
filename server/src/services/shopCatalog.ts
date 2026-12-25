import { prisma } from "../lib/prisma";
import { phoneBrand } from "../lib/phoneBrand";
import { shop } from "./pdf";

/**
 * Everything the public website (/shop) shows. This is open to anyone, so
 * every field is picked by hand: never add IMEI / serial, purchase price,
 * supplier, staff names or exact stock counts here. Wholesale prices go only
 * into the wholesale copy, which needs the secret link (services/shopLink).
 */
const norm = (value: string) => value.trim().toLowerCase().replace(/\s+/g, "");

type Unit = {
  id: string;
  mobileName: string;
  condition: string;
  platform: string;
  storage: string;
  ram: string;
  color: string;
};

/** New phones of the same model, storage, RAM and colour are one listing. */
const variantKey = (u: Unit) =>
  [u.mobileName, u.storage, u.platform === "ANDROID" ? u.ram : "", u.color].map(norm).join("|");

const unitSelect = {
  id: true,
  mobileName: true,
  condition: true,
  platform: true,
  storage: true,
  ram: true,
  color: true,
  createdAt: true,
} as const;

function phoneFields(u: Unit) {
  return {
    name: u.mobileName.trim(),
    brand: phoneBrand(u.mobileName, u.platform),
    condition: u.condition === "USED" ? ("old" as const) : ("new" as const),
    storage: u.storage.trim(),
    ram: u.platform === "ANDROID" ? u.ram.trim() : "",
    color: u.color.trim(),
  };
}

async function build() {
  const [units, gadgets, categories, products, photos] = await Promise.all([
    prisma.stockItem.findMany({
      where: { status: "AVAILABLE", NOT: { kind: "ACCESSORY" } },
      select: unitSelect,
      orderBy: { createdAt: "desc" },
    }),
    prisma.stockItem.findMany({
      where: { status: "AVAILABLE", kind: "ACCESSORY" },
      select: { id: true, mobileName: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.accCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.accProduct.findMany({
      where: { active: true, stockQty: { gt: 0 } },
      select: {
        id: true,
        categoryId: true,
        name: true,
        type: true,
        brand: true,
        model: true,
        color: true,
        sellingPrice: true,
        wholesalePrice: true,
        createdAt: true,
        models: { where: { qty: { gt: 0 } }, select: { model: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.shopPhoto.findMany({ orderBy: [{ refId: "asc" }, { slot: "asc" }], select: { id: true, kind: true, refId: true } }),
  ]);

  const photosOf = new Map<string, string[]>();
  for (const p of photos) {
    const key = `${p.kind}:${p.refId}`;
    photosOf.set(key, [...(photosOf.get(key) ?? []), p.id]);
  }

  // A new phone's photos stay useful after that unit is sold: the next one of
  // the same model and colour looks the same. An old phone only shows its own.
  const variantPhotos = new Map<string, string[]>();
  const mobilePhotoIds = [...new Set(photos.filter((p) => p.kind === "MOBILE").map((p) => p.refId))];
  for (let i = 0; i < mobilePhotoIds.length; i += 500) {
    const owners = await prisma.stockItem.findMany({
      where: { id: { in: mobilePhotoIds.slice(i, i + 500) }, condition: "NEW" },
      select: unitSelect,
      orderBy: { createdAt: "asc" },
    });
    for (const owner of owners) variantPhotos.set(variantKey(owner), photosOf.get(`MOBILE:${owner.id}`) ?? []);
  }

  const phones: Array<
    ReturnType<typeof phoneFields> & { id: string; lastOne: boolean; photos: string[]; addedAt: string }
  > = [];
  const newByKey = new Map<string, number>();
  for (const u of units) {
    const fields = phoneFields(u);
    if (fields.condition === "new") {
      const key = variantKey(u);
      const at = newByKey.get(key);
      if (at !== undefined) {
        phones[at].lastOne = false;
        continue;
      }
      newByKey.set(key, phones.length);
      phones.push({ id: u.id, ...fields, lastOne: true, photos: variantPhotos.get(key) ?? [], addedAt: u.createdAt.toISOString() });
    } else {
      phones.push({
        id: u.id,
        ...fields,
        lastOne: true,
        photos: photosOf.get(`MOBILE:${u.id}`) ?? [],
        addedAt: u.createdAt.toISOString(),
      });
    }
  }

  const items = products.map((p) => ({
    id: p.id,
    categoryId: p.categoryId,
    name: p.name.trim(),
    type: p.type.trim(),
    brand: p.brand.trim(),
    color: p.color.trim(),
    /** Phones or phone brands it fits (covers, glass). */
    fits: [...new Set([p.model, ...p.models.map((m) => m.model)].map((m) => m.trim()).filter(Boolean))],
    price: p.sellingPrice > 0 ? p.sellingPrice : null,
    photos: photosOf.get(`ACC:${p.id}`) ?? [],
    addedAt: p.createdAt.toISOString(),
  }));

  // Boxed gadgets kept with the mobile shop's stock (by serial): one line per name.
  const GADGETS = "gadgets";
  const seen = new Set<string>();
  for (const g of gadgets) {
    const key = norm(g.mobileName);
    if (seen.has(key)) continue;
    seen.add(key);
    const twin = gadgets.find((x) => norm(x.mobileName) === key && photosOf.has(`MOBILE:${x.id}`));
    items.push({
      id: g.id,
      categoryId: GADGETS,
      name: g.mobileName.trim(),
      type: "",
      brand: "",
      color: "",
      fits: [],
      price: null,
      photos: twin ? photosOf.get(`MOBILE:${twin.id}`)! : [],
      addedAt: g.createdAt.toISOString(),
    });
  }

  const count = (id: string) => items.filter((i) => i.categoryId === id).length;
  const retail = {
    wholesale: false,
    shop: {
      name: [shop.name, shop.nameSuffix].filter(Boolean).join(" "),
      phone: shop.phone.replace(/\D/g, "").slice(-10),
      address: shop.address,
      instagram: shop.instagram.replace(/^@/, ""),
      gstin: shop.gstin,
    },
    phones,
    categories: [
      ...categories.map((c) => ({ id: c.id, name: c.name, icon: c.icon })),
      ...(gadgets.length ? [{ id: GADGETS, name: "Gadgets", icon: "package" }] : []),
    ].filter((c) => count(c.id) > 0),
    items,
  };
  // Same shop with the wholesale rate in place of the retail one. No rate
  // saved means "ask", never the retail price.
  const rate = new Map(products.map((p) => [p.id, p.wholesalePrice > 0 ? p.wholesalePrice : null]));
  const wholesale: typeof retail = {
    ...retail,
    wholesale: true,
    items: items.map((i) => ({ ...i, price: rate.get(i.id) ?? null })),
  };
  return { retail, wholesale };
}

type Built = Awaited<ReturnType<typeof build>>;
export type ShopCatalog = Built["retail"];

/** Kept for a few seconds so a busy moment doesn't re-read the shop each time. */
const TTL_MS = 20_000;
let cached: { at: number; data: Promise<Built> } | null = null;

function current(): Promise<Built> {
  if (!cached || Date.now() - cached.at > TTL_MS) {
    const entry = { at: Date.now(), data: build() };
    entry.data.catch(() => {
      if (cached === entry) cached = null;
    });
    cached = entry;
  }
  return cached.data;
}

export const shopCatalog = async () => (await current()).retail;
/** Only after isWholesaleCode() said yes. */
export const wholesaleCatalog = async () => (await current()).wholesale;

export function clearShopCatalog() {
  cached = null;
}

/**
 * A link sent on WhatsApp outlives the phone. When that unit is gone, find
 * the same phone still in stock, or say what it was so we can show similar.
 */
export async function findShopPhone(id: string) {
  const data = await shopCatalog();
  const live = data.phones.find((p) => p.id === id);
  if (live) return { phone: live, soldOut: false };
  const unit = await prisma.stockItem.findUnique({ where: { id }, select: { ...unitSelect, kind: true } });
  if (!unit || unit.kind === "ACCESSORY") return null;
  const fields = phoneFields(unit);
  const same =
    fields.condition === "new"
      ? data.phones.find(
          (p) =>
            p.condition === "new" &&
            [p.name, p.storage, p.ram, p.color].map(norm).join() ===
              [fields.name, fields.storage, fields.ram, fields.color].map(norm).join(),
        )
      : undefined;
  if (same) return { phone: same, soldOut: false };
  return { phone: { id: unit.id, ...fields, lastOne: true, photos: [] as string[], addedAt: unit.createdAt.toISOString() }, soldOut: true };
}
