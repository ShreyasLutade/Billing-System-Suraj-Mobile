import { useMemo, useSyncExternalStore } from "react";
import { API, CODE, WHOLESALE, loadCatalog, type Catalog, type Item, type Phone } from "./data";

/**
 * Cart and saved items live on the customer's own phone; nothing is sent
 * until they place the order. The wholesale site keeps its own cart.
 */
export type Kind = "m" | "a";
/** `v` is the model and colour of a new phone: another unit of it is the same product. */
export type Entry = { kind: Kind; id: string; v?: string; qty: number };
export type Product = { kind: "m"; phone: Phone } | { kind: "a"; item: Item };
export type Line = Entry & { product: Product; name: string; price: number | null; single: boolean };

const KEY = `babu-shop${WHOLESALE ? "-ws" : ""}`;
export const MAX_QTY = 9999;

type Bag = { cart: Entry[]; saved: Entry[] };
function clean(list: unknown): Entry[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((e) => e && (e.kind === "m" || e.kind === "a") && typeof e.id === "string")
    .slice(0, 60)
    .map((e) => ({ kind: e.kind, id: e.id, qty: limit(Number(e.qty)), ...(typeof e.v === "string" ? { v: e.v } : {}) }));
}
const limit = (n: number) => Math.min(MAX_QTY, Math.max(1, Math.floor(n) || 1));

function read(): Bag {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { cart: clean(raw?.cart), saved: clean(raw?.saved) };
  } catch {
    return { cart: [], saved: [] };
  }
}

let bag = read();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
function write(next: Partial<Bag>) {
  bag = { ...bag, ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(bag));
  } catch {
    // Private browsing: it still works until the page is closed.
  }
  tell();
}
window.addEventListener("storage", (e) => {
  if (e.key !== KEY) return;
  bag = read();
  tell();
});

export function useBag() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => bag,
  );
}

const variant = (p: Phone) => (p.condition === "new" ? [p.name, p.ram, p.storage, p.color].join("|").toLowerCase() : undefined);
export const entryOf = (p: Product, qty = 1): Entry =>
  p.kind === "m" ? { kind: "m", id: p.phone.id, v: variant(p.phone), qty } : { kind: "a", id: p.item.id, qty };
export const same = (a: Entry, b: Entry) => a.kind === b.kind && (a.id === b.id || Boolean(a.v && a.v === b.v));

/** Set how many are in the cart; 0 takes it out. */
export function setQty(entry: Entry, qty: number) {
  const has = bag.cart.some((e) => same(e, entry));
  if (qty <= 0) write({ cart: bag.cart.filter((e) => !same(e, entry)) });
  else if (has) write({ cart: bag.cart.map((e) => (same(e, entry) ? { ...e, qty: limit(qty) } : e)) });
  else write({ cart: [...bag.cart, { ...entry, qty: limit(qty) }] });
}
export const toggleSaved = (entry: Entry) =>
  write({ saved: bag.saved.some((e) => same(e, entry)) ? bag.saved.filter((e) => !same(e, entry)) : [{ ...entry, qty: 1 }, ...bag.saved] });
export const dropMissing = (list: "cart" | "saved", gone: Entry[]) => write({ [list]: bag[list].filter((e) => !gone.some((g) => same(g, e))) });
export const emptyCart = () => write({ cart: [] });

/** Match entries to what is in the shop now; `gone` have been sold. */
export function resolve(data: Catalog, entries: Entry[]) {
  const lines: Line[] = [];
  const gone: Entry[] = [];
  for (const e of entries) {
    if (e.kind === "a") {
      const item = data.items.find((i) => i.id === e.id);
      if (item) lines.push({ ...e, product: { kind: "a", item }, name: item.name, price: item.price, single: false });
      else gone.push(e);
    } else {
      const phone = data.phones.find((p) => p.id === e.id) ?? (e.v ? data.phones.find((p) => variant(p) === e.v) : undefined);
      if (phone) lines.push({ ...e, id: phone.id, qty: phone.lastOne ? 1 : e.qty, product: { kind: "m", phone }, name: phone.name, price: null, single: phone.lastOne });
      else gone.push(e);
    }
  }
  return { lines, gone };
}
export function useLines(data: Catalog | null, entries: Entry[]) {
  return useMemo(() => (data ? resolve(data, entries) : { lines: [], gone: [] }), [data, entries]);
}
export const totalOf = (lines: Line[]) => lines.reduce((sum, l) => sum + (l.price ?? 0) * l.qty, 0);

/* ---- Placing the order ---- */

export type Contact = { name: string; phone: string; flat: string; pin: string; city: string; district: string; state: string; area: string; landmark: string };
const BLANK: Contact = { name: "", phone: "", flat: "", pin: "", city: "", district: "", state: "", area: "", landmark: "" };

/** The way it is written on a parcel. */
export const addressOf = (c: Contact) =>
  [c.flat, c.area, c.landmark && `Landmark: ${c.landmark.trim()}`, `${[...new Set([c.city, c.district, c.state].map((v) => v.trim()).filter(Boolean))].join(", ")} ${c.pin}`]
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");

export type PinInfo = { city: string; district: string; state: string; areas: string[] };
/** Null when there is no such PIN code; throws when it could not be checked. */
export async function lookUpPin(pin: string, signal: AbortSignal): Promise<PinInfo | null> {
  const response = await fetch(`${API}/shop/pincode/${pin}`, { signal });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(String(response.status));
  return ((await response.json()) as { data: PinInfo }).data;
}
export type Placed = { number: string; name: string; phone: string; address: string; total: number; ask: boolean; at: string; lines: { kind: Kind; id: string; name: string; qty: number; price: number | null }[] };

const CONTACT = "babu-shop-contact";
export function readContact(): Contact {
  try {
    const c = JSON.parse(localStorage.getItem(CONTACT) ?? "{}");
    return Object.fromEntries(Object.keys(BLANK).map((k) => [k, String(c?.[k] ?? "")])) as Contact;
  } catch {
    return BLANK;
  }
}
function saveContact(contact: Contact) {
  try {
    localStorage.setItem(CONTACT, JSON.stringify(contact));
  } catch {
    // Only a convenience for next time.
  }
}

export const cleanPhone = (raw: string) => raw.replace(/\D/g, "").replace(/^(0|91)(?=\d{10}$)/, "");

export class OrderError extends Error {
  field: string;
  constructor(message: string, field = "") {
    super(message);
    this.field = field;
  }
}

// The same order sent again (a double tap, or a lost reply) keeps its token,
// so the shop gets it once. Any change makes it a new order.
let sending = { body: "", token: "" };
function tokenFor(body: string) {
  if (sending.body !== body)
    sending = { body, token: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("") };
  return sending.token;
}

export async function placeOrder(contact: Contact, lines: Line[]): Promise<Placed> {
  const address = addressOf(contact);
  const order = {
    name: contact.name,
    phone: contact.phone,
    address,
    ...(WHOLESALE ? { wholesaleCode: CODE } : {}),
    total: totalOf(lines),
    lines: lines.map(({ kind, id, qty }) => ({ kind, id, qty })),
  };
  const token = tokenFor(JSON.stringify(order));
  let response: Response;
  try {
    response = await fetch(`${API}/shop/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...order, token }),
    });
  } catch {
    throw new OrderError("Your order wasn't sent. Check your internet and try again.");
  }
  const reply = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 409) await loadCatalog();
    throw new OrderError(response.status < 500 && reply?.error ? reply.error : "Your order wasn't sent. Please try again, or call the shop.", reply?.field);
  }
  saveContact(contact);
  sending = { body: "", token: "" };
  return {
    number: reply.data.number,
    name: contact.name.trim(),
    phone: cleanPhone(contact.phone),
    address,
    at: new Date().toISOString(),
    total: order.total,
    ask: lines.some((l) => l.price === null),
    lines: lines.map(({ kind, id, name, qty, price }) => ({ kind, id, name, qty, price })),
  };
}
