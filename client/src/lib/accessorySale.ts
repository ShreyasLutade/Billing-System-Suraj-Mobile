import type { AddOnGroup, CreateBillPayload } from "../types";

/** How the customer paid for an over-the-counter accessory sale. */
export type AccessoryPayMethod = "cash" | "online" | "due";

/** Bills need a number; this stands in when a cash / UPI buyer gives none. */
export const WALK_IN_PHONE = "0000000000";
export const WALK_IN_NAME = "Walk-in";

export type AccessorySaleDraft = {
  group: AddOnGroup | null;
  quantity: number;
  /** Selling price of one piece, as typed. */
  price: string;
  method: AccessoryPayMethod;
  /** Due only. */
  note: string;
  phone: string;
  name: string;
  dueDate: string;
};

export type AccessorySaleField = "item" | "price" | "note" | "phone" | "dueDate";

export type AccessorySaleCheck =
  | { ok: true; total: number; payload: CreateBillPayload }
  | { ok: false; field: AccessorySaleField; message: string };

export const priceOf = (text: string) => {
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? value : 0;
};

/** Rupees with no floating-point drift (price × qty). */
export const lineTotal = (price: number, quantity: number) => Math.round(price * quantity * 100) / 100;

/**
 * Checks the draft and, when it is good, builds the bill the server expects:
 * one line per piece (each piece is its own stock unit, taken oldest first),
 * paid in cash / online, or left as a due.
 */
export function checkAccessorySale(draft: AccessorySaleDraft): AccessorySaleCheck {
  const { group, quantity, method } = draft;
  const price = priceOf(draft.price);

  if (!group) return { ok: false, field: "item", message: "Choose the accessory" };
  if (quantity < 1 || quantity > group.ids.length) {
    return { ok: false, field: "item", message: `Only ${group.ids.length} in stock` };
  }
  if (!price) return { ok: false, field: "price", message: "Enter the selling price" };

  const total = lineTotal(price, quantity);
  const phone = draft.phone.replace(/\D/g, "");
  const note = draft.note.trim();

  if (method === "due") {
    if (!note) return { ok: false, field: "note", message: "Write a note for the due" };
    if (phone.length !== 10) return { ok: false, field: "phone", message: "Enter the 10-digit phone number" };
    if (!draft.dueDate) return { ok: false, field: "dueDate", message: "Pick the due date" };
  }

  const payload: CreateBillPayload = {
    customerName: draft.name.trim() || WALK_IN_NAME,
    customerPhone: method === "due" ? phone : WALK_IN_PHONE,
    notes: method === "due" ? note : null,
    withGst: false,
    items: group.ids.slice(0, quantity).map((stockItemId) => ({
      productName: group.name,
      stockItemId,
      platform: "ACCESSORY" as const,
      condition: "NEW" as const,
      quantity: 1,
      rate: price,
      gstPercent: 0,
    })),
    useCash: method === "cash",
    useOnline: method === "online",
    useCard: false,
    useFinance: false,
    cashAmount: method === "cash" ? total : 0,
    onlineAmount: method === "online" ? total : 0,
    cardAmount: 0,
    financeAmount: 0,
    dueDate: method === "due" ? draft.dueDate : null,
  };
  return { ok: true, total, payload };
}
