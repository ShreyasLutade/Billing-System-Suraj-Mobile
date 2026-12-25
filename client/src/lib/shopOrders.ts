import { useEffect, useState } from "react";
import { ApiError, getAuthToken } from "./api";

/** Orders customers place on the website (/shop). Admin only. */
export type OrderStatus = "NEW" | "CONFIRMED" | "DONE" | "CANCELLED";
export type OrderLine = { kind: "m" | "a"; id: string; name: string; detail: string; qty: number; price: number | null; photo: string | null };
export type ShopOrder = {
  id: number;
  number: string;
  name: string;
  phone: string;
  address: string;
  note: string;
  wholesale: boolean;
  lines: OrderLine[];
  total: number;
  status: OrderStatus;
  updatedByName: string | null;
  createdAt: string;
  updatedAt: string;
  /** Only when one order is opened. */
  ordersBefore?: number;
};
export type OrderList = { orders: ShopOrder[]; counts: Partial<Record<OrderStatus, number>>; more: boolean };

const BASE = `${(import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "")}/shop-orders`;

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAuthToken() ?? ""}` },
    });
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection.", 0);
  }
  const body = (await response.json().catch(() => ({}))) as { data?: T; error?: string };
  if (!response.ok) throw new ApiError(body.error || "Couldn't load the orders", response.status);
  return body.data as T;
}

export const listOrders = (what: { status?: OrderStatus | ""; q?: string; before?: number }) =>
  call<OrderList>(`?${new URLSearchParams(Object.entries(what).flatMap(([k, v]) => (v ? [[k, String(v)]] : [])))}`);
export const getOrder = (id: number) => call<ShopOrder>(`/${id}`);

const CHANGED = "shop-orders-changed";
export async function setOrderStatus(id: number, status: OrderStatus) {
  await call(`/${id}`, { method: "PATCH", body: JSON.stringify({ status }) });
  window.dispatchEvent(new Event(CHANGED));
}

/** How many orders nobody has called yet; checked every minute while the app is open. */
export function useNewOrders(enabled: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let on = true;
    const check = () => {
      if (!document.hidden)
        call<{ count: number }>("/new-count").then(
          (r) => on && setCount(r.count),
          () => undefined,
        );
    };
    check();
    const timer = window.setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener(CHANGED, check);
    return () => {
      on = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener(CHANGED, check);
    };
  }, [enabled]);
  return enabled ? count : 0;
}
