import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Loader2, PackageSearch } from "lucide-react";
import { accApi, type AccPendingCost } from "./accApi";
import { Empty, errorText, inr, shortDate, toast } from "./shared";
import { textMatch } from "../lib/textMatch";

/** Stock bought without a cost price: fill in the cost per piece, line by line. */
export function AccPendingCostPage() {
  const [rows, setRows] = useState<AccPendingCost[] | null>(null);
  const [costs, setCosts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [q, setQ] = useState("");

  const load = () =>
    accApi
      .pendingCosts()
      .then(({ data }) => setRows(data))
      .catch((err) => toast(errorText(err), { tone: "error" }));
  useEffect(() => {
    void load();
  }, []);

  async function save(row: AccPendingCost) {
    const cost = Number(costs[row.id]);
    if (!(cost > 0)) return void toast("Enter the cost per piece", { tone: "error" });
    setBusyId(row.id);
    try {
      await accApi.setPendingCost(row.id, cost);
      toast(`${row.name}: ${row.qty} × ${inr(cost)} = ${inr(row.qty * cost)}`);
      setRows((list) => (list ?? []).filter((r) => r.id !== row.id));
    } catch (err) {
      toast(errorText(err), { tone: "error" });
    } finally {
      setBusyId(null);
    }
  }

  const shown = (rows ?? []).filter((r) => textMatch(`${r.name} ${r.brand} ${r.categoryName} ${r.supplier?.name ?? ""} ${r.billNo}`, q));

  return (
    <div className="acc-page acc-pending-cost">
      <div className="acc-title-row">
        <h1>Pending cost price</h1>
        {rows ? <b className="acc-pc-count">{rows.length}</b> : null}
      </div>
      <p className="acc-hint">Stock added without a cost price. Enter the cost per piece and tap ✓.</p>
      {rows && rows.length > 4 ? (
        <label className="acc-search">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product, supplier…" />
        </label>
      ) : null}

      {!rows ? (
        <div className="acc-loading">
          <Loader2 className="acc-spin" /> Loading…
        </div>
      ) : !rows.length ? (
        <Empty title="All cost prices are filled in" />
      ) : (
        <ul className="acc-pc-list">
          {shown.map((r) => {
            const cost = Number(costs[r.id]) || 0;
            return (
              <li key={r.id} className="acc-pc-row">
                <div className="acc-pc-info">
                  <Link to={`/acc/stock/${r.productId}`} className="acc-pc-name">
                    {r.name}
                  </Link>
                  <small>
                    {[r.brand, r.categoryName].filter(Boolean).join(" · ")} · {r.stockQty} in stock
                  </small>
                  <small>
                    {shortDate(r.purchaseDate)} · {r.supplier ? <Link to={`/acc/suppliers/${r.supplier.id}`}>{r.supplier.name}</Link> : "Old stock"}
                    {r.billNo ? ` · Bill ${r.billNo}` : ""}
                    {r.sellingPrice ? ` · Sells ${inr(r.sellingPrice)}` : ""}
                  </small>
                </div>
                <div className="acc-pc-entry">
                  <span className="acc-pc-qty">{r.qty} ×</span>
                  <label className="acc-pc-input">
                    <b>₹</b>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      placeholder="Cost / pc"
                      value={costs[r.id] ?? ""}
                      onChange={(e) => setCosts((c) => ({ ...c, [r.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void save(r);
                        }
                      }}
                      aria-label={`Cost per piece for ${r.name}`}
                    />
                  </label>
                  <span className="acc-pc-total">{cost > 0 ? `= ${inr(r.qty * cost)}` : ""}</span>
                  <button type="button" className="acc-btn is-primary is-small" disabled={busyId === r.id || !(cost > 0)} onClick={() => void save(r)} aria-label="Save cost">
                    {busyId === r.id ? <Loader2 className="acc-spin" /> : <Check />}
                  </button>
                </div>
              </li>
            );
          })}
          {!shown.length ? (
            <li className="acc-pc-empty">
              <PackageSearch /> Nothing matches “{q.trim()}”.
            </li>
          ) : null}
        </ul>
      )}
    </div>
  );
}
