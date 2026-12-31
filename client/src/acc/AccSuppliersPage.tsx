import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { textMatch } from "../lib/textMatch";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import clsx from "clsx";
import { Archive, Check, ChevronDown, FileDown, Info, Loader2, Plus, Search, Share2, Trash2, Truck, Wallet } from "lucide-react";
import { BackLink, SearchClearButton } from "../components/ui";
import { PaySupplierModal } from "../components/PaySupplierModal";
import {
  accApi,
  type AccCategory,
  type AccProduct,
  type AccPurchaseForEdit,
  type AccSupplier,
  type AccSupplierInput,
} from "./accApi";
import { typedPhone } from "../lib/phone";
import {
  CategoryIcon,
  Empty,
  PdfButton,
  Segmented,
  Sheet,
  StockBadge,
  completePhone,
  errorText,
  inr,
  plural,
  refreshCatalog,
  shortDate,
  toast,
  useAccCatalog, useGodown } from "./shared";

const EMPTY_SUPPLIER: AccSupplierInput = { name: "", phone: "", city: "", address: "" };

/** What stops a new supplier from being saved, or "" when it can be. */
function supplierProblem(input: AccSupplierInput, suppliers: AccSupplier[]) {
  if (input.name.trim().length < 2) return "Enter the supplier name";
  const phone = completePhone(input.phone);
  if (!phone) return "Enter the supplier's 10-digit mobile number";
  const same = suppliers.find((x) => x.phone === phone);
  if (same) return `${phone} is already saved as ${same.name}`;
  return "";
}


/** New supplier: name, mobile and (optional) the amount already owed to them. */
function AddSupplierSheet({
  open,
  suppliers,
  onClose,
  onSaved,
}: {
  open: boolean;
  suppliers: AccSupplier[];
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [opening, setOpening] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    setPhone("");
    setOpening("");
    setBusy(false);
  }, [open]);

  async function save() {
    if (busy) return;
    const problem = supplierProblem({ name, phone }, suppliers);
    if (problem) return void toast(problem, { tone: "error" });
    setBusy(true);
    try {
      const { data } = await accApi.createSupplier({
        name: name.trim(),
        phone: completePhone(phone),
        openingBalance: Math.max(Number(opening) || 0, 0),
      });
      toast(Number(opening) > 0 ? `${name.trim()} added · opening balance ${inr(Number(opening))}` : `${name.trim()} added`);
      onSaved(data.id);
    } catch (err) {
      toast(errorText(err), { tone: "error" });
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title="Add supplier"
      subtitle="Name, mobile and anything you already owe them"
      footer={
        <button type="button" className="acc-btn is-primary is-big is-block" onClick={() => void save()} disabled={busy}>
          {busy ? <Loader2 className="acc-spin" /> : <Check />} Save supplier
        </button>
      }
    >
      <div className="acc-add-supplier">
        <label className="acc-field">
          <span>Supplier name *</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Raju Traders" autoComplete="off" />
        </label>
        <label className="acc-field">
          <span>Mobile number *</span>
          <input
            type="tel"
            inputMode="numeric"
            maxLength={14}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="10-digit mobile"
            autoComplete="off"
          />
        </label>
        <label className="acc-field">
          <span>Opening balance (optional)</span>
          <span className="acc-rupee-input">
            <b>₹</b>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={opening}
              onChange={(e) => setOpening(e.target.value)}
              placeholder="0"
              onKeyDown={(e) => e.key === "Enter" && void save()}
            />
          </span>
          <small className="acc-field-hint">Old due to this supplier. Shows as “Previous pending amount” and adds to To pay.</small>
        </label>
      </div>
    </Sheet>
  );
}

type SortKey = "name" | "city" | "purchaseCount" | "purchased" | "paid" | "balance" | "lastPurchaseAt";

/** Money first, so "to pay" is on screen without scrolling sideways. */
const SUPPLIER_COLUMNS: Array<{ key: SortKey; label: string; num?: boolean }> = [
  { key: "name", label: "Supplier" },
  { key: "balance", label: "To pay", num: true },
  { key: "purchased", label: "Bought", num: true },
  { key: "paid", label: "Paid", num: true },
  { key: "purchaseCount", label: "Bills", num: true },
  { key: "lastPurchaseAt", label: "Last bought" },
  { key: "city", label: "City" },
];

function sortValue(s: AccSupplier, key: SortKey): string | number {
  if (key === "lastPurchaseAt") return s.lastPurchaseAt ? new Date(s.lastPurchaseAt).getTime() : 0;
  return s[key];
}

/**
 * Suppliers as a sheet: one row each, sortable columns, search and totals at
 * the bottom. Tap a row for the supplier's page; the PDF icon gives their
 * statement.
 */
export function AccSuppliersPage() {
  const navigate = useNavigate();
  const [list, setList] = useState<AccSupplier[] | null>(null);
  const [q, setQ] = useState("");
  const [paying, setPaying] = useState(false);
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "balance", dir: -1 });

  useEffect(() => {
    accApi
      .suppliers()
      .then(({ data }) => setList(data))
      .catch((err) => toast(errorText(err), { tone: "error" }));
  }, []);

  const all = list || [];
  const paymentSuppliers = useMemo(
    () => (list || []).map((supplier) => ({ id: supplier.id, name: supplier.name, phone: supplier.phone, outstanding: Math.max(supplier.balance, 0) })),
    [list],
  );
  const tokens = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = all
    .filter((s) => textMatch(`${s.name} ${s.phone} ${s.city}`, tokens.join(" ")))
    .sort((a, b) => {
      const x = sortValue(a, sort.key);
      const y = sortValue(b, sort.key);
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return c * sort.dir || a.name.localeCompare(b.name);
    });
  const sum = (k: "purchased" | "paid" | "balance") => rows.reduce((a, s) => a + s[k], 0);
  const owed = all.reduce((a, s) => a + Math.max(s.balance, 0), 0);

  function sortBy(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "name" || key === "city" ? 1 : -1 }));
  }

  return (
    <div className="acc-page acc-suppliers-page">
      <BackLink to="/acc/stock" historyBack>Stock</BackLink>
      <div className="acc-title-row">
        <h1>Suppliers</h1>
        <div className="acc-head-actions">
          <button type="button" className="acc-btn" onClick={() => setAdding(true)}>
            <Plus /> Add
          </button>
          <button type="button" className="acc-btn is-primary" onClick={() => setPaying(true)}>
            <Wallet /> Pay supplier
          </button>
          <PdfButton onDownload={() => accApi.pdf.suppliers()} onShare={() => accApi.sharePdf.suppliers()} />
        </div>
      </div>
      <div className="acc-stat-strip acc-supplier-summary">
        <div>
          <small>Suppliers</small>
          <b>{list?.length ?? "…"}</b>
        </div>
        <div>
          <small>Bought</small>
          <b>{inr(all.reduce((a, s) => a + s.purchased, 0))}</b>
        </div>
        <div>
          <small>Paid</small>
          <b className="is-green">{inr(all.reduce((a, s) => a + s.paid, 0))}</b>
        </div>
        <div>
          <small>Due</small>
          <b className="is-red">{inr(owed)}</b>
        </div>
      </div>

      <label className="acc-search">
        <Search aria-hidden />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search supplier, city, phone…" />
        <SearchClearButton visible={Boolean(q)} onClear={() => setQ("")} />
      </label>
      {!list ? (
        <div className="acc-loading">
          <Loader2 className="acc-spin" />
        </div>
      ) : rows.length ? (
        <>
        {/* Phones: one card per supplier, money on the right. */}
        <ul className="acc-list acc-supplier-cards">
          {rows.map((s) => (
            <li key={s.id} className="acc-row">
              <Link to={`/acc/suppliers/${s.id}`} className="acc-row-main">
                <span className="acc-avatar" style={{ ["--g" as string]: "#5d73b6" }}>
                  {s.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="acc-row-text">
                  <strong>{s.name}</strong>
                  <small>
                    {[s.city, s.phone].filter(Boolean).join(" · ") || "—"}
                    {s.lastPurchaseAt ? ` · last ${shortDate(s.lastPurchaseAt)}` : ""}
                  </small>
                </span>
                <span className="acc-row-amt">
                  <b className={clsx(s.balance > 0 ? "is-red" : "is-green")}>
                    {s.balance > 0 ? inr(s.balance) : "Paid up"}
                  </b>
                  <small>bought {inr(s.purchased)}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="acc-table-wrap is-sheet acc-supplier-table">
          <table className="acc-table is-clickable">
            <thead>
              <tr>
                {SUPPLIER_COLUMNS.map((c) => (
                  <th key={c.key} className={clsx(c.num && "is-num", c.key === "name" && "is-sticky")}>
                    <button type="button" onClick={() => sortBy(c.key)} aria-label={`Sort by ${c.label}`}>
                      {c.label}
                      <span className="acc-sort-mark">{sort.key === c.key ? (sort.dir === 1 ? "▲" : "▼") : ""}</span>
                    </button>
                  </th>
                ))}
                <th className="is-icon" aria-label="Download or share"><FileDown /></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} onClick={() => navigate(`/acc/suppliers/${s.id}`)}>
                  <td className="is-sticky">
                    <Link to={`/acc/suppliers/${s.id}`} onClick={(e) => e.stopPropagation()}>
                      <strong>{s.name}</strong>
                    </Link>
                    <small>{s.phone}</small>
                  </td>
                  <td className={clsx("is-num", s.balance > 0 && "is-red")}>
                    <b>{inr(s.balance)}</b>
                  </td>
                  <td className="is-num">{inr(s.purchased)}</td>
                  <td className="is-num is-green">{inr(s.paid)}</td>
                  <td className="is-num">{s.purchaseCount}</td>
                  <td className="is-nowrap">{s.lastPurchaseAt ? shortDate(s.lastPurchaseAt) : "—"}</td>
                  <td>{s.city || "—"}</td>
                  <td className="is-icon" onClick={(e) => e.stopPropagation()}>
                    <SupplierPdfIcon id={s.id} name={s.name} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="is-sticky">{plural(rows.length, "supplier")}</td>
                <td className="is-num is-red">{inr(sum("balance"))}</td>
                <td className="is-num">{inr(sum("purchased"))}</td>
                <td className="is-num">{inr(sum("paid"))}</td>
                <td className="is-num">{rows.reduce((a, s) => a + s.purchaseCount, 0)}</td>
                <td />
                <td />
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        </>
      ) : (
        <Empty title={all.length ? "No supplier matches" : "No suppliers yet"}>
          {all.length ? null : "Suppliers are added on Add stock, with their first purchase."}
        </Empty>
      )}
      <AddSupplierSheet
        open={adding}
        suppliers={all}
        onClose={() => setAdding(false)}
        onSaved={(id) => {
          setAdding(false);
          navigate(`/acc/suppliers/${id}`);
        }}
      />
      <PaySupplierModal
        open={paying}
        suppliers={paymentSuppliers}
        onClose={() => setPaying(false)}
        paySupplier={async (id, amount, paidAt, method) => {
          const supplier = all.find((item) => item.id === id);
          const paid = amount ?? Math.max(supplier?.balance || 0, 0);
          await accApi.paySupplier(id, { amount: paid, method: method === "online" ? "UPI" : "CASH", paidAt });
          return { data: { paid, outstanding: Math.max(Math.round(((supplier?.balance || 0) - paid) * 100) / 100, 0) } };
        }}
        onPaid={(message) => {
          setPaying(false);
          toast(message, { tone: "success" });
          accApi
            .suppliers()
            .then(({ data }) => setList(data))
            .catch((err) => toast(errorText(err), { tone: "error" }));
        }}
      />
    </div>
  );
}

/** Statement PDF for one supplier, straight from the list. */
function SupplierPdfIcon({ id, name }: { id: string; name: string }) {
  const [busy, setBusy] = useState<"download" | "share" | null>(null);
  const run = async (action: "download" | "share") => {
    setBusy(action);
    try {
      await (action === "download" ? accApi.pdf.supplier(id) : accApi.sharePdf.supplier(id));
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) toast(errorText(err), { tone: "error" });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="acc-pdf-actions">
      <button type="button" className="acc-icon-btn is-small" aria-label={`Download ${name} statement`} title="Download" disabled={Boolean(busy)} onClick={() => void run("download")}>
        {busy === "download" ? <Loader2 className="acc-spin" /> : <FileDown />}
      </button>
      <button type="button" className="acc-icon-btn is-small" aria-label={`Share ${name} statement`} title="Share" disabled={Boolean(busy)} onClick={() => void run("share")}>
        {busy === "share" ? <Loader2 className="acc-spin" /> : <Share2 />}
      </button>
    </div>
  );
}

/**
 * New supplier details: name, mobile (checked against saved suppliers once
 * all 10 digits are in), city and address.
 */
function SupplierFields({
  value,
  onChange,
  suppliers,
  onUseExisting,
}: {
  value: AccSupplierInput;
  onChange: (value: AccSupplierInput) => void;
  suppliers: AccSupplier[];
  onUseExisting: (supplier: AccSupplier) => void;
}) {
  const set = (patch: Partial<AccSupplierInput>) => onChange({ ...value, ...patch });
  const phone = completePhone(value.phone);
  const match = phone ? suppliers.find((x) => x.phone === phone) : undefined;

  return (
    <div className="acc-form">
      <div className="acc-form-grid">
        <label className="acc-field">
          <span>Supplier name *</span>
          <input data-stock-supplier-name value={value.name} onChange={(e) => set({ name: e.target.value })} placeholder="Business / dealer name" autoFocus />
        </label>
        <label className="acc-field">
          <span>Mobile *</span>
          <input
            data-stock-supplier-phone
            inputMode="tel"
            value={value.phone}
            onChange={(e) => set({ phone: typedPhone(e.target.value) })}
            placeholder="10-digit mobile"
          />
        </label>
      </div>
      {match ? (
        <div className="acc-phone-match" role="status">
          <Info aria-hidden />
          <span>
            This number is already saved as <b>{match.name}</b>
            {match.city ? ` (${match.city})` : ""}
          </span>
          <button type="button" className="acc-btn is-small" onClick={() => onUseExisting(match)}>
            Use same info
          </button>
        </div>
      ) : null}
      <div className="acc-form-grid">
        <label className="acc-field">
          <span>City / area</span>
          <input value={value.city} onChange={(e) => set({ city: e.target.value })} placeholder="e.g. Delhi, Nagpur" />
        </label>
        <label className="acc-field">
          <span>Address</span>
          <input value={value.address} onChange={(e) => set({ address: e.target.value })} placeholder="Market, shop no." />
        </label>
      </div>
    </div>
  );
}

/** Existing supplier (search the saved list) or a new one, as on the mobile shop. */
function SupplierChooser({
  suppliers,
  mode,
  onMode,
  supplierId,
  onPick,
  draft,
  onDraft,
}: {
  suppliers: AccSupplier[];
  mode: "EXISTING" | "NEW";
  onMode: (mode: "EXISTING" | "NEW") => void;
  supplierId: string;
  onPick: (id: string) => void;
  draft: AccSupplierInput;
  onDraft: (value: AccSupplierInput) => void;
}) {
  const [q, setQ] = useState("");
  const picked = suppliers.find((x) => x.id === supplierId);
  const tokens = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // Nothing is listed until something is typed; then the best few drop down.
  const shown = tokens.length
    ? suppliers
        .filter((x) => textMatch(`${x.name} ${x.phone} ${x.city}`, tokens.join(" ")))
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, 8)
    : [];

  return (
    <>
      <div className="acc-card-head">
        <h3 className="acc-card-title">Supplier *</h3>
        <Segmented
          value={mode}
          onChange={onMode}
          options={[
            { value: "EXISTING", label: "Existing" },
            { value: "NEW", label: "New supplier" },
          ]}
        />
      </div>
      {mode === "NEW" ? (
        <SupplierFields
          value={draft}
          onChange={onDraft}
          suppliers={suppliers}
          onUseExisting={(x) => {
            onPick(x.id);
            onMode("EXISTING");
          }}
        />
      ) : picked ? (
        <div className="acc-picked-supplier">
          <span>
            <strong>{picked.name}</strong>
            <small>{[picked.city, picked.phone].filter(Boolean).join(" · ")}</small>
          </span>
          {picked.balance > 0 ? <b className="is-red">To pay {inr(picked.balance)}</b> : null}
          <button type="button" className="acc-link-btn" onClick={() => onPick("")}>
            Change
          </button>
        </div>
      ) : (
        <div className="acc-dropdown-wrap">
          <label className="acc-search is-in-card">
            <Search aria-hidden />
            <input
              data-stock-supplier-search
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={suppliers.length ? "Type supplier name, city or phone…" : "No suppliers yet: use New supplier"}
              onKeyDown={(e) => {
                if (e.key === "Enter" && shown.length) onPick(shown[0].id);
              }}
            />
            <SearchClearButton visible={Boolean(q)} onClear={() => setQ("")} />
          </label>
          {tokens.length ? (
            <ul className="acc-results acc-dropdown">
              {shown.map((x) => (
                <li key={x.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onPick(x.id);
                      setQ("");
                    }}
                  >
                    <span>
                      <strong>{x.name}</strong>
                      <small>{[x.city, x.phone].filter(Boolean).join(" · ")}</small>
                    </span>
                    {x.balance > 0 ? <b className="is-red">{inr(x.balance)}</b> : null}
                  </button>
                </li>
              ))}
              {!shown.length ? (
                <li>
                  <button
                    type="button"
                    className="is-custom"
                    onClick={() => {
                      // Carry what was typed into the new supplier form.
                      const typed = q.trim();
                      onDraft(/^[\d\s+]+$/.test(typed) ? { ...draft, phone: typed } : { ...draft, name: typed });
                      onMode("NEW");
                      setQ("");
                    }}
                  >
                    <Plus /> No supplier found: add as new supplier
                  </button>
                </li>
              ) : null}
            </ul>
          ) : null}
        </div>
      )}
    </>
  );
}

/* ---------------- Add stock ---------------- */

/** A product on this purchase: one already in the shop, or a new one. */
type InLine = {
  key: string;
  product: AccProduct | null;
  /** Set for a product bought for the first time. */
  draft: { categoryId: string; categoryName: string; name: string; brand: string } | null;
  qty: string;
  cost: string;
  sell: string;
  wholesale: string;
  /** Editing a saved purchase: the line it came from. */
  itemId?: string;
};

let stockSheetLineId = 0;

function emptyStockSheetLine(): InLine {
  stockSheetLineId += 1;
  return {
    key: `stock-sheet-${stockSheetLineId}`,
    product: null,
    draft: { categoryId: "", categoryName: "", name: "", brand: "" },
    qty: "",
    cost: "",
    sell: "",
    wholesale: "",
  };
}

function productStockSheetLine(product: AccProduct): InLine {
  return {
    key: `stock-sheet-${product.id}-${++stockSheetLineId}`,
    product,
    draft: null,
    qty: "",
    cost: "",
    sell: "",
    wholesale: "",
  };
}

const lineAmount = (l: InLine) => (Math.floor(Number(l.qty)) || 0) * (Number(l.cost) || 0);
const isStockSheetLineActive = (line: InLine) =>
  Boolean(
    line.product ||
      line.draft?.name.trim() ||
      line.draft?.categoryId ||
      (line.draft?.brand.trim() && line.draft.brand.trim().toLowerCase() !== "local") ||
      line.wholesale ||
      line.qty ||
      line.cost ||
      line.sell,
  );

/**
 * The only way stock comes in, so every piece is tracked to a supplier:
 * 1. who it came from, 2. what came (products already in the shop, or new
 * ones created right here), 3. what was paid. Cost averages on save.
 */
export function AccStockInPage() {
  const godown = useGodown();
  const { catalog } = useAccCatalog();
  const navigate = useNavigate();
  const location = useLocation();
  const [suppliers, setSuppliers] = useState<AccSupplier[]>([]);
  const [supplierMode, setSupplierMode] = useState<"EXISTING" | "NEW">("EXISTING");
  const [supplierId, setSupplierId] = useState("");
  const [newSupplier, setNewSupplier] = useState<AccSupplierInput>(EMPTY_SUPPLIER);
  const [lines, setLines] = useState<InLine[]>(() => Array.from({ length: 5 }, emptyStockSheetLine));
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState<"CASH" | "UPI">("CASH");
  const [transport, setTransport] = useState("");
  /** On the supplier's bill (owed to them), or paid to the transporter directly. */
  const [transportInBill, setTransportInBill] = useState(true);
  const [toGodown, setToGodown] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Old stock already in the shop: no supplier and nothing to pay. */
  const [oldStock, setOldStock] = useState(false);
  /** Money already owed to this supplier before this app (opening balance). */
  const [prevOn, setPrevOn] = useState(false);
  const [prevDue, setPrevDue] = useState("");
  /** Route /acc/purchases/:purchaseId/edit: the saved purchase, opened like a bill. */
  const { purchaseId } = useParams();
  const editing = Boolean(purchaseId);
  const [original, setOriginal] = useState<AccPurchaseForEdit | null>(null);
  const [billNo, setBillNo] = useState("");
  const [billDate, setBillDate] = useState("");
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    if (!purchaseId) return;
    accApi
      .purchase(purchaseId)
      .then(({ data }) => {
        setOriginal(data);
        setBillNo(data.billNo);
        setBillDate(new Date(new Date(data.purchaseDate).getTime() + 330 * 60_000).toISOString().slice(0, 10));
        if (data.supplier) setSupplierId(data.supplier.id);
        else setOldStock(true);
        setToGodown(data.toGodown);
        setTransport(data.transportCharge ? String(data.transportCharge) : "");
        setTransportInBill(data.transportInBill);
      })
      .catch((err) => setLoadError(errorText(err)));
  }, [purchaseId]);
  // Fill the rows once both the purchase and the product list are here.
  const filledRef = useRef(false);
  useEffect(() => {
    if (!original || !catalog || filledRef.current) return;
    filledRef.current = true;
    const byId = new Map(catalog.products.map((p) => [p.id, p]));
    const filled = original.items.flatMap((item) => {
      const product = byId.get(item.productId);
      if (!product) return [];
      return [
        {
          ...productStockSheetLine(product),
          qty: String(item.qty),
          cost: String(item.unitCost),
          sell: product.sellingPrice ? String(product.sellingPrice) : "",
          wholesale: product.wholesalePrice ? String(product.wholesalePrice) : "",
          itemId: item.id,
        },
      ];
    });
    setLines([...filled, emptyStockSheetLine(), emptyStockSheetLine()]);
  }, [original, catalog]);

  useEffect(() => {
    accApi
      .suppliers()
      .then(({ data }) => setSuppliers(data))
      .catch(() => undefined);
  }, []);

  const products = catalog?.products ?? [];
  const categories = catalog?.categories ?? [];

  // "Add stock" on a supplier's page arrives with that supplier chosen.
  const presetSupplier = (location.state as { supplierId?: string } | null)?.supplierId;
  useEffect(() => {
    if (presetSupplier) setSupplierId(presetSupplier);
  }, [presetSupplier]);

  // "Add stock" on a product page arrives with that product on the list.
  const preselect = (location.state as { productId?: string } | null)?.productId;
  useEffect(() => {
    if (!preselect || !catalog) return;
    const p = catalog.products.find((x) => x.id === preselect);
    if (p)
      setLines((current) => {
        if (current.some((line) => line.product?.id === p.id)) return current;
        const blankIndex = current.findIndex((line) => !line.product && !line.draft?.name.trim());
        if (blankIndex < 0) return [...current, productStockSheetLine(p), emptyStockSheetLine()];
        return current.map((line, index) => (index === blankIndex ? productStockSheetLine(p) : line));
      });
    navigate(location.pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselect, catalog]);

  const enteredLines = lines.filter(isStockSheetLineActive);
  const goodsTotal = enteredLines.reduce((a, l) => a + lineAmount(l), 0);
  const transportCharge = oldStock ? 0 : Math.max(Math.round((Number(transport) || 0) * 100) / 100, 0);
  /** What the supplier is owed for this purchase. */
  const total = Math.round((goodsTotal + (transportInBill ? transportCharge : 0)) * 100) / 100;
  const pieces = enteredLines.reduce((a, l) => a + (Math.floor(Number(l.qty)) || 0), 0);
  const paidNow = Math.min(Number(paid) || 0, total);
  const hasSupplier = supplierMode === "NEW" || Boolean(supplierId);
  const previousDue = !oldStock && prevOn ? Math.max(Number(prevDue) || 0, 0) : 0;

  function choosePayment(nextMethod: "CASH" | "UPI") {
    setMethod(nextMethod);
    if (!(Number(paid) > 0)) setPaid(total > 0 ? String(total) : "");
  }

  /** Full payment already chosen: keep it full when transport changes the total. */
  function changeTransport(value: string, inBill: boolean) {
    if (total > 0 && Number(paid) === total) {
      setPaid(String(Math.round((goodsTotal + (inBill ? Math.max(Number(value) || 0, 0) : 0)) * 100) / 100));
    }
    setTransport(value);
    setTransportInBill(inBill);
  }

  function focusInvalid(selector: string, message: string) {
    toast(message, { tone: "error" });
    requestAnimationFrame(() => {
      document.querySelectorAll("[data-stock-invalid]").forEach((element) => element.removeAttribute("data-stock-invalid"));
      const target = document.querySelector<HTMLElement>(selector);
      if (!target) return;
      target.setAttribute("data-stock-invalid", "true");
      const clear = () => target.removeAttribute("data-stock-invalid");
      target.addEventListener("input", clear, { once: true });
      target.addEventListener("change", clear, { once: true });
      target.focus({ preventScroll: true });
      target.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
    });
  }

  // Laptop: Ctrl+S / ⌘S saves the stock. Nothing paid chosen = Pay later (amount stays due to the supplier).
  const saveRef = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur?.();
        void saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function save() {
    if (busy) return;
    const problem = oldStock || editing
      ? ""
      : supplierMode === "NEW"
        ? supplierProblem(newSupplier, suppliers)
        : supplierId
          ? ""
          : "Choose the supplier this stock came from";
    if (problem) {
      const selector =
        supplierMode === "NEW"
          ? problem.toLowerCase().includes("name")
            ? "[data-stock-supplier-name]"
            : "[data-stock-supplier-phone]"
          : "[data-stock-supplier-search]";
      focusInvalid(selector, problem);
      return;
    }
    if (!enteredLines.length) {
      focusInvalid('[data-stock-cell="0-1"]', "Add at least one product");
      return;
    }
    const linesForSave = enteredLines.map((line) => {
      const rowIndex = lines.indexOf(line);
      if (line.product) return { line, rowIndex };
      const sameName = products.filter((product) => product.name.trim().toLowerCase() === line.draft!.name.trim().toLowerCase());
      const lineBrand = line.draft!.brand.trim().toLowerCase() || "local";
      const exactExisting =
        sameName.find((product) => (product.brand.trim().toLowerCase() || "local") === lineBrand) ||
        (sameName.length === 1 ? sameName[0] : undefined);
      return { line: exactExisting ? { ...line, product: exactExisting, draft: null } : line, rowIndex };
    });
    for (const { line, rowIndex } of linesForSave) {
      if (!line.product && (line.draft?.name.trim().length || 0) < 2) {
        focusInvalid(`[data-stock-cell="${rowIndex}-1"]`, `Enter the product name in row ${rowIndex + 1}`);
        return;
      }
      if (!line.product && !line.draft?.categoryId) {
        focusInvalid(`[data-stock-cell="${rowIndex}-2"]`, `Choose a category in row ${rowIndex + 1}`);
        return;
      }
      if (!(Math.floor(Number(line.qty)) >= 1)) {
        focusInvalid(`[data-stock-cell="${rowIndex}-3"]`, `Enter the quantity in row ${rowIndex + 1}`);
        return;
      }
    }
    const existingIds = linesForSave.flatMap(({ line }) => (line.product ? [line.product.id] : []));
    if (new Set(existingIds).size !== existingIds.length) {
      toast("The same existing product is entered more than once", { tone: "error" });
      return;
    }
    if (!editing && !oldStock && (Number(paid) || 0) > total) {
      toast("Paid amount cannot be more than the purchase total", { tone: "error" });
      return;
    }
    if (!editing && !oldStock && prevOn && !(previousDue > 0)) {
      focusInvalid("[data-prev-due]", "Enter the previous pending amount, or turn it off");
      return;
    }
    if (editing && purchaseId) {
      setBusy(true);
      try {
        await accApi.updatePurchase(purchaseId, {
          billNo: billNo.trim(),
          date: billDate,
          transportCharge,
          transportInBill,
          items: linesForSave.map(({ line: l }) => ({
            ...(l.itemId && l.product ? { id: l.itemId } : l.product ? { productId: l.product.id } : {
              newProduct: {
                categoryId: l.draft!.categoryId,
                name: l.draft!.name,
                brand: l.draft!.brand.trim() || "Local",
                wholesalePrice: Number(l.wholesale) || 0,
              },
            }),
            qty: Math.floor(Number(l.qty)),
            unitCost: Number(l.cost) || 0,
            sellingPrice: Number(l.sell) || undefined,
            ...(l.product && Number(l.wholesale) > 0 ? { wholesalePrice: Number(l.wholesale) } : {}),
          })),
        });
        toast("Purchase updated", { tone: "success" });
        void refreshCatalog();
        navigate(original?.supplier ? `/acc/suppliers/${original.supplier.id}` : "/acc/stock", { replace: true });
      } catch (err) {
        toast(errorText(err), { tone: "error" });
      } finally {
        setBusy(false);
      }
      return;
    }
    setBusy(true);
    try {
      await accApi.createPurchase({
        ...(oldStock
          ? { opening: true, paidNow: 0 }
          : {
              ...(supplierMode === "NEW"
                ? { supplier: { ...newSupplier, name: newSupplier.name.trim() } }
                : { supplierId }),
              paidNow,
              previousDue,
              transportCharge,
              transportInBill,
            }),
        paidMethod: method,
        toGodown: godown && toGodown,
        items: linesForSave.map(({ line: l }) => ({
          ...(l.product
            ? { productId: l.product.id }
            : {
                newProduct: {
                  categoryId: l.draft!.categoryId,
                  name: l.draft!.name,
                  brand: l.draft!.brand.trim() || "Local",
                  wholesalePrice: Number(l.wholesale) || 0,
                },
              }),
          qty: Math.floor(Number(l.qty)),
          unitCost: Number(l.cost) || 0,
          sellingPrice: Number(l.sell) || undefined,
          ...(l.product && Number(l.wholesale) > 0 ? { wholesalePrice: Number(l.wholesale) } : {}),
        })),
      });
      toast(`${oldStock ? "Old stock added" : "Stock added"}: ${plural(pieces, "piece")}`);
      void refreshCatalog();
      navigate("/acc/stock");
    } catch (err) {
      toast(errorText(err), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  saveRef.current = save;

  if (editing && (loadError || !original)) {
    return (
      <div className="acc-page acc-add-stock">
        <BackLink to="/acc/suppliers" historyBack>Back</BackLink>
        {loadError ? <Empty title={loadError} /> : (
          <div className="acc-loading">
            <Loader2 className="acc-spin" /> Loading purchase…
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={clsx("acc-page acc-add-stock", editing && "is-editing")}>
      {editing ? (
        <BackLink to={original?.supplier ? `/acc/suppliers/${original.supplier.id}` : "/acc/stock"} historyBack>
          {original?.supplier?.name || "Stock"}
        </BackLink>
      ) : (
        <BackLink to="/acc/stock" historyBack>Stock</BackLink>
      )}
      <div className="acc-stock-header">
        <div>
          <h1 className="acc-h1">{editing ? "Edit purchase" : "Add stock"}</h1>
          <p>
            {editing
              ? "Change pieces or cost, remove a product, or add more. Stock updates when you save."
              : oldStock
              ? "Old stock already in your shop: add products, no supplier or payment."
              : "Choose a supplier, add products, and record the payment."}
          </p>
        </div>
        <div className="acc-stock-header-total">
          <span>{oldStock ? "Stock value" : "Purchase total"}</span>
          <b>{inr(total)}</b>
          <small>{plural(pieces, "piece")}</small>
        </div>
      </div>

      <div className="acc-stock-workspace">
        <div className="acc-stock-main">
          <section className="acc-card acc-stock-step">
            <div className="acc-supplier-step-head">
              <StepTitle
                n={1}
                done={hasSupplier || oldStock}
                title="Supplier"
                hint={oldStock ? "Old stock: no supplier, nothing to pay" : "Who did this stock come from?"}
              />
              {/* Old stock already in the shop: no supplier card at all. */}
              {editing ? null : (
              <button
                type="button"
                role="switch"
                aria-checked={oldStock}
                className={clsx("acc-old-stock-switch", oldStock && "is-on")}
                onClick={() => setOldStock((on) => !on)}
              >
                <Archive aria-hidden />
                Old stock
                <span className={clsx("acc-mini-switch", oldStock && "is-on")} aria-hidden>
                  <i />
                </span>
              </button>
              )}
            </div>
            {editing ? (
              <div className="acc-edit-supplier">
                <b>{original?.supplier?.name || "Old stock (no supplier)"}</b>
                <small>{original?.supplier?.phone || (original?.supplier ? "" : "Not added to any supplier balance")}</small>
              </div>
            ) : !oldStock ? (
              <SupplierChooser
                suppliers={suppliers}
                mode={supplierMode}
                onMode={setSupplierMode}
                supplierId={supplierId}
                onPick={setSupplierId}
                draft={newSupplier}
                onDraft={setNewSupplier}
              />
            ) : null}
          </section>

          <section className="acc-card acc-stock-step">
            <StepTitle n={2} done={enteredLines.length > 0} title="Products" hint="Enter stock quickly, one row at a time" />
            <BulkStockSheet products={products} categories={categories} lines={lines} onLines={setLines} />
          </section>
        </div>

        <aside className="acc-stock-payment">
          <section className="acc-card acc-pay-card">
            <StepTitle
              n={3}
              done={total > 0}
              title={editing ? "Bill details" : oldStock ? "Summary" : "Payment"}
              hint={editing ? "Payments stay as they are (see the supplier page)" : oldStock ? "Old stock: nothing to pay" : "Record what you paid the supplier"}
            />
            <div className="acc-stock-summary">
              <span>
                <small>Items</small>
                <b>{enteredLines.length}</b>
              </span>
              <span>
                <small>Pieces</small>
                <b>{pieces}</b>
              </span>
              <span className="is-total">
                <small>Total</small>
                <b>{inr(total)}</b>
              </span>
            </div>
            {editing ? (
              <div className="acc-edit-bill">
                <label>
                  <span>Bill no.</span>
                  <input value={billNo} onChange={(e) => setBillNo(e.target.value)} placeholder="Optional" maxLength={40} />
                </label>
                <label>
                  <span>Date</span>
                  <input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
                </label>
              </div>
            ) : null}
            {!oldStock ? (
              <TransportField amount={transport} charge={transportCharge} inBill={transportInBill} goodsTotal={goodsTotal} onChange={changeTransport} />
            ) : null}
            {!oldStock && !editing ? (
            <div className="acc-payment-options is-stock">
              <StockPaymentOption
                label="Pay later"
                hint="Keep the full amount due"
                tone="due"
                checked={!paidNow}
                onSelect={() => setPaid("")}
              />
              <StockPaymentOption
                label="Cash"
                hint="Paid from the cash counter"
                tone="cash"
                checked={paidNow > 0 && method === "CASH"}
                onSelect={() => choosePayment("CASH")}
                amount={paid}
                total={total}
                onAmount={setPaid}
              />
              <StockPaymentOption
                label="UPI"
                hint="Paid using a UPI app"
                tone="online"
                checked={paidNow > 0 && method === "UPI"}
                onSelect={() => choosePayment("UPI")}
                amount={paid}
                total={total}
                onAmount={setPaid}
              />
            </div>
            ) : null}
            {!oldStock && !editing ? (
              <div className={clsx("acc-prev-due", prevOn && "is-on")}>
                <label className="acc-prev-due-head">
                  <input type="checkbox" checked={prevOn} onChange={(e) => setPrevOn(e.target.checked)} />
                  <span>
                    <b>Add previous pending amount</b>
                    <small>Old due to this supplier</small>
                  </span>
                </label>
                {prevOn ? (
                  <div className="acc-payment-amount">
                    <span>Previous pending amount</span>
                    <label>
                      <b>₹</b>
                      <input
                        data-prev-due
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={prevDue}
                        onChange={(e) => setPrevDue(e.target.value)}
                        placeholder="e.g. 15000"
                        aria-label="Previous pending amount"
                      />
                    </label>
                  </div>
                ) : null}
              </div>
            ) : null}
            {editing ? (
              original && Math.abs(total - original.total) >= 0.5 ? (
                <div className={clsx("acc-payment-result", total > original.total ? "is-due" : "is-paid")}>
                  <span>
                    {total > original.total ? "Supplier balance goes up" : "Supplier balance goes down"}
                    <small className="acc-prev-due-split">Was {inr(original.total)}</small>
                  </span>
                  <b>{total > original.total ? "+" : "−"}{inr(Math.abs(total - original.total))}</b>
                </div>
              ) : null
            ) : oldStock ? (
              <p className="acc-hint">Not added to any supplier's balance. Stock value counts it.</p>
            ) : total > 0 || previousDue > 0 ? (
              <div className={clsx("acc-payment-result", total - paidNow + previousDue > 0 ? "is-due" : "is-paid")}>
                <span>
                  {total - paidNow + previousDue > 0 ? "Amount due to supplier" : "Fully paid"}
                  {previousDue > 0 ? (
                    <small className="acc-prev-due-split">
                      This purchase {inr(Math.max(total - paidNow, 0))} + previous {inr(previousDue)}
                    </small>
                  ) : null}
                </span>
                <b>{inr(Math.max(total - paidNow, 0) + previousDue)}</b>
              </div>
            ) : null}
            {godown && !editing ? (
            <button
              type="button"
              className={clsx("acc-godown-toggle", toGodown && "is-on")}
              onClick={() => setToGodown((v) => !v)}
              aria-pressed={toGodown}
            >
              <span className="acc-godown-box">{toGodown ? <Check /> : null}</span>
              <span>
                <strong>Add to godown</strong>
                <small>{toGodown ? "These pieces go to the godown, not the shop" : "Untick: pieces go to the shop"}</small>
              </span>
            </button>
            ) : null}
            <button type="button" className="acc-btn is-primary is-big is-block" onClick={() => void save()} disabled={busy || !enteredLines.length}>
              {busy ? <Loader2 className="acc-spin" /> : <Check />} {editing ? "Update purchase" : `Save stock${toGodown ? " to godown" : ""}`} · {inr(total)}
              <kbd className="acc-kbd-hint">Ctrl S</kbd>
            </button>
          </section>
        </aside>
      </div>
    </div>
  );
}

const STOCK_SHEET_COLUMNS = 7;

function BulkStockSheet({
  products,
  categories,
  lines,
  onLines,
}: {
  products: AccProduct[];
  categories: AccCategory[];
  lines: InLine[];
  onLines: React.Dispatch<React.SetStateAction<InLine[]>>;
}) {
  const [suggestions, setSuggestions] = useState<{ row: number; kind: "brand" | "product" } | null>(null);
  /** Suggestion picked with ↑ ↓ (−1 = none yet). */
  const [hi, setHi] = useState(-1);
  useEffect(() => setHi(-1), [suggestions?.row, suggestions?.kind]);

  /** ↑ ↓ move through an open suggestion list, Esc closes it. Returns true when handled. */
  function listKeys(event: ReactKeyboardEvent, count: number) {
    if (!count) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setHi((cur) => (event.key === "ArrowDown" ? (cur + 1) % count : cur <= 0 ? count - 1 : cur - 1));
      return true;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setSuggestions(null);
      return true;
    }
    return false;
  }
  const [categoryRow, setCategoryRow] = useState<number | null>(null);
  const [deleteLineKey, setDeleteLineKey] = useState<string | null>(null);
  const categoryPickerRef = useRef<HTMLDivElement>(null);
  const brands = useMemo(
    () => [...new Set(["Local", ...products.map((product) => product.brand.trim()).filter(Boolean)])].sort((a, b) => a.localeCompare(b)),
    [products],
  );

  useEffect(() => {
    if (categoryRow === null) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!categoryPickerRef.current?.contains(event.target as Node)) setCategoryRow(null);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [categoryRow]);

  function draftFor(line: InLine) {
    if (line.draft) return line.draft;
    return {
      categoryId: line.product?.categoryId || "",
      categoryName: line.product?.categoryName || "",
      name: line.product?.name || "",
      brand: line.product?.brand || "",
    };
  }

  function changeLine(rowIndex: number, change: (line: InLine) => InLine, addTrailingRow = false) {
    onLines((current) => {
      const next = current.map((line, index) => (index === rowIndex ? change(line) : line));
      if (addTrailingRow && rowIndex === next.length - 1) next.push(emptyStockSheetLine());
      return next;
    });
  }

  function changeDraft(rowIndex: number, patch: Partial<NonNullable<InLine["draft"]>>, addTrailingRow = false) {
    changeLine(
      rowIndex,
      (line) => ({ ...line, product: null, draft: { ...draftFor(line), ...patch } }),
      addTrailingRow,
    );
  }

  function chooseProduct(rowIndex: number, product: AccProduct) {
    onLines((current) => {
      if (current.some((line, index) => index !== rowIndex && line.product?.id === product.id)) {
        toast(`${product.name} is already in the sheet`);
        return current;
      }
      const currentLine = current[rowIndex];
      return current.map((line, index) =>
        index === rowIndex
          ? {
              ...productStockSheetLine(product),
              key: currentLine.key,
              qty: currentLine.qty,
              cost: currentLine.cost,
            }
          : line,
      );
    });
    setSuggestions(null);
    setCategoryRow(null);
    requestAnimationFrame(() => focusCell(rowIndex, 3));
  }

  function removeLine(key: string) {
    onLines((current) => {
      const remaining = current.filter((line) => line.key !== key);
      return remaining.length ? remaining : [emptyStockSheetLine()];
    });
    setSuggestions(null);
    setCategoryRow(null);
    setDeleteLineKey(null);
  }

  function focusCell(rowIndex: number, columnIndex: number) {
    let nextRow = rowIndex;
    let nextColumn = columnIndex;
    if (nextColumn >= STOCK_SHEET_COLUMNS) {
      nextRow += 1;
      nextColumn = 0;
      if (nextRow >= lines.length) onLines((current) => [...current, emptyStockSheetLine()]);
    }
    requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(`[data-stock-cell="${nextRow}-${nextColumn}"]`);
      if ((target instanceof HTMLSelectElement || target instanceof HTMLButtonElement) && target.disabled) {
        focusCell(nextRow, nextColumn + 1);
        return;
      }
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    });
  }

  return (
    <div className="acc-bulk-stock">
      <div className="acc-bulk-stock-note">
        <span>Type a product and select a suggestion. If no match exists, it will be saved as a new product.</span>
        <b>{lines.filter(isStockSheetLineActive).length} filled</b>
      </div>
      <div className="acc-stock-sheet-scroll">
        <div className="acc-stock-sheet">
          <div className="acc-stock-sheet-head" aria-hidden>
            <span>Brand</span>
            <span>Product name *</span>
            <span>Category *</span>
            <span>Qty *</span>
            <span>Cost / pc ₹</span>
            <span>Selling ₹</span>
            <span>Wholesale ₹</span>
            <span className="is-amount">Amount</span>
          </div>
          {lines.map((line, rowIndex) => {
            const draft = draftFor(line);
            const brandQuery = draft.brand.trim().toLowerCase();
            const brandMatches = brands.filter((brand) => textMatch(brand, brandQuery) && brand.toLowerCase() !== brandQuery).slice(0, 6);
            const productQuery = (line.product?.name || draft.name).trim().toLowerCase();
            const productMatches = productQuery
              ? products
                  .filter((product) => textMatch(`${product.brand} ${product.name} ${product.model}`, productQuery))
                  .sort((a, b) => Number(b.brand.toLowerCase() === brandQuery) - Number(a.brand.toLowerCase() === brandQuery))
                  .slice(0, 7)
              : [];
            return (
              <div className="acc-stock-sheet-row" key={line.key}>
                <div className={clsx("acc-stock-sheet-cell", suggestions?.row === rowIndex && suggestions.kind === "brand" && "is-open")}>
                  <input
                    data-stock-cell={`${rowIndex}-0`}
                    value={draft.brand}
                    placeholder="Local"
                    autoComplete="off"
                    onFocus={(event) => {
                      event.currentTarget.select();
                      setSuggestions({ row: rowIndex, kind: "brand" });
                    }}
                    onChange={(event) => {
                      setHi(-1);
                      changeDraft(rowIndex, { brand: event.target.value }, true);
                      setSuggestions({ row: rowIndex, kind: "brand" });
                    }}
                    onBlur={() => setSuggestions(null)}
                    onKeyDown={(event) => {
                      const open = suggestions?.row === rowIndex && suggestions.kind === "brand" ? brandMatches.length : 0;
                      if (listKeys(event, open)) return;
                      if (event.key === "Enter") {
                        event.preventDefault();
                        if (open && hi >= 0 && brandMatches[hi]) changeDraft(rowIndex, { brand: brandMatches[hi] }, true);
                        setSuggestions(null);
                        focusCell(rowIndex, 1);
                      }
                    }}
                    onClick={() => setSuggestions({ row: rowIndex, kind: "brand" })}
                    aria-label={`Row ${rowIndex + 1} brand`}
                  />
                  {suggestions?.row === rowIndex && suggestions.kind === "brand" && brandMatches.length ? (
                    <ul className="acc-sheet-suggestions">
                      {brandMatches.map((brand, i) => (
                        <li key={brand}>
                          <button
                            type="button"
                            tabIndex={-1}
                            className={clsx(hi === i && "is-active")}
                            ref={hi === i ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                            onPointerDown={(event) => {
                              event.preventDefault();
                              changeDraft(rowIndex, { brand }, true);
                              setSuggestions(null);
                              focusCell(rowIndex, 1);
                            }}
                          >
                            {brand}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div className={clsx("acc-stock-sheet-cell is-product", suggestions?.row === rowIndex && suggestions.kind === "product" && "is-open")}>
                  <input
                    data-stock-cell={`${rowIndex}-1`}
                    value={line.product?.name || draft.name}
                    placeholder="Type product name"
                    autoComplete="off"
                    onChange={(event) => {
                      setHi(-1);
                      changeDraft(rowIndex, { name: event.target.value }, true);
                      setSuggestions({ row: rowIndex, kind: "product" });
                    }}
                    onFocus={() => productQuery && setSuggestions({ row: rowIndex, kind: "product" })}
                    onBlur={() => setSuggestions(null)}
                    onKeyDown={(event) => {
                      const open = suggestions?.row === rowIndex && suggestions.kind === "product" ? productMatches.length : 0;
                      if (listKeys(event, open)) return;
                      if (event.key === "Enter") {
                        event.preventDefault();
                        if (open) chooseProduct(rowIndex, productMatches[hi >= 0 ? hi : 0]);
                        else focusCell(rowIndex, 2);
                      }
                    }}
                    aria-label={`Row ${rowIndex + 1} product name`}
                  />
                  {line.product ? <small className="acc-sheet-status is-existing">Existing · {line.product.stockQty} in stock</small> : draft.name.trim() ? <small className="acc-sheet-status">New product</small> : null}
                  {suggestions?.row === rowIndex && suggestions.kind === "product" && productMatches.length ? (
                    <ul className="acc-sheet-suggestions">
                      {productMatches.map((product, i) => (
                        <li key={product.id}>
                          <button
                            type="button"
                            tabIndex={-1}
                            className={clsx(hi === i && "is-active")}
                            ref={hi === i ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                            onPointerDown={(event) => { event.preventDefault(); chooseProduct(rowIndex, product); }}>
                            <span><b>{product.name}</b><small>{product.brand || "Local"} · {product.categoryName}</small></span>
                            <StockBadge qty={product.stockQty} low={product.lowStockAt} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div
                  ref={categoryRow === rowIndex ? categoryPickerRef : undefined}
                  className={clsx("acc-stock-sheet-cell is-category", categoryRow === rowIndex && "is-open")}
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setCategoryRow(null);
                  }}
                >
                  <button
                    type="button"
                    className="acc-stock-category-trigger"
                    data-stock-cell={`${rowIndex}-2`}
                    disabled={Boolean(line.product)}
                    aria-expanded={categoryRow === rowIndex}
                    aria-haspopup="listbox"
                    onClick={() => {
                      setSuggestions(null);
                      setCategoryRow((current) => (current === rowIndex ? null : rowIndex));
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setCategoryRow(null);
                    }}
                    aria-label={`Row ${rowIndex + 1} category`}
                  >
                    <span>{line.product?.categoryName || draft.categoryName || "Choose category"}</span>
                    <ChevronDown aria-hidden />
                  </button>
                  {categoryRow === rowIndex ? (
                    <ul className="acc-sheet-suggestions acc-stock-category-menu" role="listbox" aria-label="Categories">
                      {categories.map((category) => {
                        const selected = category.id === draft.categoryId;
                        return (
                          <li key={category.id}>
                            <button
                              type="button"
                              role="option"
                              aria-selected={selected}
                              onClick={() => {
                                changeDraft(rowIndex, { categoryId: category.id, categoryName: category.name });
                                setCategoryRow(null);
                                focusCell(rowIndex, 3);
                              }}
                            >
                              <CategoryIcon icon={category.icon} variant="3d" size="xs" />
                              <span>{category.name}</span>
                              {selected ? <Check className="acc-stock-category-check" aria-hidden /> : null}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </div>
                {[
                  { value: line.qty, patch: "qty" as const, type: "numeric" as const, placeholder: "0" },
                  { value: line.cost, patch: "cost" as const, type: "decimal" as const, placeholder: "0" },
                  {
                    value: line.sell,
                    patch: "sell" as const,
                    type: "decimal" as const,
                    // Blank keeps the product's current price; show it.
                    placeholder: line.product?.sellingPrice ? String(line.product.sellingPrice) : "0",
                  },
                ].map((field, fieldIndex) => {
                  const columnIndex = fieldIndex + 3;
                  return (
                    <div className="acc-stock-sheet-cell is-number" key={field.patch}>
                      <input
                        data-stock-cell={`${rowIndex}-${columnIndex}`}
                        type="number"
                        inputMode={field.type}
                        min="0"
                        value={field.value}
                        placeholder={field.placeholder}
                        onChange={(event) => changeLine(rowIndex, (current) => ({ ...current, [field.patch]: event.target.value }), true)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            focusCell(rowIndex, columnIndex + 1);
                          }
                        }}
                        aria-label={`Row ${rowIndex + 1} ${field.patch}`}
                      />
                    </div>
                  );
                })}
                <div className="acc-stock-sheet-cell is-number">
                  <input
                    data-stock-cell={`${rowIndex}-6`}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    value={line.wholesale}
                    placeholder={line.product?.wholesalePrice ? String(line.product.wholesalePrice) : "0"}
                    onChange={(event) => changeLine(rowIndex, (current) => ({ ...current, wholesale: event.target.value }), true)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        focusCell(rowIndex, 7);
                      }
                    }}
                    aria-label={`Row ${rowIndex + 1} wholesale price`}
                  />
                </div>
                <div className="acc-stock-sheet-action">
                  <b className={clsx(lineAmount(line) > 0 && "has-amount")}>{lineAmount(line) ? inr(lineAmount(line)) : "—"}</b>
                  <button
                    type="button"
                    aria-label={`Delete row ${rowIndex + 1}`}
                    onClick={() => {
                      if (isStockSheetLineActive(line)) setDeleteLineKey(line.key);
                      else removeLine(line.key);
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <button type="button" className="acc-btn is-ghost acc-sheet-add-rows" onClick={() => onLines((current) => [...current, ...Array.from({ length: 5 }, emptyStockSheetLine)])}>
        <Plus /> Add 5 rows
      </button>
      <Sheet
        open={Boolean(deleteLineKey)}
        onClose={() => setDeleteLineKey(null)}
        title="Delete this row?"
        subtitle="This row has information entered in it."
      >
        <div className="acc-confirm-actions">
          <button type="button" className="acc-btn is-ghost" onClick={() => setDeleteLineKey(null)}>
            Keep row
          </button>
          <button type="button" className="acc-btn is-danger" onClick={() => deleteLineKey && removeLine(deleteLineKey)}>
            <Trash2 /> Delete row
          </button>
        </div>
      </Sheet>
    </div>
  );
}

/** Freight on this lot, and who it was paid to: that decides if the supplier is owed it. */
function TransportField({
  amount,
  charge,
  inBill,
  goodsTotal,
  onChange,
}: {
  amount: string;
  charge: number;
  inBill: boolean;
  goodsTotal: number;
  onChange: (amount: string, inBill: boolean) => void;
}) {
  return (
    <div className={clsx("acc-stock-transport", charge > 0 && "is-on")}>
      <label>
        <Truck aria-hidden />
        <span>
          <b>Transport charges</b>
          <small>Optional</small>
        </span>
        <div className="acc-money-input">
          <b>₹</b>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={amount}
            onChange={(e) => onChange(e.target.value, inBill)}
            onFocus={(e) => e.currentTarget.select()}
            placeholder="0"
            aria-label="Transport charges"
          />
        </div>
      </label>
      {charge > 0 ? (
        <>
          <Segmented
            value={inBill ? "BILL" : "OWN"}
            onChange={(v) => onChange(amount, v === "BILL")}
            options={[
              { value: "BILL", label: "In supplier bill" },
              { value: "OWN", label: "Paid to transporter" },
            ]}
          />
          <p>
            {inBill
              ? `Products ${inr(goodsTotal)} + transport ${inr(charge)}`
              : `${inr(charge)} is saved here but not added to the supplier's due.`}
          </p>
        </>
      ) : null}
    </div>
  );
}

function StockPaymentOption({
  label,
  hint,
  tone,
  checked,
  onSelect,
  amount,
  total,
  onAmount,
}: {
  label: string;
  hint: string;
  tone: "cash" | "online" | "due";
  checked: boolean;
  onSelect: () => void;
  amount?: string;
  total?: number;
  onAmount?: (amount: string) => void;
}) {
  return (
    <div className={clsx("acc-payment-option", `is-${tone}`, checked && "is-on")}>
      <label>
        <input type="radio" name="stock-payment" checked={checked} onChange={onSelect} />
        <span>
          <b>{label}</b>
          <small>{hint}</small>
        </span>
      </label>
      {checked && onAmount ? (
        <div className="acc-payment-amount">
          <span>Amount paid now</span>
          <label>
            <b>₹</b>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              max={total}
              step="0.01"
              value={amount || ""}
              onChange={(event) => onAmount(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              placeholder="0"
              aria-label={`${label} amount`}
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}

function StepTitle({ n, done, title, hint }: { n: number; done: boolean; title: string; hint: string }) {
  return (
    <div className="acc-step-title">
      <i className={clsx(done && "is-done")}>{done ? <Check /> : n}</i>
      <span>
        <strong>{title}</strong>
        <small>{hint}</small>
      </span>
    </div>
  );
}
