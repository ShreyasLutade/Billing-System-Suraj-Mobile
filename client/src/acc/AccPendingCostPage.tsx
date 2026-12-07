import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, FileDown, Loader2, PackageSearch, Search } from "lucide-react";
import clsx from "clsx";
import { accApi, type AccPendingCost } from "./accApi";
import { Empty, errorText, inr, shortDate, toast } from "./shared";
import { textMatch } from "../lib/textMatch";

type Prices = { cost: string; sell: string; wholesale: string };

/** Stock bought without a cost price: fill in cost, selling and wholesale price, line by line. */
export function AccPendingCostPage() {
  const [rows, setRows] = useState<AccPendingCost[] | null>(null);
  const [prices, setPrices] = useState<Record<string, Prices>>({});
  const [pdfBusy, setPdfBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    accApi
      .pendingCosts()
      .then(({ data }) => {
        setRows(data);
        // Selling / wholesale start with what the product already has.
        setPrices(
          Object.fromEntries(
            data.map((r) => [r.id, { cost: "", sell: r.sellingPrice ? String(r.sellingPrice) : "", wholesale: r.wholesalePrice ? String(r.wholesalePrice) : "" }]),
          ),
        );
      })
      .catch((err) => toast(errorText(err), { tone: "error" }));
  }, []);

  const setField = (id: string, patch: Partial<Prices>) =>
    setPrices((all) => ({ ...all, [id]: { ...(all[id] ?? { cost: "", sell: "", wholesale: "" }), ...patch } }));

  async function save(row: AccPendingCost) {
    const p = prices[row.id] ?? { cost: "", sell: "", wholesale: "" };
    const cost = Number(p.cost);
    if (!(cost > 0)) return void toast("Enter the cost price", { tone: "error" });
    setBusyId(row.id);
    try {
      await accApi.setPendingCost(row.id, {
        unitCost: cost,
        sellingPrice: Number(p.sell) > 0 ? Number(p.sell) : undefined,
        wholesalePrice: Number(p.wholesale) > 0 ? Number(p.wholesale) : undefined,
      });
      toast(`${row.name}: ${row.qty} × ${inr(cost)} = ${inr(row.qty * cost)}`);
      // Saved from the keyboard: carry on with the next item's cost price.
      const i = shown.findIndex((r) => r.id === row.id);
      const nextId = shown[i + 1]?.id;
      setRows((list) => (list ?? []).filter((r) => r.id !== row.id));
      if (nextId) {
        window.setTimeout(() => {
          const el = document.querySelector<HTMLInputElement>(`input[data-pc-row="${nextId}"][data-pc-field="cost"]`);
          el?.focus();
          el?.scrollIntoView({ block: "center", behavior: "smooth" });
        }, 60);
      }
    } catch (err) {
      toast(errorText(err), { tone: "error" });
    } finally {
      setBusyId(null);
    }
  }

  const shown = (rows ?? []).filter((r) => textMatch(`${r.name} ${r.brand} ${r.categoryName} ${r.supplier?.name ?? ""} ${r.billNo}`, q));
  const totalPcs = (rows ?? []).reduce((a, r) => a + r.qty, 0);

  async function downloadPdf() {
    setPdfBusy(true);
    try {
      await accApi.pdf.pendingCosts();
    } catch (err) {
      toast(errorText(err), { tone: "error" });
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <div className="acc-page acc-pending-cost">
      <div className="acc-title-row">
        <h1>Pending cost price</h1>
        {rows?.length ? <b className="acc-pc-count">{rows.length}</b> : null}
        {rows?.length ? (
          <button type="button" className="acc-btn is-small acc-pc-pdf" onClick={() => void downloadPdf()} disabled={pdfBusy}>
            {pdfBusy ? <Loader2 className="acc-spin" /> : <FileDown />} PDF
          </button>
        ) : null}
      </div>
      <p className="acc-hint">
        Stock added without a cost price{rows?.length ? ` · ${rows.length} lines · ${totalPcs} pcs` : ""}. Enter the prices and tap Save.
      </p>
      {rows && rows.length > 4 ? (
        <label className="acc-search acc-pc-search">
          <Search aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product, supplier, bill…" />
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
            const p = prices[r.id] ?? { cost: "", sell: "", wholesale: "" };
            const cost = Number(p.cost) || 0;
            return (
              <li key={r.id} className="acc-pc-card">
                <div className="acc-pc-head">
                  <div className="acc-pc-info">
                    <Link to={`/acc/stock/${r.productId}`} className="acc-pc-name">
                      {r.name}
                    </Link>
                    <small>
                      {[r.brand, r.categoryName].filter(Boolean).join(" · ")} · {shortDate(r.purchaseDate)} ·{" "}
                      {r.supplier ? <Link to={`/acc/suppliers/${r.supplier.id}`}>{r.supplier.name}</Link> : "Old stock"}
                      {r.billNo ? ` · Bill ${r.billNo}` : ""}
                    </small>
                  </div>
                  <span className="acc-pc-qtybadge">
                    <b>{r.qty}</b> pcs
                  </span>
                </div>

                <div className="acc-pc-fields">
                  {(
                    [
                      ["cost", "Cost price *", "pc-cost"],
                      ["sell", "Selling price", "pc-sell"],
                      ["wholesale", "Wholesale price", "pc-wh"],
                    ] as const
                  ).map(([key, label, tone]) => (
                    <label key={key} className={clsx("acc-pc-field", tone)}>
                      <span>{label}</span>
                      <span className="acc-pc-money">
                        <b>₹</b>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          placeholder="0"
                          value={p[key]}
                          onChange={(e) => setField(r.id, { [key]: e.target.value })}
                          data-pc-field={key}
                          data-pc-row={r.id}
                          onKeyDown={(e) => {
                            if (e.key !== "Enter") return;
                            e.preventDefault();
                            e.stopPropagation();
                            // Enter: Cost → Selling → Wholesale → Save
                            if (key === "wholesale") return void save(r);
                            const next = e.currentTarget.closest(".acc-pc-fields")?.querySelector<HTMLInputElement>(
                              `input[data-pc-field="${key === "cost" ? "sell" : "wholesale"}"]`,
                            );
                            next?.focus();
                            next?.select();
                          }}
                          aria-label={`${label} for ${r.name}`}
                        />
                      </span>
                    </label>
                  ))}
                </div>

                <div className="acc-pc-foot">
                  <span className="acc-pc-sum">
                    {cost > 0 ? (
                      <>
                        {r.qty} × {inr(cost)} = <b>{inr(r.qty * cost)}</b>
                      </>
                    ) : (
                      "Enter the cost price to save"
                    )}
                  </span>
                  <button type="button" className="acc-btn is-primary acc-pc-save" disabled={busyId === r.id || !(cost > 0)} onClick={() => void save(r)}>
                    {busyId === r.id ? <Loader2 className="acc-spin" /> : <Check />} Save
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
