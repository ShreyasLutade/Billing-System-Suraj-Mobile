import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { ChevronDown, Loader2 } from "lucide-react";
import { BackLink } from "../components/ui";
import { accApi, type AccSale, type PeriodQuery } from "./accApi";
import { Empty, PeriodChips, errorText, inr, plural, toast } from "./shared";

type Kind = "sales" | "profit" | "bills" | "pieces" | "collected" | "credit";

const KINDS: Record<Kind, { title: string; hint: string; tone: string }> = {
  sales: { title: "Total sales", hint: "Sales on each bill", tone: "" },
  profit: { title: "Profit", hint: "Profit earned on each sale", tone: "is-green" },
  bills: { title: "Bills", hint: "Bills made", tone: "" },
  pieces: { title: "Pieces sold", hint: "Pieces sold on each sale", tone: "" },
  collected: { title: "Collected", hint: "Money received: at billing and dues paid later", tone: "is-green" },
  credit: { title: "Credit given", hint: "Left on credit on each bill", tone: "is-red" },
};

const ist = (d: string | Date) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const dayLabel = (key: string) =>
  new Date(`${key}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const timeOf = (d: string) => new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const pcs = (s: AccSale) => s.items.reduce((a, i) => a + i.qty, 0);

function metric(kind: Kind, s: AccSale) {
  switch (kind) {
    case "sales":
      return s.total - s.transportCharge;
    case "profit":
      return s.profit;
    case "bills":
      return 1;
    case "pieces":
      return pcs(s);
    case "collected":
      return s.cashAmount + s.onlineAmount;
    case "credit":
      return s.dueAmount;
  }
}

const show = (kind: Kind, v: number) => (kind === "bills" ? String(v) : kind === "pieces" ? `${v} pcs` : inr(v));

function extra(kind: Kind, sales: AccSale[]) {
  const rev = sales.reduce((a, s) => a + s.total - s.transportCharge, 0);
  const n = sales.length;
  if (kind === "profit") return `sale ${inr(rev)}`;
  if (kind === "collected") {
    const cash = sales.reduce((a, s) => a + s.cashAmount, 0);
    const upi = sales.reduce((a, s) => a + s.onlineAmount, 0);
    return `cash ${inr(cash)} · UPI ${inr(upi)}`;
  }
  if (kind === "pieces" || kind === "bills") return `sale ${inr(rev)}`;
  return n > 1 ? plural(n, "bill") : "";
}

type Row = { key: string; title: string; sub: string; value: number; to?: string; counter?: AccSale[]; tag?: string };
type Day = { key: string; rows: Row[]; total: number };

/** One analytics card opened up: each sale with its figure, counter sales grouped per day. */
export function AccAnalyticsDetailPage() {
  const { kind: raw } = useParams();
  const kind = (raw && raw in KINDS ? raw : "sales") as Kind;
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const period = useMemo<PeriodQuery>(
    () => ({ period: (params.get("period") as PeriodQuery["period"]) || "month", from: params.get("from") || undefined, to: params.get("to") || undefined }),
    [params],
  );
  const [sales, setSales] = useState<AccSale[] | null>(null);
  const [paid, setPaid] = useState<Awaited<ReturnType<typeof accApi.analyticsPayments>>["data"]>([]);
  const [label, setLabel] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (period.period === "custom" && (!period.from || !period.to)) return;
    setSales(null);
    accApi
      .listSales({ ...period, limit: 2000 })
      .then(({ data }) => {
        setSales(data.sales);
        setLabel(data.label);
      })
      .catch((err) => toast(errorText(err), { tone: "error" }));
    if (kind === "collected") accApi.analyticsPayments(period).then(({ data }) => setPaid(data)).catch(() => setPaid([]));
  }, [period, kind]);

  const days = useMemo<Day[]>(() => {
    if (!sales) return [];
    const map = new Map<string, Day>();
    const dayOf = (key: string) => {
      let d = map.get(key);
      if (!d) map.set(key, (d = { key, rows: [], total: 0 }));
      return d;
    };
    const live = sales.filter((s) => !s.voidedAt);
    const counterByDay = new Map<string, AccSale[]>();
    for (const s of live) {
      if (s.kind === "RETAIL") {
        const k = ist(s.saleDate);
        counterByDay.set(k, [...(counterByDay.get(k) || []), s]);
      }
    }
    for (const [k, list] of counterByDay) {
      const value = list.reduce((a, s) => a + metric(kind, s), 0);
      if (!value && kind !== "profit") continue;
      const d = dayOf(k);
      const more = extra(kind, list);
      d.rows.push({
        key: `c-${k}`,
        title: "Counter sales",
        sub: [plural(list.length, "sale"), kind === "pieces" ? "" : `${list.reduce((a, s) => a + pcs(s), 0)} pcs`, more].filter(Boolean).join(" · "),
        value,
        counter: list,
        tag: "R",
      });
      d.total += value;
    }
    for (const s of live) {
      if (s.kind !== "WHOLESALE") continue;
      const value = metric(kind, s);
      if (!value && kind !== "profit" && kind !== "sales") continue;
      const d = dayOf(ist(s.saleDate));
      d.rows.push({
        key: s.id,
        title: s.customerShop || s.customerName || "Wholesale",
        sub: [s.number, kind === "pieces" ? "" : `${pcs(s)} pcs`, extra(kind, [s])].filter(Boolean).join(" · "),
        value,
        to: `/acc/sales/${s.id}`,
        tag: "W",
      });
      d.total += value;
    }
    if (kind === "collected") {
      for (const p of paid) {
        const d = dayOf(ist(p.paidAt));
        d.rows.push({ key: p.id, title: p.shop, sub: `Dues received · ${p.method === "UPI" ? "UPI" : p.method[0] + p.method.slice(1).toLowerCase()}`, value: p.amount, to: `/acc/dues/${p.customerId}`, tag: "₹" });
        d.total += p.amount;
      }
    }
    return [...map.values()].sort((a, b) => b.key.localeCompare(a.key));
  }, [sales, paid, kind]);

  const total = days.reduce((a, d) => a + d.total, 0);
  const info = KINDS[kind];

  return (
    <div className="acc-page acc-ad">
      <BackLink to="/acc/analytics" historyBack>
        Analytics
      </BackLink>
      <div className="acc-title-row">
        <h1>{info.title}</h1>
      </div>
      <PeriodChips
        value={period}
        onChange={(p) => {
          const next: Record<string, string> = { period: p.period };
          if (p.from) next.from = p.from;
          if (p.to) next.to = p.to;
          setParams(next, { replace: true });
        }}
      />
      <section className="acc-ad-hero">
        <small>
          {info.title} · {label || "…"}
        </small>
        <b className={info.tone}>{sales ? show(kind, total) : "…"}</b>
        <em>{info.hint} · counter sales are grouped by day</em>
      </section>
      {!sales ? (
        <div className="acc-loading">
          <Loader2 className="acc-spin" />
        </div>
      ) : days.length ? (
        days.map((day) => (
          <section key={day.key} className="acc-ad-day">
            <header>
              <span>{dayLabel(day.key)}</span>
              <b>{show(kind, day.total)}</b>
            </header>
            <ul>
              {day.rows.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    className="acc-ad-row"
                    onClick={() => (r.counter ? setOpen(open === r.key ? null : r.key) : r.to && navigate(r.to))}
                  >
                    <i className={clsx("acc-kind", r.tag === "W" && "is-w")}>{r.tag}</i>
                    <span className="acc-ad-who">
                      <strong>{r.title}</strong>
                      <small>{r.sub}</small>
                    </span>
                    <b className={clsx(kind === "profit" && r.value < 0 && "is-red")}>{show(kind, r.value)}</b>
                    {r.counter ? <ChevronDown className={clsx("acc-ad-chev", open === r.key && "is-open")} aria-hidden /> : null}
                  </button>
                  {r.counter && open === r.key ? (
                    <ul className="acc-ad-sub">
                      {r.counter.map((s) => (
                        <li key={s.id}>
                          <button type="button" onClick={() => navigate(`/acc/sales/${s.id}`)}>
                            <span>
                              {timeOf(s.saleDate)}
                              <small>{s.items.map((i) => `${i.qty}× ${i.name}`).join(", ")}</small>
                            </span>
                            <b>{show(kind, metric(kind, s))}</b>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : (
        <Empty title="Nothing here in this period" />
      )}
    </div>
  );
}
