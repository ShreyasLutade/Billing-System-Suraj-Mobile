import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { ArrowUpRight, Check, ChevronRight, Copy, Headphones, MapPin, MessageCircle, Phone, RotateCcw, Search, Smartphone, X } from "lucide-react";
import { BackButton, LoadingBlock } from "../components/ui";
import { getOrder, listOrders, setOrderStatus, useNewOrders, type OrderList, type OrderStatus, type ShopOrder } from "../lib/shopOrders";
import { shopPhotoUrl } from "../lib/shopPhotos";

const STATUS: Record<OrderStatus, { label: string; tone: string }> = {
  NEW: { label: "New", tone: "bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200" },
  CONFIRMED: { label: "Confirmed", tone: "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200" },
  DONE: { label: "Completed", tone: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200" },
  CANCELLED: { label: "Cancelled", tone: "bg-ink-100 text-ink-600" },
};
const TABS: Array<[OrderStatus | "", string]> = [["NEW", "New"], ["CONFIRMED", "Confirmed"], ["DONE", "Completed"], ["CANCELLED", "Cancelled"], ["", "All"]];
const EMPTY: Record<OrderStatus | "", string> = {
  NEW: "No new orders. You have handled them all.",
  CONFIRMED: "No orders waiting to be completed.",
  DONE: "No completed orders yet.",
  CANCELLED: "No cancelled orders.",
  "": "No orders yet. Share your website link to get the first one.",
};

const money = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
function day(iso: string) {
  const d = new Date(iso);
  const back = (n: number) => new Date(Date.now() - n * 86_400_000).toDateString();
  if (d.toDateString() === back(0)) return "Today";
  if (d.toDateString() === back(1)) return "Yesterday";
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}
const pretty = (phone: string) => `${phone.slice(0, 5)} ${phone.slice(5)}`;
const pieces = (o: ShopOrder) => o.lines.reduce((n, l) => n + l.qty, 0);
const amount = (o: ShopOrder) => (o.total ? `${money(o.total)}${o.lines.some((l) => l.price === null) ? " +" : ""}` : "Price on call");

const Badge = ({ status }: { status: OrderStatus }) => (
  <span className={clsx("shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold", STATUS[status].tone)}>{STATUS[status].label}</span>
);
const Wholesale = () => <span className="shrink-0 rounded-full bg-[#4a2f8f] px-2.5 py-0.5 text-[12px] font-semibold text-[#fff]">Wholesale</span>;
const card = "rounded-2xl border border-ink-100 bg-white dark:bg-surface";

/** Admin: every order placed on the website. List on the left, the open order beside it (its own screen on phones). */
export function ShopOrdersPage() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find(([s]) => s === (params.get("show") ?? "NEW"))?.[0] ?? "") as OrderStatus | "";
  const open = Number(params.get("order")) || 0;
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [list, setList] = useState<(OrderList & { key: string }) | null>(null);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const fresh = useNewOrders(true);
  const key = `${tab}|${query}`;
  const latest = useRef(key);

  useEffect(() => {
    const t = window.setTimeout(() => setQuery(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    latest.current = key;
    try {
      const next = await listOrders({ status: tab, q: query });
      if (latest.current !== key) return;
      setList({ ...next, key });
      setError("");
    } catch (e) {
      if (latest.current === key) setError(e instanceof Error ? e.message : "Couldn't load the orders");
    }
  }, [key, tab, query]);
  // Also when a new order comes in while this page is open.
  useEffect(() => void load(), [load, fresh]);

  async function loadMore() {
    if (!list || more) return;
    setMore(true);
    try {
      const next = await listOrders({ status: tab, q: query, before: list.orders[list.orders.length - 1]?.id });
      if (latest.current === key) setList({ ...next, key, orders: [...list.orders, ...next.orders] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load more orders");
    } finally {
      setMore(false);
    }
  }

  const go = (next: { show?: string; order?: number }, replace = false) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next.show !== undefined) p.set("show", next.show);
        if (next.order) p.set("order", String(next.order));
        else p.delete("order");
        return p;
      },
      { replace },
    );

  const rows = list?.key === key ? list.orders : null;
  const counts = list?.counts ?? {};
  const all = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);

  return (
    <div className="mx-auto w-full max-w-[1120px] pb-10 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start lg:gap-6">
      <section aria-label="Orders" className={clsx(open && "max-lg:hidden")}>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-[22px] font-semibold tracking-tight text-ink-900">Online shop</h1>
            <p className="text-[13px] text-ink-500">Orders from your website</p>
          </div>
          <a href="/shop" target="_blank" rel="noreferrer" className="flex min-h-[44px] items-center gap-1.5 rounded-full border border-ink-100 bg-white dark:bg-surface px-4 text-[14px] font-semibold text-ink-800">
            See website <ArrowUpRight className="h-4 w-4" />
          </a>
        </div>

        <div className={clsx(card, "mb-3 flex min-h-[48px] items-center gap-2 pl-3.5 pr-1.5 focus-within:border-tide-500")}>
          <Search className="h-[18px] w-[18px] shrink-0 text-ink-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Name, number, order no. or item"
            aria-label="Search orders"
            className="min-w-0 flex-1 bg-transparent !border-0 !bg-transparent !px-0 !shadow-none py-2.5 text-base text-ink-900 outline-none placeholder:text-ink-400"
          />
          {q ? (
            <button type="button" aria-label="Clear search" className="grid h-11 w-11 place-items-center text-ink-500" onClick={() => setQ("")}>
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <div role="group" aria-label="Show" className={clsx(card, "mb-3 grid grid-cols-5 p-1")}>
          {TABS.map(([status, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={tab === status}
              onClick={() => go({ show: status || "ALL" })}
              className={clsx(
                "min-h-[54px] rounded-xl px-0.5 leading-tight",
                tab === status ? "bg-[#1b3f7d] text-[#fff]" : "text-ink-600",
              )}
            >
              <b className={clsx("block text-[18px] font-semibold", tab !== status && "text-ink-900")}>{status ? (counts[status] ?? 0) : all}</b>
              <span className="text-[12px] font-medium">{label}</span>
            </button>
          ))}
        </div>

        {error ? (
          <p role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm text-rose-700">
            {error}
            <button type="button" className="min-h-[44px] px-2 font-semibold" onClick={() => void load()}>
              Try again
            </button>
          </p>
        ) : null}

        {!rows ? (
          error ? null : <LoadingBlock label="Loading orders…" />
        ) : !rows.length ? (
          <p className={clsx(card, "px-5 py-10 text-center text-[15px] text-ink-600")}>{query ? "No order matches this search." : EMPTY[tab]}</p>
        ) : (
          rows.map((o, i) => (
            <div key={o.id}>
              {i === 0 || day(rows[i - 1].createdAt) !== day(o.createdAt) ? (
                <h2 className="pb-1.5 pt-3 text-[13px] font-semibold text-ink-500">{day(o.createdAt)}</h2>
              ) : null}
              <button
                type="button"
                onClick={() => go({ order: o.id }, open > 0)}
                aria-current={open === o.id || undefined}
                className={clsx(card, "mb-2 flex w-full items-center gap-3 px-3.5 py-3 text-left", open === o.id && "lg:border-tide-600 lg:ring-1 lg:ring-tide-600")}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <strong className="truncate text-[16px] font-semibold text-ink-900">{o.name}</strong>
                    {o.wholesale ? <Wholesale /> : null}
                  </span>
                  <span className="mt-0.5 block truncate text-[14px] text-ink-700">
                    {o.lines[0]?.name}
                    {o.lines.length > 1 ? ` + ${o.lines.length - 1} more` : ""}
                  </span>
                  <span className="mt-0.5 block text-[13px] text-ink-500">
                    {o.number} · {time(o.createdAt)} · {pieces(o)} {pieces(o) === 1 ? "piece" : "pieces"}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1.5">
                  <b className={clsx("font-semibold text-ink-900", o.total ? "text-[16px]" : "text-[13px]")}>{amount(o)}</b>
                  <Badge status={o.status} />
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-ink-300 lg:hidden" />
              </button>
            </div>
          ))
        )}
        {rows && list?.more ? (
          <button type="button" disabled={more} onClick={() => void loadMore()} className="btn-secondary mt-2 w-full">
            {more ? "Loading…" : "Show older orders"}
          </button>
        ) : null}
      </section>

      <section aria-label="Order details" className={clsx("lg:sticky lg:top-4", !open && "max-lg:hidden")}>
        {open ? (
          <OrderDetail key={open} id={open} known={list?.orders.find((o) => o.id === open)} onBack={() => go({}, true)} onChanged={() => void load()} />
        ) : (
          <p className={clsx(card, "px-6 py-20 text-center text-[15px] text-ink-500")}>Tap an order to see its details here.</p>
        )}
      </section>
    </div>
  );
}

function OrderDetail({ id, known, onBack, onChanged }: { id: number; known?: ShopOrder; onBack: () => void; onChanged: () => void }) {
  const [loaded, setLoaded] = useState<ShopOrder | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const order = loaded ?? known;
  const load = useCallback(() => getOrder(id).then(setLoaded), [id]);
  useEffect(() => {
    load().catch((e: Error) => setError(e.message));
  }, [load]);

  async function change(status: OrderStatus) {
    if (busy || (status === "CANCELLED" && !window.confirm("Cancel this order? You can bring it back later."))) return;
    setBusy(true);
    setError("");
    try {
      await setOrderStatus(id, status);
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change the order");
    } finally {
      setBusy(false);
    }
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy", text);
    }
  }

  const back = (
    <BackButton className="mb-3 lg:hidden" onClick={onBack}>
      Orders
    </BackButton>
  );
  if (!order)
    return (
      <>
        {back}
        {error ? <p className={clsx(card, "px-5 py-10 text-center text-ink-600")}>{error}</p> : <LoadingBlock label="Opening order…" />}
      </>
    );

  const hello = `Hi ${order.name}, this is Babu Mobile NX about your order ${order.number}.`;
  const heading = "mb-1 text-[13px] font-semibold text-ink-500";
  const contact = "flex min-h-[48px] items-center justify-center gap-2 rounded-xl text-[15px] font-semibold text-white";
  return (
    <>
      {back}
      <article className={clsx(card, "overflow-hidden")}>
        <header className="flex items-start justify-between gap-3 px-4 pb-3 pt-4">
          <div>
            <h2 className="font-display text-[22px] font-semibold tracking-tight text-ink-900">{order.number}</h2>
            <p className="text-[13px] text-ink-500">
              {day(order.createdAt)}, {time(order.createdAt)}
            </p>
          </div>
          <span className="flex flex-wrap justify-end gap-1.5">
            {order.wholesale ? <Wholesale /> : null}
            <Badge status={order.status} />
          </span>
        </header>

        <div className="border-t border-ink-100 px-4 py-3.5">
          <h3 className={heading}>Customer</h3>
          <p className="text-[18px] font-semibold text-ink-900">{order.name}</p>
          <p className="text-[15px] text-ink-700">
            +91 {pretty(order.phone)}
            {order.ordersBefore ? ` · ordered ${order.ordersBefore} ${order.ordersBefore === 1 ? "time" : "times"} before` : ""}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a href={`tel:+91${order.phone}`} className={clsx(contact, "bg-[#1b3f7d]")}>
              <Phone className="h-[18px] w-[18px]" /> Call
            </a>
            <a href={`https://wa.me/91${order.phone}?text=${encodeURIComponent(hello)}`} target="_blank" rel="noreferrer" className={clsx(contact, "bg-[#0b7a4b]")}>
              <MessageCircle className="h-[18px] w-[18px]" /> WhatsApp
            </a>
          </div>
        </div>

        <div className="border-t border-ink-100 px-4 py-3.5">
          <h3 className={heading}>Address</h3>
          <p className="whitespace-pre-line text-[15px] leading-snug text-ink-900 [overflow-wrap:anywhere]">{order.address}</p>
          <div className="mt-1 flex gap-5 text-[14px] font-semibold text-tide-600">
            <a className="flex min-h-[44px] items-center gap-1.5" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.address.replace(/Landmark: .*\n/, "").replace(/\n/g, ", "))}`}>
              <MapPin className="h-4 w-4" /> Open map
            </a>
            <button type="button" className="flex min-h-[44px] items-center gap-1.5" onClick={() => void copy(`${order.name}\n+91 ${order.phone}\n${order.address}`)}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy name and address"}
            </button>
          </div>
          {order.note ? (
            <p className="mt-1 rounded-xl bg-amber-50 px-3.5 py-2.5 text-[15px] text-amber-950 [overflow-wrap:anywhere] dark:bg-amber-500/15 dark:text-amber-100">
              <strong className="font-semibold">Customer says:</strong> {order.note}
            </p>
          ) : null}
        </div>

        <div className="border-t border-ink-100 px-4 py-3.5">
          <h3 className={heading}>
            {order.lines.length} {order.lines.length === 1 ? "item" : "items"}, {pieces(order)} {pieces(order) === 1 ? "piece" : "pieces"}
          </h3>
          <ul>
            {order.lines.map((l) => (
              <li key={l.id} className="flex items-center gap-3 border-b border-ink-100 py-2.5 last:border-b-0">
                <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-ink-50 text-ink-400">
                  {l.photo ? (
                    <img src={shopPhotoUrl(l.photo, "thumb")} alt="" className="h-full w-full object-cover" />
                  ) : l.kind === "m" ? (
                    <Smartphone className="h-6 w-6" />
                  ) : (
                    <Headphones className="h-6 w-6" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold leading-snug text-ink-900">{l.name}</span>
                  {l.detail ? <span className="block text-[13px] text-ink-500">{l.detail}</span> : null}
                  <span className="block text-[14px] text-ink-700">
                    {l.qty} × {l.price ? money(l.price) : "price on call"}
                  </span>
                </span>
                <b className="shrink-0 text-[15px] font-semibold text-ink-900">{l.price ? money(l.price * l.qty) : "On call"}</b>
              </li>
            ))}
          </ul>
          <p className="flex items-center justify-between border-t border-ink-200 pt-3 text-[16px] font-semibold text-ink-900">
            Total <b className="font-display text-[22px]">{order.total ? money(order.total) : "On call"}</b>
          </p>
          {order.total && order.lines.some((l) => l.price === null) ? <p className="text-right text-[13px] text-ink-500">Plus the items priced on call</p> : null}
        </div>

        <footer className="border-t border-ink-100 bg-ink-50/60 px-4 py-3.5">
          {error ? (
            <p role="alert" className="mb-2 text-sm text-rose-700">
              {error}
            </p>
          ) : null}
          {order.status === "NEW" || order.status === "CONFIRMED" ? (
            <div className="flex gap-2">
              <button type="button" disabled={busy} className="btn-secondary min-h-[48px]" onClick={() => void change("CANCELLED")}>
                Cancel
              </button>
              <button type="button" disabled={busy} className="btn-primary min-h-[48px] flex-1" onClick={() => void change(order.status === "NEW" ? "CONFIRMED" : "DONE")}>
                <Check className="h-4 w-4" /> {order.status === "NEW" ? "Mark confirmed" : "Mark completed"}
              </button>
            </div>
          ) : (
            <button type="button" disabled={busy} className="btn-secondary min-h-[48px] w-full" onClick={() => void change("NEW")}>
              <RotateCcw className="h-4 w-4" /> Move back to new
            </button>
          )}
          <p className="mt-2 text-[13px] leading-snug text-ink-500">
            {order.updatedByName ? `${STATUS[order.status].label} by ${order.updatedByName}, ${day(order.updatedAt)} ${time(order.updatedAt)}. ` : ""}
            This doesn’t change stock. Make the bill as usual when you sell.
          </p>
        </footer>
      </article>
    </>
  );
}
