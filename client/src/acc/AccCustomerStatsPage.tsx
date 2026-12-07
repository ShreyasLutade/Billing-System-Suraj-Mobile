import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import { Loader2, Search } from "lucide-react";
import { BackLink } from "../components/ui";
import { textMatch } from "../lib/textMatch";
import { accApi, type AccCustomerStat } from "./accApi";
import { Empty, errorText, inr, shortDate, toast } from "./shared";

type SortKey = "value" | "recent" | "gap" | "bills";

const SORTS: Array<{ key: SortKey; label: string; hint: string }> = [
  { key: "value", label: "Top buyers", hint: "Most bought in ₹ first" },
  { key: "recent", label: "Recent", hint: "Last bought most recently first" },
  { key: "gap", label: "Inactive", hint: "Not bought lately: longest since their last bill first" },
  { key: "bills", label: "Most bills", hint: "Buys most often first" },
];

const DAY = 86_400_000;

/** Whole days since a date (India time). */
function daysSince(value: string) {
  const ist = (d: Date) => Math.floor((d.getTime() + 19_800_000) / DAY);
  return ist(new Date()) - ist(new Date(value));
}

/** "Today", "3 days ago", "2 weeks ago", "4 months ago". */
function agoText(days: number) {
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  if (days < 365) return `${Math.round(days / 30)} months ago`;
  const years = Math.floor(days / 365);
  return `${years} year${years === 1 ? "" : "s"} ago`;
}

function initials(text: string) {
  return text
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

const SORT_KEY = "acc.customerStats.sort";

export function AccCustomerStatsPage() {
  const [rows, setRows] = useState<AccCustomerStat[] | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>(() => {
    try {
      return (localStorage.getItem(SORT_KEY) as SortKey) || "value";
    } catch {
      return "value";
    }
  });

  useEffect(() => {
    accApi
      .customerStats()
      .then(({ data }) => setRows(data))
      .catch((err) => toast(errorText(err), { tone: "error" }));
  }, []);

  function pick(key: SortKey) {
    setSort(key);
    try {
      localStorage.setItem(SORT_KEY, key);
    } catch {
      /* private mode */
    }
  }

  const sorted = useMemo(() => {
    const list = (rows ?? []).filter((r) => textMatch(`${r.shopName} ${r.name} ${r.phone} ${r.city} ${r.groupName}`, q));
    const last = (r: AccCustomerStat) => (r.lastPurchaseAt ? new Date(r.lastPurchaseAt).getTime() : 0);
    const by: Record<SortKey, (a: AccCustomerStat, b: AccCustomerStat) => number> = {
      value: (a, b) => b.totalValue - a.totalValue,
      recent: (a, b) => last(b) - last(a),
      // Customers who bought before but not lately; never-bought ones at the end.
      gap: (a, b) => (last(a) || Infinity) - (last(b) || Infinity),
      bills: (a, b) => b.bills - a.bills || b.totalValue - a.totalValue,
    };
    return [...list].sort(by[sort]);
  }, [rows, q, sort]);

  const stats = useMemo(() => {
    const all = rows ?? [];
    const bought = all.filter((r) => r.lastPurchaseAt);
    return {
      total: all.length,
      active: bought.filter((r) => daysSince(r.lastPurchaseAt!) <= 30).length,
      quiet: bought.filter((r) => daysSince(r.lastPurchaseAt!) > 60).length,
      value: all.reduce((s, r) => s + r.totalValue, 0),
    };
  }, [rows]);

  return (
    <div className="acc-page acc-cust-stats">
      <BackLink to="/acc/analytics" historyBack>
        Analytics
      </BackLink>
      <h1 className="acc-h1">Customers</h1>

      <div className="acc-cust-kpis">
        <span>
          <small>Customers</small>
          <b>{stats.total}</b>
        </span>
        <span className="is-green">
          <small>Bought in 30 days</small>
          <b>{stats.active}</b>
        </span>
        <span className="is-red">
          <small>Quiet 60+ days</small>
          <b>{stats.quiet}</b>
        </span>
        <span>
          <small>Total bought</small>
          <b>{inr(stats.value)}</b>
        </span>
      </div>

      <div className="acc-cust-tools">
        <label className="acc-search">
          <Search aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search shop, name, mobile, area…" />
        </label>
        <div className="acc-cust-sorts" role="tablist" aria-label="Sort customers">
          {SORTS.map((s) => (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={sort === s.key}
              title={s.hint}
              className={clsx(sort === s.key && "is-on")}
              onClick={() => pick(s.key)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {!rows ? (
        <div className="acc-cust-loading">
          <Loader2 className="acc-spin" />
        </div>
      ) : !rows.length ? (
        <Empty title="No customers yet">Customers appear here after their first wholesale bill.</Empty>
      ) : (
        <ol className="acc-cust-list">
          {sorted.map((r, i) => {
            const days = r.lastPurchaseAt ? daysSince(r.lastPurchaseAt) : null;
            const tone = days === null ? "is-none" : days <= 7 ? "is-fresh" : days <= 30 ? "is-ok" : days <= 60 ? "is-warn" : "is-cold";
            const title = r.shopName || r.name;
            return (
              <li key={r.id}>
                <Link to={`/acc/dues/${r.id}`} className="acc-cust-card">
                  <span className="acc-cust-rank">{i + 1}</span>
                  <span className="acc-cust-avatar">{initials(title) || "?"}</span>
                  <span className="acc-cust-main">
                    <strong>{title}</strong>
                    <small>{[r.shopName && r.name !== r.shopName ? r.name : "", r.groupName || r.city, r.phone].filter(Boolean).join(" · ")}</small>
                    <span className="acc-cust-meta">
                      <em className={clsx("acc-cust-last", tone)}>
                        <i aria-hidden />
                        {days === null ? "Never bought" : `${agoText(days)} · ${shortDate(r.lastPurchaseAt)}`}
                      </em>
                      {r.balance > 0.5 ? <em className="acc-cust-due">Due {inr(r.balance)}</em> : null}
                    </span>
                  </span>
                  <span className="acc-cust-amt">
                    <b>{inr(r.totalValue)}</b>
                    <small>
                      {r.bills} bill{r.bills === 1 ? "" : "s"}
                      {r.bills ? ` · avg ${inr(r.totalValue / r.bills)}` : ""}
                    </small>
                  </span>
                </Link>
              </li>
            );
          })}
          {!sorted.length ? <li className="acc-cust-none">Nobody matches “{q.trim()}”.</li> : null}
        </ol>
      )}
    </div>
  );
}
