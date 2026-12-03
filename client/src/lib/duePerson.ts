import type { DueItem } from "../types";

/** Mobile number → last 10 digits, so "+91 85180 66058" and "8518066058" match. */
export function phoneKey(phone: string | null | undefined) {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

/** Dues grouped by mobile number (first-seen order). No number = its own group. */
export function groupDuesByPhone(dues: DueItem[]): DueItem[][] {
  const groups = new Map<string, DueItem[]>();
  for (const due of dues) {
    const key = phoneKey(due.customerPhone) || `id:${due.id}`;
    const list = groups.get(key);
    if (list) list.push(due);
    else groups.set(key, [due]);
  }
  return [...groups.values()];
}
