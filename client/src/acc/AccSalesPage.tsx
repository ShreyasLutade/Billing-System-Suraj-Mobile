import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import clsx from "clsx";
import { Ban, Banknote, ChevronDown, Filter, Loader2, Minus, PencilLine, Plus, Search, Smartphone } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { SearchClearButton } from "../components/ui";
import { CancelBillSheet } from "./CancelBillSheet";
import { accApi, type AccSale, type AccSaleKind, type AccSaleSearchScope, type PeriodQuery } from "./accApi";
import { Empty, PdfButton, PeriodChips, Segmented, Sheet, dateTime, errorText, inr, plural, toast } from "./shared";

/**
 * Wholesale bills and counter sales by day. Wholesale bills open their own
 * page; counter sales are combined per day by product (Silicone cover × 10).
 */
export function AccSalesPage() {
  const navigate = useNavigate();
  const [period, setPeriod] = useState<PeriodQuery>({ period: "all" });
  const [kind, setKind] = useState<AccSaleKind | "">("");
  const [q, setQ] = useState("");
  const [searchScope, setSearchScope] = useState<AccSaleSearchScope>("all");
  const [showVoid, setShowVoid] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [data, setData] = useState<{ sales: AccSale[] } | null>(null);
  const [open, setOpen] = useState<AccSale | null>(null);
  const [loading, setLoading] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);

  const load = () => {
    setLoading(true);
    return accApi
      .listSales({ ...period, kind, q: q.trim(), scope: searchScope, void: showVoid })
      .then(({ data }) => setData({ sales: data.sales }))
      .catch((err) => toast(errorText(err), { tone: "error" }))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    const t = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, kind, q, searchScope, showVoid]);

  useEffect(() => {
    if (!filterOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!filterRef.current?.contains(event.target as Node)) setFilterOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFilterOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [filterOpen]);

  const days = useMemo(() => {
    const map = new Map<string, AccSale[]>();
    for (const s of data?.sales || []) {
      const key = new Date(s.saleDate).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
      map.set(key, [...(map.get(key) || []), s]);
    }
    return [...map.entries()];
  }, [data]);

  const filtersActive = period.period !== "all" || searchScope !== "all" || showVoid;
  const periodLabel =
    period.period === "custom"
      ? [period.from, period.to].filter(Boolean).join(" to ") || "Custom"
      : ({ today: "Today", yesterday: "Yesterday", week: "This week", month: "This month", last30: "30 days", all: "All time" } as const)[period.period];
  const searchPlaceholder =
    searchScope === "customer"
      ? "Search shop, customer or phone…"
      : searchScope === "product"
        ? "Search product name…"
        : searchScope === "bill"
          ? "Search bill number…"
          : "Bill no., customer, phone or product…";
  const resultNoun = kind === "RETAIL" ? "sale" : kind === "WHOLESALE" ? "bill" : "entry";

  function resetFilters() {
    setPeriod({ period: "all" });
    setSearchScope("all");
    setShowVoid(false);
  }

  return (
    <div className="acc-page">
      <div className="acc-title-row">
        <h1>Bills</h1>
        <PdfButton
          onDownload={() => accApi.pdf.sales({ ...period, kind, items: true, q: q.trim(), scope: searchScope, void: showVoid })}
          onShare={() => accApi.sharePdf.sales({ ...period, kind, items: true, q: q.trim(), scope: searchScope, void: showVoid })}
        />
      </div>
      <div className="acc-stock-controls acc-bills-controls">
        <div className="acc-stock-search-row">
          <label className="acc-search">
            <Search aria-hidden />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={searchPlaceholder} />
            <SearchClearButton visible={Boolean(q)} onClear={() => setQ("")} />
          </label>
          <div className="acc-stock-filter-wrap" ref={filterRef}>
            <button
              type="button"
              className={clsx("acc-stock-filter-button", filtersActive && "is-active")}
              onClick={() => setFilterOpen((current) => !current)}
              aria-expanded={filterOpen}
              aria-label="Filter bills"
            >
              <Filter />
              <span>Filter</span>
              {filtersActive ? <i /> : null}
            </button>
            {filterOpen ? (
              <div className="acc-stock-filter-menu acc-bills-filter-menu" role="dialog" aria-label="Bill filters">
                <div className="acc-stock-filter-menu-head">
                  <span>Filter bills</span>
                  {filtersActive ? <button type="button" onClick={resetFilters}>Reset</button> : null}
                </div>
                <div className="acc-bills-filter-section">
                  <b>Match search on</b>
                  <div className="acc-bills-filter-chips">
                    {([
                      ["all", "Everything"],
                      ["customer", "Customer"],
                      ["product", "Product"],
                      ["bill", "Bill no."],
                    ] as Array<[AccSaleSearchScope, string]>)
                      .filter(([value]) => value !== "bill" || kind !== "RETAIL")
                      .map(([value, label]) => (
                      <button key={value} type="button" className={clsx(searchScope === value && "is-on")} onClick={() => setSearchScope(value)}>
                        {label}
                      </button>
                      ))}
                  </div>
                </div>
                <div className="acc-bills-filter-section">
                  <b>Period</b>
                  <PeriodChips value={period} onChange={setPeriod} />
                </div>
                <label className="acc-bills-cancelled-filter">
                  <input type="checkbox" checked={showVoid} onChange={(event) => setShowVoid(event.target.checked)} />
                  <span>Include cancelled bills</span>
                </label>
              </div>
            ) : null}
          </div>
        </div>
        <Segmented
          className="acc-bills-kind-tabs"
          value={kind}
          onChange={(nextKind) => {
            setKind(nextKind);
            if (nextKind === "RETAIL" && searchScope === "bill") setSearchScope("all");
          }}
          options={[
            { value: "", label: "All" },
            { value: "RETAIL", label: "Counter sales" },
            { value: "WHOLESALE", label: "Wholesale" },
          ]}
        />
      </div>
      <div className="acc-bills-result-bar">
        <span><b>{plural(data?.sales.length ?? 0, resultNoun)}</b> · {periodLabel}</span>
        {loading ? <Loader2 className="acc-spin" /> : null}
      </div>

      {!data ? (
        <div className="acc-loading">
          <Loader2 className="acc-spin" />
        </div>
      ) : data.sales.length ? (
        <div className={clsx("acc-days", loading && "is-stale")}>
          {days.map(([day, list]) => {
            const wholesale = list.filter((x) => x.kind === "WHOLESALE");
            const retail = list.filter((x) => x.kind === "RETAIL");
            return (
              <section key={day}>
                <h3 className="acc-day-head">
                  <span>{day}</span>
                  <b>{plural(list.length, kind === "RETAIL" ? "sale" : kind === "WHOLESALE" ? "bill" : "entry")}</b>
                </h3>
                {wholesale.length ? (
                  <ul className="acc-list">
                    {wholesale.map((sale) => (
                      <li key={sale.id} className={clsx("acc-row", sale.voidedAt && "is-void")}>
                        <button type="button" className="acc-row-main" onClick={() => navigate(`/acc/sales/${sale.id}`)}>
                          <span className="acc-kind is-w">W</span>
                          <span className="acc-row-text">
                            {/* Shop name first; the person's name only when there's no shop. */}
                            <strong>{sale.customerShop || sale.customerName}</strong>
                            <small>
                              {sale.number} · {new Date(sale.saleDate).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })} ·{" "}
                              {sale.items.reduce((a, i) => a + i.qty, 0)} pcs
                              {sale.transportCharge ? ` · transport ${inr(sale.transportCharge)}` : ""}
                              {sale.soldFrom ? ` · from ${sale.soldFrom === "GODOWN" ? "Godown" : "Shop"}` : ""}
                              {sale.voidedAt ? " · CANCELLED" : ""}
                            </small>
                          </span>
                          <span className="acc-row-amt">
                            <b>{inr(sale.total)}</b>
                            <small className={clsx(sale.dueAmount > 0 && "is-red")}>
                              {sale.dueAmount > 0 ? `Due ${inr(sale.dueAmount)}` : "Paid"}
                            </small>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {retail.length ? <CounterDay sales={retail} onOpen={setOpen} onChanged={() => void load()} /> : null}
              </section>
            );
          })}
        </div>
      ) : (
        <Empty title={kind === "RETAIL" ? "No counter sales in this period" : kind === "WHOLESALE" ? "No bills in this period" : "No activity in this period"} />
      )}

      <SaleSheet
        key={open?.id || "none"}
        sale={open}
        onClose={() => setOpen(null)}
        onDeleted={() => {
          setOpen(null);
          void load();
        }}
      />
    </div>
  );
}

/** One day's counter (retail) sales, combined by product. */
function CounterDay({ sales, onOpen, onChanged }: { sales: AccSale[]; onOpen: (sale: AccSale) => void; onChanged: () => void }) {
  const [showSales, setShowSales] = useState(false);
  const [editing, setEditing] = useState(false);
  const { isAdmin } = useAuth();
  const live = sales.filter((x) => !x.voidedAt);
  const byProduct = new Map<string, { name: string; qty: number; amount: number }>();
  for (const sale of live) {
    for (const item of sale.items) {
      const key = item.productId || item.name;
      const row = byProduct.get(key) || { name: item.name, qty: 0, amount: 0 };
      row.qty += item.qty;
      row.amount += item.amount;
      byProduct.set(key, row);
    }
  }
  const rows = [...byProduct.values()].sort((a, b) => b.qty - a.qty || b.amount - a.amount);
  const total = live.reduce((a, x) => a + x.total, 0);
  const cash = live.reduce((a, x) => a + x.cashAmount, 0);
  const online = live.reduce((a, x) => a + x.onlineAmount, 0);

  return (
    <div className="acc-counter-day">
      <div className="acc-counter-day-head">
        <span className="acc-kind">R</span>
        <span>
          <strong>Counter sales</strong>
          <small>
            {plural(live.length, "sale")} · {rows.reduce((a, r) => a + r.qty, 0)} pcs
          </small>
        </span>
        <b>{inr(total)}</b>
        {isAdmin && live.length ? (
          <button type="button" className="acc-cd-edit" onClick={() => setEditing(true)} aria-label="Edit counter sales">
            <PencilLine />
          </button>
        ) : null}
      </div>
      {editing ? (
        <CounterDayEditSheet
          sales={live}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onChanged();
          }}
        />
      ) : null}
      <div className="acc-cd-pay">
        <span className="is-cash">
          <Banknote /> Cash <b>{inr(cash)}</b>
        </span>
        <span className="is-upi">
          <Smartphone /> UPI <b>{inr(online)}</b>
        </span>
      </div>
      <ul className="acc-cd-items">
        {rows.map((r) => (
          <li key={r.name}>
            <span>{r.name}</span>
            <em>{r.qty === 1 ? "1 pc" : `${r.qty} pcs`}</em>
            <b>{inr(r.amount)}</b>
          </li>
        ))}
      </ul>
      <button type="button" className={clsx("acc-counter-day-toggle", showSales && "is-open")} onClick={() => setShowSales(!showSales)}>
        {showSales ? "Hide" : "Show"} the {plural(sales.length, "sale")} <ChevronDown aria-hidden />
      </button>
      {showSales ? (
        <ul className="acc-mini-bills">
          {sales.map((sale) => (
            <li key={sale.id} className={clsx(sale.voidedAt && "is-void")}>
              <button type="button" onClick={() => onOpen(sale)}>
                <span>
                  {new Date(sale.saleDate).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}
                  <small>
                    {sale.items.map((i) => `${i.qty}× ${i.name}`).join(", ")}
                    {sale.voidedAt ? " · CANCELLED" : ""}
                  </small>
                </span>
                <b>{inr(sale.total)}</b>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function SaleSheet({
  sale,
  onClose,
  onDeleted,
}: {
  sale: AccSale | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [cancelling, setCancelling] = useState(false);
  if (!sale) return null;
  if (cancelling) {
    return <CancelBillSheet sale={sale} onClose={() => setCancelling(false)} onDeleted={onDeleted} />;
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={`${sale.kind === "WHOLESALE" ? sale.number : "Counter sale"}${sale.voidedAt ? " · Cancelled" : ""}`}
      subtitle={`${sale.kind === "WHOLESALE" ? "Wholesale bill" : "Sale"} · ${dateTime(sale.saleDate)}${sale.createdByName ? ` · ${sale.createdByName}` : ""}`}
      footer={
        <div className="acc-btn-row">
          {sale.kind === "WHOLESALE" ? (
            <PdfButton label="Bill" onDownload={() => accApi.pdf.bill(sale.id)} onShare={() => accApi.sharePdf.bill(sale.id)} />
          ) : null}
          <button type="button" className="acc-btn is-danger" onClick={() => setCancelling(true)}>
            <Ban /> {sale.voidedAt ? "Delete" : "Cancel"} {sale.kind === "WHOLESALE" ? "bill" : "sale"}
          </button>
        </div>
      }
    >
      {sale.customerName ? (
        <p className="acc-sale-cust">
          {sale.customerId ? <Link to={`/acc/dues/${sale.customerId}`}>{sale.customerShop || sale.customerName}</Link> : sale.customerName}
          {sale.customerShop && sale.customerName ? ` · ${sale.customerName}` : ""}
          {sale.customerPhone ? ` · ${sale.customerPhone}` : ""}
          {sale.groupName ? ` · ${sale.groupName}` : ""}
        </p>
      ) : null}
      {sale.voidReason ? <p className="acc-hint is-red">Reason: {sale.voidReason}</p> : null}
      <ul className="acc-moves">
        {sale.items.map((item) => (
          <li key={item.id}>
            <span>
              <strong>{item.name}</strong>
              <small>
                {item.qty} × {inr(item.rate, true)}
              </small>
            </span>
            <b>{inr(item.amount, true)}</b>
          </li>
        ))}
      </ul>
      <div className="acc-kv">
        {sale.discount ? (
          <>
            <span>Discount</span>
            <b>−{inr(sale.discount, true)}</b>
          </>
        ) : null}
        {sale.transportCharge ? (
          <>
            <span>Transport charges</span>
            <b>{inr(sale.transportCharge, true)}</b>
          </>
        ) : null}
        <span>{sale.transportCharge ? "Amount payable" : "Total"}</span>
        <b>{inr(sale.total, true)}</b>
        {sale.cashAmount ? (
          <>
            <span>Cash</span>
            <b>{inr(sale.cashAmount, true)}</b>
          </>
        ) : null}
        {sale.onlineAmount ? (
          <>
            <span>UPI / online</span>
            <b>{inr(sale.onlineAmount, true)}</b>
          </>
        ) : null}
        {sale.kind === "WHOLESALE" ? (
          <>
            <span>Due on bill</span>
            <b className={clsx(sale.dueAmount > 0 && "is-red")}>{inr(sale.dueAmount, true)}</b>
          </>
        ) : null}
        {sale.note ? (
          <>
            <span>Note</span>
            <b>{sale.note}</b>
          </>
        ) : null}
      </div>
    </Sheet>
  );
}


const r2 = (n: number) => Math.round(n * 100) / 100;
const groupKey = (item: AccSale["items"][number]) => item.productId || item.name;

/**
 * Reduce a day's counter pieces product by product. Counter sales have no
 * customer, so the pieces come off the latest sales first; a sale left with
 * nothing is removed. Taken-off pieces go back to stock.
 */
function CounterDayEditSheet({ sales, onClose, onSaved }: { sales: AccSale[]; onClose: () => void; onSaved: () => void }) {
  const rows = useMemo(() => {
    const m = new Map<string, { key: string; name: string; qty: number; rate: number }>();
    for (const sale of sales)
      for (const item of sale.items) {
        const key = groupKey(item);
        const row = m.get(key) || { key, name: item.name, qty: 0, rate: item.rate };
        row.qty += item.qty;
        m.set(key, row);
      }
    return [...m.values()].sort((a, b) => b.qty - a.qty);
  }, [sales]);
  const [keep, setKeep] = useState<Record<string, number>>(() => Object.fromEntries(rows.map((r) => [r.key, r.qty])));
  const [busy, setBusy] = useState(false);
  const off = rows.reduce((a, r) => a + (r.qty - (keep[r.key] ?? r.qty)), 0);

  async function save() {
    setBusy(true);
    // Pieces to take off per product, from the newest sale back.
    const left: Record<string, number> = Object.fromEntries(rows.map((r) => [r.key, r.qty - (keep[r.key] ?? r.qty)]));
    const newest = [...sales].sort((a, b) => +new Date(b.saleDate) - +new Date(a.saleDate));
    try {
      for (const sale of newest) {
        let touched = false;
        const lines = sale.items
          .map((item) => {
            const key = groupKey(item);
            const take = Math.min(left[key] || 0, item.qty);
            if (take) {
              left[key] -= take;
              touched = true;
            }
            return { item, qty: item.qty - take };
          })
          .filter((l) => l.qty > 0);
        if (!touched) continue;
        if (!lines.length) {
          await accApi.deleteSale(sale.id, true);
          continue;
        }
        const subtotal = r2(lines.reduce((a, l) => a + l.qty * l.item.rate, 0));
        const discount = r2(Math.min(sale.discount, subtotal));
        const total = r2(subtotal - discount);
        const online = r2(Math.min(sale.onlineAmount, total));
        await accApi.updateSale(sale.id, {
          kind: "RETAIL",
          items: lines.map(({ item, qty }) => ({
            productId: item.productId || undefined,
            name: item.productId ? undefined : item.name,
            model: item.model || undefined,
            soldFrom: item.soldFrom ?? undefined,
            qty,
            rate: item.rate,
          })),
          discount,
          transportCharge: 0,
          cashAmount: r2(total - online),
          onlineAmount: online,
          customerName: sale.customerName,
          customerPhone: sale.customerPhone,
          note: sale.note,
          allowOutOfStock: true,
          soldFrom: sale.soldFrom ?? undefined,
        });
        if (Object.values(left).every((n) => n <= 0)) break;
      }
      toast(`${off} ${off === 1 ? "piece" : "pieces"} taken off · back in stock`);
      onSaved();
    } catch (error) {
      toast(errorText(error), { tone: "error" });
      // Some sales may already be changed: refresh to show where it stands.
      onSaved();
    }
  }

  return (
    <Sheet
      open
      onClose={() => !busy && onClose()}
      title="Edit counter sales"
      subtitle={`${dateTime(sales[0].saleDate).split(",")[0]} · taken-off pieces go back to stock`}
      footer={
        <div className="acc-btn-row">
          <button type="button" className="acc-btn is-ghost" onClick={onClose} disabled={busy}>
            Back
          </button>
          <button type="button" className="acc-btn is-primary" onClick={save} disabled={busy || off <= 0}>
            {busy ? <Loader2 className="acc-spin" /> : null}
            {off > 0 ? `Take off ${off} ${off === 1 ? "pc" : "pcs"}` : "Save"}
          </button>
        </div>
      }
    >
      <ul className="acc-cedit">
        {rows.map((r) => {
          const k = keep[r.key] ?? r.qty;
          return (
            <li key={r.key} className={clsx(k < r.qty && "is-changed")}>
              <div className="acc-cedit-row">
                <span className="acc-cedit-name">
                  <strong>{r.name}</strong>
                  <small>{k < r.qty ? `was ${r.qty} · ${r.qty - k} off` : `${r.qty} sold`}</small>
                </span>
                <div className="acc-cedit-step">
                  <button type="button" onClick={() => setKeep((c) => ({ ...c, [r.key]: k - 1 }))} disabled={k <= 0} aria-label={`Less ${r.name}`}>
                    <Minus />
                  </button>
                  <b>{k}</b>
                  <button type="button" onClick={() => setKeep((c) => ({ ...c, [r.key]: k + 1 }))} disabled={k >= r.qty} aria-label={`More ${r.name}`}>
                    <Plus />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
