import { whatsappLink } from "../lib/paymentThanks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { textMatch } from "../lib/textMatch";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import clsx from "clsx";
import { CalendarDays, Check, ClipboardCheck, Clock3, Eye, FileDown, Info, Loader2, Minus, Plus, ReceiptText, RotateCcw, Search, Share2, Trash2, WalletCards, X } from "lucide-react";
import { BackLink, SearchClearButton } from "../components/ui";
import { ApiError } from "../lib/api";
import {
  accApi,
  type AccCustomerInput,
  type AccCustomerRow,
  type AccGroup,
  type AccProduct,
  type AccSale,
} from "./accApi";
import { GroupPicker, useGroups } from "./AccGroups";
import { Sheet, StockBadge, completePhone, errorText, inr, newRef, plural, refreshCatalog, shortDate, toast, todayInput, useAccCatalog } from "./shared";
import { typedPhone } from "../lib/phone";

/**
 * Wholesale bill: a shop buys in bulk, usually on credit. Pick (or add) the
 * customer, add items with big quantities, take what they pay now, and the
 * rest goes to their dues. Items and payment details survive a reload, but
 * customer details always start blank when the page is opened again.
 */

type Line = {
  key: string;
  productId: string | null;
  name: string;
  qty: number;
  rate: number;
  stockQty: number | null;
  /** Phone model already on an edited bill (part of the name). */
  model?: string;
  /** This line only: Shop or Godown. Empty = the bill's "Sold from". */
  soldFrom?: "SHOP" | "GODOWN" | null;
};

type PayMode = "CREDIT" | "PAY";

type Draft = {
  customer: AccCustomerRow | null;
  customerInput: AccCustomerInput;
  lines: Line[];
  pay: PayMode;
  useCash: boolean;
  useOnline: boolean;
  cashPaid: string;
  onlinePaid: string;
  transportCharge: string;
  dueDate: string;
  note: string;
  /** "Custom date" on: the bill is dated billDate instead of today. */
  billDateOn?: boolean;
  billDate?: string;
  /** Sold from the shop or the godown (nothing picked by default). */
  soldFrom?: "SHOP" | "GODOWN" | null;
};

const DRAFT_KEY = "acc.wholesale.draft";
const EMPTY_CUSTOMER: AccCustomerInput = {
  name: "",
  phone: "",
  shopName: "",
  city: "",
  address: "",
  gstin: "",
  groupId: null,
  creditLimit: 0,
  note: "",
};
const EMPTY: Draft = {
  customer: null,
  customerInput: EMPTY_CUSTOMER,
  lines: [],
  pay: "CREDIT",
  useCash: false,
  useOnline: false,
  cashPaid: "",
  onlinePaid: "",
  transportCharge: "",
  dueDate: "",
  note: "",
};

function loadDraft(): Draft {
  try {
    // localStorage: the bill stays even after leaving the page or closing the app.
    const raw = localStorage.getItem(DRAFT_KEY) ?? sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return EMPTY;
    const saved = JSON.parse(raw) as Partial<Draft> & { paid?: string; method?: "CASH" | "ONLINE"; pay?: string };
    const legacyPaid = saved.paid || "";
    const legacyPay = saved.pay;
    return {
      ...EMPTY,
      ...saved,
      customer: saved.customer ?? null,
      customerInput: { ...EMPTY_CUSTOMER, ...(saved.customerInput || {}) },
      pay: legacyPay === "CREDIT" ? "CREDIT" : "PAY",
      useCash: saved.useCash ?? (Boolean(legacyPaid) && saved.method !== "ONLINE"),
      useOnline: saved.useOnline ?? (Boolean(legacyPaid) && saved.method === "ONLINE"),
      cashPaid: saved.cashPaid ?? (saved.method !== "ONLINE" ? legacyPaid : ""),
      onlinePaid: saved.onlinePaid ?? (saved.method === "ONLINE" ? legacyPaid : ""),
    };
  } catch {
    return EMPTY;
  }
}

/** Wholesale bill date as yyyy-mm-dd in India time. */
function istDay(iso: string) {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/** Edit an existing bill on the same screen (route /acc/sales/:id/edit). */
export function AccSaleEditPage() {
  const { id } = useParams();
  return id ? <AccWholesalePage key={id} editId={id} /> : null;
}

export function AccWholesalePage({ editId }: { editId?: string } = {}) {
  const { catalog } = useAccCatalog();
  const location = useLocation();
  const navigate = useNavigate();
  const editing = Boolean(editId);
  const [draft, setDraft] = useState<Draft>(() => (editId ? EMPTY : loadDraft()));
  /** The bill being edited, as it was saved. */
  const [original, setOriginal] = useState<AccSale | null>(null);
  const [editError, setEditError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<AccSale | null>(null);
  // Bill link for WhatsApp, fetched when the "bill saved" screen opens so
  // Share can open the chat straight from the tap.
  const [savedLink, setSavedLink] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!saved) return;
    let live = true;
    accApi
      .saleLink(saved.id)
      .then(({ data }) => live && setSavedLink({ id: saved.id, url: data.url }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [saved]);
  const [savedAction, setSavedAction] = useState<"download" | "share" | null>(null);
  const [itemQuery, setItemQuery] = useState("");
  /** Item search: option picked with ↑ ↓ (results, then "Add to stock" last). */
  const [itemHi, setItemHi] = useState(-1);
  /** "Add … to stock" from the item search: the name typed. */
  const [quickStock, setQuickStock] = useState<string | null>(null);
  const refId = useRef(newRef());
  const customerInput = useRef<HTMLInputElement>(null);
  const itemSearchInput = useRef<HTMLInputElement>(null);
  const lineElements = useRef(new Map<string, HTMLLIElement>());
  const pendingLineFocus = useRef<string | null>(null);

  useEffect(() => {
    if (editId) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      /* ignore */
    }
  }, [draft, editId]);

  // Edit: fill the screen from the saved bill once the stock list is in.
  useEffect(() => {
    if (!editId || !catalog || original) return;
    let alive = true;
    (async () => {
      try {
        const { data: sale } = await accApi.getSale(editId);
        const { data: customer } = sale.customerId ? await accApi.customer(sale.customerId) : { data: null };
        if (!alive) return;
        if (sale.voidedAt || sale.isOpening || sale.kind !== "WHOLESALE") {
          setEditError(sale.voidedAt ? "A cancelled bill can't be edited." : "This bill can't be edited here.");
          return;
        }
        const stockOf = new Map(catalog.products.map((p) => [p.id, p.stockQty]));
        const paidNow = sale.cashAmount + sale.onlineAmount;
        setOriginal(sale);
        setDraft({
          customer,
          customerInput: customer
            ? {
                name: customer.name,
                phone: customer.phone,
                shopName: customer.shopName,
                city: customer.city,
                address: customer.address,
                gstin: customer.gstin,
                groupId: customer.groupId,
                creditLimit: customer.creditLimit,
                note: customer.note,
              }
            : EMPTY_CUSTOMER,
          lines: sale.items.map((item) => ({
            key: newRef(),
            productId: item.productId,
            name: item.name,
            model: item.model || undefined,
            // Only keep a line's own choice when it differs from the bill's.
            soldFrom: item.soldFrom && item.soldFrom !== sale.soldFrom ? item.soldFrom : undefined,
            qty: item.qty,
            rate: item.rate,
            // Pieces on this bill are already out of stock: they count as available here.
            stockQty: item.productId && stockOf.has(item.productId) ? (stockOf.get(item.productId) || 0) + item.qty : null,
          })),
          pay: paidNow > 0 ? "PAY" : "CREDIT",
          useCash: sale.cashAmount > 0,
          useOnline: sale.onlineAmount > 0,
          cashPaid: sale.cashAmount ? String(sale.cashAmount) : "",
          onlinePaid: sale.onlineAmount ? String(sale.onlineAmount) : "",
          transportCharge: sale.transportCharge ? String(sale.transportCharge) : "",
          dueDate: sale.dueDate ? istDay(sale.dueDate) : "",
          note: sale.note,
          // Editing: the bill's own date, shown and changeable.
          billDateOn: true,
          billDate: istDay(sale.saleDate),
          soldFrom: sale.soldFrom ?? null,
        });
      } catch (error) {
        if (alive) setEditError(errorText(error));
      }
    })();
    return () => {
      alive = false;
    };
  }, [editId, catalog, original]);

  useEffect(() => {
    const key = pendingLineFocus.current;
    if (!key) return;
    pendingLineFocus.current = null;
    const frame = window.requestAnimationFrame(() => {
      const line = lineElements.current.get(key);
      if (!line) return;
      line.scrollIntoView({ behavior: "smooth", block: "center" });
      const rateInput = line.querySelector<HTMLInputElement>("input[data-line-rate]");
      const quantityInput = line.querySelector<HTMLInputElement>("input[data-line-quantity]");
      const input = rateInput && !rateInput.value ? rateInput : quantityInput;
      input?.focus({ preventScroll: true });
      input?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [draft.lines]);

  // "New bill" from a customer page preselects them.
  useEffect(() => {
    const id = (location.state as { customerId?: string } | null)?.customerId;
    if (!id || editId) return;
    accApi
      .customers({ limit: 1000 })
      .then(({ data }) => {
        const found = data.find((c) => c.id === id);
        if (found) void useExistingCustomer(found);
      })
      .catch(() => undefined);
    navigate(location.pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const products = catalog?.products ?? [];
  const tokens = itemQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = useMemo(() => {
    if (!tokens.length) return [];
    // Pieces already on an edited bill count as in stock for it.
    const held = (id: string) => original?.items.filter((i) => i.productId === id).reduce((a, i) => a + i.qty, 0) || 0;
    return products
      .filter((p) => p.stockQty + held(p.id) > 0)
      .filter((p) => {
        const hay = `${p.name} ${p.type} ${p.brand} ${p.model} ${p.categoryName} ${p.barcode || ""}`.toLowerCase();
        return textMatch(hay, tokens.join(" "));
      })
      .slice(0, 12);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, itemQuery, original]);

  function addProduct(p: AccProduct) {
    // The same item picked again gets its own line (e.g. 10 pcs at ₹60 and 5 at ₹70),
    // never added into the earlier line.
    const lineKey = newRef();
    pendingLineFocus.current = lineKey;
    setDraft((d) => {
      return {
        ...d,
        lines: [
          ...d.lines,
          {
            key: lineKey,
            productId: p.id,
            name: p.name,
            qty: 1,
            rate: p.wholesalePrice || p.sellingPrice,
            // On an edited bill, pieces it already holds count as available.
            stockQty:
              p.stockQty + (original?.items.filter((i) => i.productId === p.id).reduce((a, i) => a + i.qty, 0) || 0),
          },
        ],
      };
    });
    setItemQuery("");
  }

  function updateLine(key: string, patch: Partial<Line>) {
    set({ lines: draft.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) });
  }

  const itemsTotal = Math.round(draft.lines.reduce((a, l) => a + l.qty * l.rate, 0) * 100) / 100;
  const transportCharge = Math.max(Math.round((Number(draft.transportCharge) || 0) * 100) / 100, 0);
  // Older bills may carry a discount; editing keeps it.
  const discount = Math.min(original?.discount || 0, itemsTotal);
  const total = Math.round((itemsTotal - discount + transportCharge) * 100) / 100;
  const cashPaid = draft.pay === "PAY" && draft.useCash ? Math.max(Number(draft.cashPaid) || 0, 0) : 0;
  const onlinePaid = draft.pay === "PAY" && draft.useOnline ? Math.max(Number(draft.onlinePaid) || 0, 0) : 0;
  const paid = Math.min(cashPaid + onlinePaid, total);
  const due = Math.round((total - paid) * 100) / 100;
  const needsDueDate = due > 0;
  const pieces = draft.lines.reduce((a, l) => a + l.qty, 0);
  const sameCustomer = Boolean(original && draft.customer && draft.customer.id === original.customerId);
  const newBalance = (draft.customer?.balance || 0) + due - (sameCustomer ? original!.dueAmount : 0);
  const overLimit = draft.customer && draft.customer.creditLimit > 0 && newBalance > draft.customer.creditLimit;

  const useExistingCustomer = useCallback(async (customer: AccCustomerRow | null) => {
    if (!customer) {
      setDraft((current) =>
        current.customer
          ? {
              ...current,
              customer: null,
              customerInput: { ...EMPTY_CUSTOMER, phone: current.customerInput.phone },
            }
          : current,
      );
      return;
    }
    try {
      const { data } = await accApi.customer(customer.id);
      setDraft((current) => {
        if (completePhone(current.customerInput.phone) !== customer.phone) return current;
        return {
          ...current,
          customer,
          customerInput: {
            name: data.name,
            phone: data.phone,
            shopName: data.shopName,
            city: data.city,
            address: data.address,
            gstin: data.gstin,
            groupId: data.groupId,
            creditLimit: data.creditLimit,
            note: data.note,
          },
        };
      });
    } catch {
      setDraft((current) => ({ ...current, customer }));
    }
  }, []);

  function setFullCredit(checked: boolean) {
    if (checked) {
      set({ pay: "CREDIT", useCash: false, useOnline: false, cashPaid: "", onlinePaid: "" });
    } else {
      set({ pay: "PAY" });
    }
  }

  function togglePayment(mode: "CASH" | "ONLINE", checked: boolean) {
    if (!checked) {
      set(mode === "CASH" ? { useCash: false, cashPaid: "" } : { useOnline: false, onlinePaid: "" });
      return;
    }
    const otherPaid = mode === "CASH" ? onlinePaid : cashPaid;
    const amount = String(Math.max(Math.round((total - otherPaid) * 100) / 100, 0) || "");
    set(
      mode === "CASH"
        ? { pay: "PAY", useCash: true, cashPaid: amount }
        : { pay: "PAY", useOnline: true, onlinePaid: amount },
    );
  }

  const groups = useGroups();
  // Laptop: Ctrl+S / ⌘S saves the bill from anywhere on the page.
  const saveRef = useRef<(allowOutOfStock?: boolean, quick?: boolean) => Promise<void>>(async () => undefined);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault(); // not the browser's "Save page"
        (document.activeElement as HTMLElement | null)?.blur?.();
        void saveRef.current(false, true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function save(allowOutOfStock = false, quick = false) {
    if (busy) return;
    if (!completePhone(draft.customerInput.phone)) {
      toast("Enter the customer's 10-digit mobile number", { tone: "error" });
      window.scrollTo({ top: 0, behavior: "smooth" });
      customerInput.current?.focus({ preventScroll: true });
      return;
    }
    if ((draft.customerInput.shopName || "").trim().length < 2) {
      toast("Enter the shop name", { tone: "error" });
      return;
    }
    if (draft.customerInput.name.trim().length < 2) {
      toast("Enter the customer name", { tone: "error" });
      return;
    }
    if (!draft.lines.length) {
      toast("Add at least one item", { tone: "error" });
      return;
    }
    if (draft.lines.some((l) => l.rate <= 0)) {
      toast("Every item needs a rate", { tone: "error" });
      return;
    }
    if (draft.pay === "PAY" && !draft.useCash && !draft.useOnline) {
      toast("Choose Cash, Online, or Full credit", { tone: "error" });
      return;
    }
    if (!draft.soldFrom) {
      toast("Choose where it was sold from: Shop or Godown", { tone: "error" });
      const box = document.querySelector<HTMLElement>(".acc-soldfrom");
      box?.scrollIntoView({ behavior: "smooth", block: "center" });
      box?.classList.remove("is-missing");
      void box?.offsetWidth; // restart the shake
      box?.classList.add("is-missing");
      box?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
      return;
    }
    if (cashPaid + onlinePaid > total) {
      toast("Payment is more than the bill total", { tone: "error" });
      return;
    }
    // Ctrl+S with a due but no date: the next collection day of the customer's
    // main group (Settings › Customer groups › Day), else 7 days.
    const dueDate = draft.dueDate || (quick && needsDueDate ? quickDueDate(groups, draft.customerInput.groupId) : "");
    if (needsDueDate && !dueDate) {
      toast("Add the due date for the pending amount", { tone: "error" });
      return;
    }
    if (quick && needsDueDate && !draft.dueDate) {
      set({ dueDate });
      toast(`Due date set to ${shortDate(dueDate)}`);
    }
    setBusy(true);
    try {
      const body = {
        kind: "WHOLESALE" as const,
        customer: draft.customerInput,
        items: draft.lines.map((l) =>
          l.productId
            ? { productId: l.productId, model: l.model, soldFrom: l.soldFrom ?? draft.soldFrom ?? null, qty: l.qty, rate: l.rate }
            : { name: l.name, qty: l.qty, rate: l.rate },
        ),
        discount,
        transportCharge,
        cashAmount: cashPaid,
        onlineAmount: onlinePaid,
        dueDate: due > 0 ? dueDate : undefined,
        note: draft.note,
        allowOutOfStock,
        ...(draft.billDateOn && draft.billDate ? { billDate: draft.billDate } : {}),
        soldFrom: draft.soldFrom ?? null,
      };
      if (editId) {
        await accApi.updateSale(editId, body);
        toast("Bill updated", { tone: "success" });
        void refreshCatalog();
        navigate(`/acc/sales/${editId}`, { replace: true });
        return;
      }
      const { data } = await accApi.createSale({ ...body, clientRef: refId.current });
      setSaved(data);
      setDraft(EMPTY);
      refId.current = newRef();
      void refreshCatalog();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && !allowOutOfStock) {
        if (window.confirm(`${err.message}. Save the bill anyway? (stock will go below zero)`)) {
          setBusy(false);
          await save(true);
          return;
        }
      } else {
        toast(errorText(err), { tone: "error" });
      }
    } finally {
      setBusy(false);
    }
  }

  async function shareSavedBill(sale: AccSale) {
    if (savedAction) return;
    const paidAmount = sale.cashAmount + sale.onlineAmount;
    const message = (url: string) =>
      [
        `Thank you ${sale.customerName} for purchasing with us!`,
        "",
        `Bill ${sale.number} · ${shortDate(sale.saleDate)}`,
        ...sale.items.map((i) => `${i.qty} × ${i.name} @ ${i.rate}`),
        sale.discount > 0 ? `Discount: ₹${sale.discount}` : null,
        sale.transportCharge > 0 ? `Transport: ₹${sale.transportCharge}` : null,
        `Total: ₹${sale.total}`,
        `Paid: ₹${paidAmount}`,
        sale.dueAmount > 0 ? `Due: ₹${sale.dueAmount}${sale.dueDate ? ` by ${shortDate(sale.dueDate)}` : ""}` : null,
        "",
        "View / download your bill:",
        url,
        "",
        "We appreciate your business.",
        "– Babu Mobile Accessories",
      ]
        .filter((line) => line !== null)
        .join("\n");
    // Link ready: open the chat right from the tap (no pop-up blocking).
    if (savedLink?.id === sale.id) {
      window.open(whatsappLink(sale.customerPhone, message(savedLink.url)), "_blank", "noopener,noreferrer");
      return;
    }
    setSavedAction("share");
    try {
      const { data } = await accApi.saleLink(sale.id);
      setSavedLink({ id: sale.id, url: data.url });
      window.location.href = whatsappLink(sale.customerPhone, message(data.url));
    } catch (error) {
      toast(errorText(error), { tone: "error" });
    } finally {
      setSavedAction(null);
    }
  }

  async function downloadSavedBill(sale: AccSale) {
    if (savedAction) return;
    setSavedAction("download");
    try {
      await accApi.pdf.bill(sale.id);
    } catch (error) {
      toast(errorText(error), { tone: "error" });
    } finally {
      setSavedAction(null);
    }
  }

  // Ctrl+S: the latest save; nothing while the "bill saved" screen is open.
  saveRef.current = saved ? async () => undefined : save;

  if (editId && !original) {
    return (
      <div className="acc-page">
        <BackLink to={`/acc/sales/${editId}`} historyBack>Bill</BackLink>
        {editError ? (
          <p className="acc-hint is-red">{editError}</p>
        ) : (
          <div className="acc-loading">
            <Loader2 className="acc-spin" /> Loading bill…
          </div>
        )}
      </div>
    );
  }

  const hasDraft = Boolean(
    draft.lines.length ||
      draft.customer ||
      draft.customerInput.phone ||
      draft.customerInput.name ||
      draft.customerInput.shopName ||
      draft.note ||
      draft.transportCharge ||
      draft.cashPaid ||
      draft.onlinePaid,
  );

  return (
    <div className="acc-page">
      {editing ? <BackLink to={`/acc/sales/${editId}`} historyBack>Bill</BackLink> : null}
      <div className="acc-title-row">
        <h1>{editing ? `Edit bill ${original?.number || ""}` : "Wholesale bill"}</h1>
        {!editing ? (
          <button
            type="button"
            className="acc-reset-btn"
            disabled={!hasDraft}
            onClick={() => {
              if (window.confirm("Reset this bill? Everything typed (customer, items, payment) will be cleared.")) setDraft(EMPTY);
            }}
          >
            <RotateCcw /> Reset
          </button>
        ) : null}
      </div>

      {/* Bill date: Custom date on a new bill; always shown when editing. */}
        <div className={clsx("acc-billdate", draft.billDateOn && "is-on")}>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(draft.billDateOn)}
            className="acc-billdate-toggle"
            // Editing a bill: the date box is always shown.
            onClick={() => !editing && set({ billDateOn: !draft.billDateOn, billDate: draft.billDate || todayInput() })}
          >
            <CalendarDays aria-hidden />
            <span>
              <b>{editing ? "Bill date" : "Custom date"}</b>
              <small>{draft.billDateOn && draft.billDate ? `Bill dated ${shortDate(draft.billDate)}` : "Bill is dated today"}</small>
            </span>
            {!editing ? (
              <span className={clsx("acc-mini-switch", draft.billDateOn && "is-on")} aria-hidden>
                <i />
              </span>
            ) : null}
          </button>
          {draft.billDateOn ? (
            <input
              type="date"
              className="acc-billdate-input"
              value={draft.billDate || todayInput()}
              max={todayInput()}
              onChange={(e) => set({ billDate: e.target.value })}
              onKeyDown={(e) => {
                // Enter: on to the next box (Shop name).
                if (e.key !== "Enter") return;
                e.preventDefault();
                document.querySelector<HTMLInputElement>(".acc-shop-field input, .acc-wholesale-page .acc-form input")?.focus();
              }}
              enterKeyHint="next"
              aria-label="Bill date"
            />
          ) : null}
        </div>


      <div className="acc-card acc-soldfrom-card">
        <span>Sold from *</span>
        <div className="acc-soldfrom" onClick={(e) => e.currentTarget.classList.remove("is-missing")}>
          {(
            [
              ["SHOP", "Shop"],
              ["GODOWN", "Godown"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={clsx(draft.soldFrom === k && "is-on", `is-${k.toLowerCase()}`)}
              onClick={() => {
                const next = draft.soldFrom === k ? null : k;
                const own = draft.lines.some((l) => l.soldFrom && l.soldFrom !== next);
                // Lines set on their own: ask before switching them too.
                if (next && own && window.confirm(`Take all items from the ${label.toLowerCase()}?`)) {
                  set({ soldFrom: next, lines: draft.lines.map((l) => ({ ...l, soldFrom: undefined })) });
                } else set({ soldFrom: next });
              }}
              aria-pressed={draft.soldFrom === k}
            >
              {draft.soldFrom === k ? <Check /> : null}
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Customer */}
      <CustomerChooser
        inputRef={customerInput}
        value={draft.customerInput}
        existing={
          // Editing: the old balance shown should not count this same bill.
          sameCustomer && draft.customer ? { ...draft.customer, balance: draft.customer.balance - original!.dueAmount } : draft.customer
        }
        onChange={(customerInput) => set({ customerInput })}
        onExistingFound={useExistingCustomer}
      />

      {/* Items */}
      <div className="acc-card acc-wholesale-items">
        <div className="acc-wholesale-items-head">
          <span>
            <h2>Add items</h2>
            <p>Search items in stock.</p>
          </span>
          {draft.lines.length ? <b>{plural(draft.lines.length, "item")} · {pieces} pcs</b> : null}
        </div>
        <div className="acc-dropdown-wrap">
          <label className="acc-search is-in-card acc-item-search">
            <Search aria-hidden />
            <input
              ref={itemSearchInput}
              type="search"
              value={itemQuery}
              onChange={(e) => {
                setItemQuery(e.target.value);
                setItemHi(-1);
              }}
              placeholder="Search product name, brand or model…"
              onKeyDown={(e) => {
                const count = tokens.length ? results.length + 1 : 0; // + "Add to stock"
                if ((e.key === "ArrowDown" || e.key === "ArrowUp") && count) {
                  e.preventDefault();
                  setItemHi((cur) => (e.key === "ArrowDown" ? (cur + 1) % count : cur <= 0 ? count - 1 : cur - 1));
                  return;
                }
                if (e.key === "Escape" && itemQuery) {
                  e.preventDefault();
                  setItemQuery("");
                  setItemHi(-1);
                  return;
                }
                if (e.key !== "Enter" || !itemQuery.trim()) return;
                e.preventDefault();
                const pick = itemHi >= 0 ? itemHi : 0;
                if (pick < results.length) addProduct(results[pick]);
                else setQuickStock(itemQuery.trim());
                setItemHi(-1);
              }}
            />
            <SearchClearButton visible={Boolean(itemQuery)} onClear={() => setItemQuery("")} />
          </label>
          {tokens.length ? (
            <ul className="acc-results acc-dropdown acc-item-results">
              {results.map((p, i) => (
                <li key={p.id}>
                  <button
                    type="button"
                    tabIndex={-1}
                    className={clsx(itemHi === i && "is-active")}
                    ref={itemHi === i ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                    onClick={() => addProduct(p)}
                  >
                    <span>
                      <strong>{p.name}</strong>
                      <small>
                        {[p.brand, p.categoryName].filter(Boolean).join(" · ")} · Wholesale {inr(p.wholesalePrice || p.sellingPrice)}
                      </small>
                    </span>
                    <StockBadge qty={p.stockQty} low={p.lowStockAt} />
                  </button>
                </li>
              ))}
              {!results.length ? <li className="acc-hint acc-no-results">No item in stock matches “{itemQuery.trim()}”.</li> : null}
              <li>
                <button
                  type="button"
                  tabIndex={-1}
                  className={clsx("acc-add-to-stock", itemHi === results.length && "is-active")}
                  ref={itemHi === results.length ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                  onClick={() => setQuickStock(itemQuery.trim())}
                >
                  <Plus /> Add “{itemQuery.trim()}” to stock
                </button>
              </li>
            </ul>
          ) : null}
        </div>

        {draft.lines.length ? (
          <>
            <ul className="acc-lines acc-wholesale-lines">
              {draft.lines.map((line) => (
                <li
                  key={line.key}
                  ref={(element) => {
                    if (element) lineElements.current.set(line.key, element);
                    else lineElements.current.delete(line.key);
                  }}
                  className={clsx("acc-wholesale-line", {
                    "is-over-stock": line.stockQty !== null && line.qty > line.stockQty,
                  })}
                >
                  <div className="acc-wholesale-line-row">
                    <span className="acc-wholesale-product-inline">
                      <strong>{line.name}</strong>
                      <small>
                        {line.stockQty === null
                          ? "Custom item"
                          : line.qty > line.stockQty
                            ? `We have only ${line.stockQty} pcs in stock`
                            : `${line.stockQty} pcs in stock`}
                      </small>
                      {line.productId ? (() => {
                        const p = products.find((x) => x.id === line.productId);
                        if (!p) return null;
                        const godownPcs = Math.max(p.godownQty || 0, 0);
                        const shopPcs = Math.max(p.stockQty - godownPcs, 0);
                        const from = line.soldFrom ?? draft.soldFrom ?? null;
                        // Tap Shop / Godown to take just this item from there.
                        const pick = (k: "SHOP" | "GODOWN") =>
                          updateLine(line.key, { soldFrom: k === draft.soldFrom ? undefined : k });
                        return (
                          <span className="acc-line-where" role="group" aria-label="Take this item from">
                            <button type="button" className={clsx("is-shop", from === "SHOP" && "is-on", from === "SHOP" && line.qty > shopPcs && "is-short")} onClick={() => pick("SHOP")} aria-pressed={from === "SHOP"}>
                              {from === "SHOP" ? <Check /> : null}
                              <span>Shop</span>
                              <b>{shopPcs}</b>
                            </button>
                            <button type="button" className={clsx("is-godown", from === "GODOWN" && "is-on", from === "GODOWN" && line.qty > godownPcs && "is-short")} onClick={() => pick("GODOWN")} aria-pressed={from === "GODOWN"}>
                              {from === "GODOWN" ? <Check /> : null}
                              <span>Godown</span>
                              <b>{godownPcs}</b>
                            </button>
                          </span>
                        );
                      })() : null}
                    </span>
                    <div className="acc-wholesale-quantity-row">
                      <span className="acc-wholesale-mobile-label">Qty</span>
                      <div className="acc-wholesale-qty">
                        <button type="button" onClick={() => updateLine(line.key, { qty: Math.max(1, line.qty - 1) })} aria-label="Decrease quantity">
                          <Minus />
                        </button>
                        <input
                          type="number"
                          inputMode="numeric"
                          data-line-quantity
                          min="1"
                          value={line.qty || ""}
                          onChange={(e) => updateLine(line.key, { qty: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                          onBlur={() => line.qty < 1 && updateLine(line.key, { qty: 1 })}
                          onFocus={(e) => e.target.select()}
                          enterKeyHint="next"
                          aria-label={`${line.name} quantity`}
                        />
                        <button type="button" onClick={() => updateLine(line.key, { qty: line.qty + 1 })} aria-label="Increase quantity">
                          <Plus />
                        </button>
                      </div>
                      <div className="acc-wholesale-quick-qty">
                        {[5, 10, 50].map((quantity) => (
                          <button key={quantity} type="button" onClick={() => updateLine(line.key, { qty: line.qty === 1 ? quantity : line.qty + quantity })}>
                            +{quantity}
                          </button>
                        ))}
                      </div>
                    </div>
                    <span className="acc-wholesale-mobile-multiply" aria-hidden>×</span>
                    <label className="acc-wholesale-rate-input">
                      <b>₹</b>
                      <input
                        type="number"
                        inputMode="decimal"
                        data-line-rate
                        min="0"
                        placeholder="Rate"
                        value={line.rate || ""}
                        onChange={(e) => updateLine(line.key, { rate: Number(e.target.value) || 0 })}
                        onFocus={(e) => e.target.select()}
                        onKeyDown={(e) => {
                          // Rate done: back to the item search for the next item.
                          if (e.key !== "Enter") return;
                          e.preventDefault();
                          document.querySelector<HTMLInputElement>(".acc-wholesale-items input:not([data-line-quantity]):not([data-line-rate])")?.focus();
                        }}
                        enterKeyHint="next"
                        aria-label={`${line.name} rate per piece`}
                      />
                    </label>
                    <b className="acc-wholesale-line-amount">{inr(line.qty * line.rate)}</b>
                    <button
                      type="button"
                      className="acc-icon-btn is-small acc-line-delete"
                      onClick={() => set({ lines: draft.lines.filter((item) => item.key !== line.key) })}
                      aria-label={`Remove ${line.name}`}
                    >
                      <Trash2 />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="acc-btn is-ghost acc-add-another-product"
              onClick={() => {
                itemSearchInput.current?.focus({ preventScroll: true });
                itemSearchInput.current?.scrollIntoView({ behavior: "smooth", block: "center" });
              }}
            >
              <Plus /> Add another product
            </button>
          </>
        ) : (
          <div className="acc-wholesale-empty">
            <Search aria-hidden />
            <b>No items added</b>
            <span>Search above and select a product to start the bill.</span>
          </div>
        )}
      </div>

      {/* Payment */}
      <div className="acc-card acc-pay-card">
        <div className="acc-payment-heading">
          <div>
            <h2>Payment</h2>
            <p>Select how much is paid now. The balance becomes due automatically.</p>
          </div>
        </div>
        <div className="acc-sum-row">
          <span>
            {plural(draft.lines.length, "item")} · {pieces} pcs
          </span>
        </div>
        <div className="acc-transport-charge-field">
          <label className="acc-field">
            <span>Transport charges</span>
            <div className="acc-money-input">
              <b>₹</b>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={draft.transportCharge}
                onChange={(event) => set({ transportCharge: event.target.value })}
                placeholder="0"
              />
            </div>
          </label>
          <small>Collected from the customer for the transporter. It is not counted as sales or profit.</small>
        </div>
        <div className="acc-payment-breakdown">
          <div className="acc-sum-row">
            <span>Items total</span>
            <b>{inr(itemsTotal)}</b>
          </div>
          {discount > 0 ? (
            <div className="acc-sum-row">
              <span>Discount</span>
              <b>−{inr(discount)}</b>
            </div>
          ) : null}
          {transportCharge > 0 ? (
            <div className="acc-sum-row">
              <span>Transport charges</span>
              <b>{inr(transportCharge)}</b>
            </div>
          ) : null}
          <div className="acc-sum-row is-total">
            <span>Amount payable</span>
            <b className="acc-total-big">{inr(total)}</b>
          </div>
        </div>
        <div className="acc-payment-options">
          <PaymentOption
            label="Full credit"
            hint="Customer will pay the full amount later"
            tone="due"
            checked={draft.pay === "CREDIT"}
            onChecked={setFullCredit}
          />
          <PaymentOption
            label="Cash"
            hint="Amount received in cash"
            tone="cash"
            checked={draft.pay === "PAY" && draft.useCash}
            onChecked={(checked) => togglePayment("CASH", checked)}
            amount={draft.cashPaid}
            onAmount={(cashPaid) => set({ pay: "PAY", cashPaid })}
          />
          <PaymentOption
            label="Online"
            hint="Amount received through UPI"
            tone="online"
            checked={draft.pay === "PAY" && draft.useOnline}
            onChecked={(checked) => togglePayment("ONLINE", checked)}
            amount={draft.onlinePaid}
            onAmount={(onlinePaid) => set({ pay: "PAY", onlinePaid })}
          />
        </div>
        {total > 0 ? (
          <div className={clsx("acc-payment-result", due > 0 ? "is-due" : "is-paid")}>
            <span>{due > 0 ? (draft.pay === "CREDIT" ? "Full amount on credit" : "Remaining due") : "Fully paid"}</span>
            <b>{inr(due > 0 ? due : paid)}</b>
          </div>
        ) : null}
        {needsDueDate ? (
          <>
            <DueDatePicker value={draft.dueDate} onChange={(dueDate) => set({ dueDate })} />
            {draft.customer ? (
              <p className={clsx("acc-hint", overLimit && "is-red")}>
                Customer's balance after this bill: <b>{inr(newBalance)}</b>
                {overLimit ? ` (over credit limit ${inr(draft.customer.creditLimit)})` : ""}
              </p>
            ) : null}
          </>
        ) : null}
        <label className="acc-field">
          <span>Note</span>
          <input value={draft.note} onChange={(e) => set({ note: e.target.value })} placeholder="Bundle number or any other note" />
        </label>
        <button type="button" className="acc-btn is-primary is-big is-block" onClick={() => void save()} disabled={busy}>
          {busy ? <Loader2 className="acc-spin" /> : <Check />}
          {editing ? "Update bill" : "Save bill"} {inr(total)}
          <kbd className="acc-kbd-hint">Ctrl S</kbd>
        </button>
      </div>

      <QuickStockSheet
        name={quickStock}
        defaultPlace={draft.soldFrom === "GODOWN" ? "GODOWN" : "SHOP"}
        onClose={() => setQuickStock(null)}
        onAdded={(product, qty, rate, place) => {
          setQuickStock(null);
          setItemQuery("");
          const key = newRef();
          pendingLineFocus.current = key;
          setDraft((d) => ({
            ...d,
            lines: [
              ...d.lines,
              // Taken from where it was just put (Shop / Godown), unless the bill already says so.
              { key, productId: product.id, name: product.name, qty, rate, stockQty: product.stockQty, soldFrom: place === d.soldFrom ? undefined : place },
            ],
          }));
        }}
      />
      <Sheet
        open={Boolean(saved)}
        onClose={() => setSaved(null)}
        title="Bill saved successfully"
        subtitle={saved ? `${saved.number} · ${saved.customerName}` : ""}
        className="is-bill-success"
        centered
        leading={
          <div className="acc-bill-success-mark" aria-hidden>
            <Check />
          </div>
        }
      >
        {saved ? (
          <div className="acc-saved">
            <div className="acc-bill-ready">
              <ClipboardCheck aria-hidden />
              <span>Your bill has been saved and is ready to view, share, or download.</span>
            </div>
            <div className="acc-bill-summary">
              <div className="is-total">
                <span className="acc-bill-summary-icon"><ReceiptText /></span>
                <span>Amount payable</span>
                <b>{inr(saved.total)}</b>
              </div>
              {saved.transportCharge > 0 ? (
                <div>
                  <span className="acc-bill-summary-icon"><ReceiptText /></span>
                  <span>Transport charges</span>
                  <b>{inr(saved.transportCharge)}</b>
                </div>
              ) : null}
              <div className="is-paid">
                <span className="acc-bill-summary-icon"><WalletCards /></span>
                <span>Paid now</span>
                <b>{inr(saved.cashAmount + saved.onlineAmount)}</b>
              </div>
              <div className="is-due">
                <span className="acc-bill-summary-icon"><Clock3 /></span>
                <span>Due on bill</span>
                <b>{inr(saved.dueAmount)}</b>
              </div>
              {saved.dueDate ? (
                <div className="is-date">
                  <span className="acc-bill-summary-icon"><CalendarDays /></span>
                  <span>Pay by</span>
                  <b>{shortDate(saved.dueDate)}</b>
                </div>
              ) : null}
            </div>
            <div className="acc-bill-success-actions">
              <Link className="acc-bill-success-action" to={`/acc/sales/${saved.id}`}>
                <Eye />
                <strong>View bill</strong>
                <small>Open bill</small>
              </Link>
              <button type="button" className="acc-bill-success-action is-share" disabled={Boolean(savedAction)} onClick={() => void shareSavedBill(saved)}>
                {savedAction === "share" ? <Loader2 className="acc-spin" /> : <Share2 />}
                <strong>{savedAction === "share" ? "Preparing…" : "Share"}</strong>
                <small>WhatsApp</small>
              </button>
              <button type="button" className="acc-bill-success-action is-download" disabled={Boolean(savedAction)} onClick={() => void downloadSavedBill(saved)}>
                {savedAction === "download" ? <Loader2 className="acc-spin" /> : <FileDown />}
                <strong>{savedAction === "download" ? "Downloading…" : "Download"}</strong>
                <small>PDF</small>
              </button>
            </div>
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}

const DUE_PRESETS = [7, 15, 30];

function PaymentOption({
  label,
  hint,
  tone,
  checked,
  onChecked,
  amount,
  onAmount,
}: {
  label: string;
  hint: string;
  tone: "cash" | "online" | "due";
  checked: boolean;
  onChecked: (checked: boolean) => void;
  amount?: string;
  onAmount?: (amount: string) => void;
}) {
  return (
    <div className={clsx("acc-payment-option", `is-${tone}`, checked && "is-on")}>
      <label>
        <input type="checkbox" checked={checked} onChange={(event) => onChecked(event.target.checked)} />
        <span>
          <b>{label}</b>
          <small>{hint}</small>
        </span>
      </label>
      {checked && onAmount ? (
        <div className="acc-payment-amount">
          <span>Amount</span>
          <label>
            <b>₹</b>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={amount || ""}
              onChange={(event) => onAmount(event.target.value)}
              placeholder="0"
              aria-label={`${label} amount`}
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}

/** Quick 7 / 15 / 30 days or any date, with the chosen day spelled out below. */
function DueDatePicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const dateInput = useRef<HTMLInputElement>(null);
  const preset = DUE_PRESETS.find((d) => todayInput(d) === value);
  const custom = Boolean(value) && !preset;
  const days = value ? Math.round((new Date(value).getTime() - new Date(todayInput()).getTime()) / 86400000) : 0;

  function openCalendar() {
    const input = dateInput.current;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.focus();
      input.click();
    }
  }

  return (
    <div className="acc-field">
      <span>Due date *</span>
      <div className="acc-due-pick">
        {DUE_PRESETS.map((d) => (
          <button key={d} type="button" className={clsx(preset === d && "is-on")} onClick={() => onChange(todayInput(d))}>
            <b>{d} days</b>
            <small>{shortDate(todayInput(d))}</small>
          </button>
        ))}
        <button type="button" className={clsx(custom && "is-on")} onClick={openCalendar}>
          <CalendarDays aria-hidden />
          <small>{custom ? shortDate(value) : "Pick date"}</small>
          <input
            ref={dateInput}
            type="date"
            tabIndex={-1}
            aria-label="Pick due date"
            value={value}
            min={todayInput()}
            onChange={(e) => onChange(e.target.value)}
          />
        </button>
      </div>
      <p className={clsx("acc-due-when", !value && "is-empty")}>
        {value ? (
          <>
            We receive it by{" "}
            <b>
              {new Date(value).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
            </b>
            {" · "}
            {days <= 0 ? "today" : `in ${plural(days, "day")}`}
          </>
        ) : (
          "Choose when we will receive the pending amount"
        )}
      </p>
    </div>
  );
}

/** Full customer form; an exact mobile match selects the saved customer automatically. */
function CustomerChooser({
  inputRef,
  value,
  existing,
  onChange,
  onExistingFound,
}: {
  inputRef: React.Ref<HTMLInputElement>;
  value: AccCustomerInput;
  existing: AccCustomerRow | null;
  onChange: (value: AccCustomerInput) => void;
  onExistingFound: (customer: AccCustomerRow | null) => void;
}) {
  return (
    <div className="acc-card">
      <h2 className="acc-card-title">Customer</h2>
      <CustomerForm
        phoneInputRef={inputRef}
        value={value}
        onChange={onChange}
        onExistingFound={onExistingFound}
        hideActions
      />
      {existing ? (
        <div className="acc-existing-customer" role="status">
          <span>Saved customer found</span>
          <b className={clsx(existing.balance > 0 && "is-red")}>Old balance {inr(existing.balance)}</b>
        </div>
      ) : null}
    </div>
  );
}

const GROUP_COLORS = ["#5d73b6", "#0ea5e9", "#16a34a", "#d97706", "#dc2626", "#9333ea", "#db2777", "#0f766e"];

/** Add / edit a wholesale customer, including their group. */
export function CustomerForm({
  id,
  initial,
  phoneInputRef,
  value,
  onChange,
  onExistingFound,
  hideActions = false,
  submitLabel = "Save",
  onSaved,
  onUseExisting,
  onCancel,
}: {
  id?: string;
  initial?: Partial<AccCustomerInput>;
  phoneInputRef?: React.Ref<HTMLInputElement>;
  value?: AccCustomerInput;
  onChange?: (value: AccCustomerInput) => void;
  onExistingFound?: (customer: AccCustomerRow | null) => void;
  hideActions?: boolean;
  submitLabel?: string;
  onSaved?: (id: string) => void | Promise<void>;
  /** Shown as "Use same info" when the typed mobile is already saved. */
  onUseExisting?: (customer: AccCustomerRow) => void;
  onCancel?: () => void;
}) {
  const [internalForm, setInternalForm] = useState<AccCustomerInput>({
    name: "",
    phone: "",
    shopName: "",
    city: "",
    address: "",
    gstin: "",
    groupId: null,
    creditLimit: 0,
    note: "",
    ...initial,
  });
  const form = value ?? internalForm;
  const [busy, setBusy] = useState(false);

  const set = (patch: Partial<AccCustomerInput>) => {
    if (value && onChange) onChange({ ...value, ...patch });
    else setInternalForm((current) => ({ ...current, ...patch }));
  };

  // Same mobile = same customer; checked once the whole number is typed.
  const phoneDigits = completePhone(form.phone);
  const [match, setMatch] = useState<AccCustomerRow | null>(null);
  useEffect(() => {
    if (phoneDigits.length !== 10) {
      setMatch(null);
      onExistingFound?.(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      accApi
        .customers({ q: phoneDigits, limit: 5 })
        .then(({ data }) => {
          if (!live) return;
          const found = data.find((customer) => customer.phone === phoneDigits && customer.id !== id) ?? null;
          if (onExistingFound) {
            onExistingFound(found);
            return;
          }
          setMatch(found);
        })
        .catch(() => undefined);
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [phoneDigits, id, onExistingFound]);

  // Wholesale bill: type the shop name and pick a saved shop to fill everything.
  const shopSearch = Boolean(onExistingFound);
  const [shopHits, setShopHits] = useState<AccCustomerRow[]>([]);
  const [shopOpen, setShopOpen] = useState(false);
  const [shopHi, setShopHi] = useState(-1);
  const shopBoxRef = useRef<HTMLLabelElement | null>(null);
  const shopQuery = (form.shopName || "").trim();
  useEffect(() => {
    if (!shopSearch || !shopOpen || !shopQuery) {
      setShopHits([]);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      accApi
        .customers({ q: shopQuery, limit: 20 })
        .then(({ data }) => {
          if (!live) return;
          // Shop name starting with what's typed first, then a word starting with it, then the rest.
          const q = shopQuery.toLowerCase();
          const rank = (c: AccCustomerRow) => {
            const shop = (c.shopName || c.name).toLowerCase();
            if (shop.startsWith(q)) return 0;
            if (shop.split(/\s+/).some((w) => w.startsWith(q))) return 1;
            if (c.name.toLowerCase().startsWith(q)) return 2;
            return 3;
          };
          setShopHits([...data].sort((a, b) => rank(a) - rank(b) || (a.shopName || a.name).localeCompare(b.shopName || b.name)));
        })
        .catch(() => undefined);
    }, 180);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [shopSearch, shopOpen, shopQuery]);
  useEffect(() => {
    if (!shopOpen) return;
    const away = (e: PointerEvent) => {
      if (!shopBoxRef.current?.contains(e.target as Node)) setShopOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [shopOpen]);

  function pickShop(c: AccCustomerRow) {
    // The mobile number makes it the same saved customer (old balance, group…).
    set({ shopName: c.shopName || c.name, phone: c.phone, name: c.name, address: c.address, city: c.city, groupId: c.group?.id ?? null });
    setShopOpen(false);
    setShopHi(-1);
  }

  const shopField = (
    <label className="acc-field acc-shop-field" ref={shopBoxRef}>
      <span>Shop name *</span>
      <input
        value={form.shopName}
        onChange={(e) => {
          set({ shopName: e.target.value });
          setShopOpen(shopSearch && e.target.value.trim() !== "");
          setShopHi(-1);
        }}
        onKeyDown={(e) => {
          if (!shopOpen || !shopHits.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setShopHi((cur) => (e.key === "ArrowDown" ? (cur + 1) % shopHits.length : cur <= 0 ? shopHits.length - 1 : cur - 1));
          } else if (e.key === "Enter" && shopHi >= 0) {
            e.preventDefault();
            pickShop(shopHits[shopHi]);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setShopOpen(false);
          }
        }}
        placeholder={shopSearch ? "Type shop name, e.g. H…" : undefined}
        autoComplete="off"
        required
        autoFocus={shopSearch}
      />
      {shopSearch && shopOpen && shopHits.length ? (
        <ul className="acc-shop-suggest" role="listbox">
          {shopHits.map((c, i) => (
            <li key={c.id}>
              <button
                type="button"
                tabIndex={-1}
                className={clsx(i === shopHi && "is-active")}
                ref={i === shopHi ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                onPointerDown={(e) => {
                  e.preventDefault();
                  pickShop(c);
                }}
                onClick={() => pickShop(c)}
              >
                <span>
                  <b>{c.shopName || c.name}</b>
                  <small>{[c.name, c.phone, c.city || c.group?.name].filter(Boolean).join(" · ")}</small>
                </span>
                {c.balance > 0 ? <em className="is-red">{inr(c.balance)}</em> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </label>
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const body = { ...form, groupName: undefined };
      const { data } = id ? await accApi.updateCustomer(id, body) : await accApi.createCustomer(body);
      toast(id ? "Customer updated" : "Customer added");
      await onSaved?.(data.id);
    } catch (err) {
      toast(errorText(err), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="acc-form"
      onSubmit={hideActions ? (event) => event.preventDefault() : submit}
      onKeyDown={(event) => {
        // Bill page: Enter moves to the next box (last one → item search).
        if (!hideActions || event.key !== "Enter" || event.defaultPrevented) return;
        const target = event.target as HTMLElement;
        if (target.tagName !== "INPUT") return;
        event.preventDefault();
        const inputs = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>("input:not([type=hidden]):not(:disabled)"));
        const next = inputs[inputs.indexOf(target as HTMLInputElement) + 1];
        (next ?? document.querySelector<HTMLInputElement>(".acc-wholesale-items input"))?.focus();
      }}
    >
      <div className="acc-form-grid">
        {shopSearch ? shopField : null}
        <label className="acc-field">
          <span>Mobile *</span>
          <input ref={phoneInputRef} inputMode="tel" value={form.phone} onChange={(e) => set({ phone: typedPhone(e.target.value) })} required autoFocus={!shopSearch} />
        </label>
        {shopSearch ? null : shopField}
        <label className="acc-field">
          <span>Name *</span>
          <input value={form.name} onChange={(e) => set({ name: e.target.value })} required />
        </label>
        <label className="acc-field">
          <span>Address</span>
          <input value={form.address} onChange={(e) => set({ address: e.target.value })} />
        </label>
      </div>
      {match ? (
        <div className="acc-phone-match" role="status">
          <Info aria-hidden />
          <span>
            This number is already saved as <b>{match.name}</b>
            {match.shopName ? ` (${match.shopName})` : ""}
          </span>
          {onUseExisting ? (
            <button type="button" className="acc-btn is-small" onClick={() => onUseExisting(match)}>
              Use same info
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="acc-field">
        <span>Group</span>
        <GroupPicker value={form.groupId} onChange={(groupId) => set({ groupId, groupName: "" })} />
      </div>
      {!hideActions ? <div className="acc-btn-row">
        {onCancel ? (
          <button type="button" className="acc-btn is-ghost" onClick={onCancel}>
            <X /> Cancel
          </button>
        ) : null}
        <button type="submit" className="acc-btn is-primary" disabled={busy}>
          {busy ? <Loader2 className="acc-spin" /> : <Check />}
          {submitLabel}
        </button>
      </div> : null}
    </form>
  );
}

export { GROUP_COLORS };

/** Due date for a Ctrl+S bill: next collection day of the group's main group (not today), else 7 days. */
function quickDueDate(groups: AccGroup[], groupId: string | null | undefined) {
  const g = groups.find((x) => x.id === groupId);
  const main = g?.parentId ? groups.find((x) => x.id === g.parentId) : g;
  const weekday = main?.dueWeekday ?? null;
  if (weekday == null) return todayInput(7);
  const ahead = (weekday - new Date().getDay() + 7) % 7 || 7;
  return todayInput(ahead);
}

/**
 * "Add … to stock" from the bill: a new product (name as typed) with its
 * quantity and prices; saved as stock, then put on the bill.
 */
function QuickStockSheet({
  name,
  defaultPlace,
  onClose,
  onAdded,
}: {
  name: string | null;
  defaultPlace: "SHOP" | "GODOWN";
  onClose: () => void;
  onAdded: (product: AccProduct, qty: number, rate: number, place: "SHOP" | "GODOWN") => void;
}) {
  const { catalog } = useAccCatalog();
  const categories = catalog?.categories ?? [];
  const [form, setForm] = useState({ name: "", brand: "", categoryId: "", qty: "", cost: "", sell: "", wholesale: "", supplierId: "" });
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [place, setPlace] = useState<"SHOP" | "GODOWN">(defaultPlace);
  const [brandOpen, setBrandOpen] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  // Brands already in stock; the chosen category's brands come first.
  const brandMatches = useMemo(() => {
    const products = catalog?.products ?? [];
    const q = form.brand.trim().toLowerCase();
    const score = new Map<string, number>();
    for (const p of products) {
      const b = p.brand.trim();
      if (!b) continue;
      const inCat = form.categoryId && p.categoryId === form.categoryId ? 1000 : 0;
      score.set(b, Math.max(score.get(b) ?? 0, 0) + 1 + inCat);
    }
    if (!score.has("Local")) score.set("Local", 0);
    return [...score.entries()]
      .filter(([b]) => !q || (b.toLowerCase().includes(q) && b.toLowerCase() !== q))
      .sort((a, b) => {
        const aStart = Number(Boolean(q) && a[0].toLowerCase().startsWith(q));
        const bStart = Number(Boolean(q) && b[0].toLowerCase().startsWith(q));
        return bStart - aStart || b[1] - a[1] || a[0].localeCompare(b[0]);
      })
      .slice(0, 6)
      .map(([b]) => b);
  }, [catalog, form.brand, form.categoryId]);

  useEffect(() => {
    if (name === null) return;
    setForm({ name, brand: "", categoryId: "", qty: "1", cost: "", sell: "", wholesale: "", supplierId: "" });
    setPlace(defaultPlace);
    setBusy(false);
    accApi
      .suppliers()
      .then(({ data }) => setSuppliers(data.map((x) => ({ id: x.id, name: x.name }))))
      .catch(() => undefined);
  }, [name]);

  async function save() {
    if (busy) return;
    const qty = Math.floor(Number(form.qty));
    const cost = Number(form.cost);
    const sell = Number(form.sell);
    const wholesale = Number(form.wholesale) || 0;
    if (form.name.trim().length < 2) return void toast("Enter the product name", { tone: "error" });
    if (!form.categoryId) return void toast("Choose a category", { tone: "error" });
    if (!(qty >= 1)) return void toast("Enter the quantity", { tone: "error" });
    setBusy(true);
    try {
      const { data } = await accApi.createPurchase({
        ...(form.supplierId ? { supplierId: form.supplierId, paidNow: 0 } : { opening: true, paidNow: 0 }),
        toGodown: place === "GODOWN",
        items: [
          {
            newProduct: { categoryId: form.categoryId, name: form.name.trim(), brand: form.brand.trim() || "Local", wholesalePrice: wholesale },
            qty,
            unitCost: cost > 0 ? cost : 0,
            sellingPrice: sell > 0 ? sell : undefined,
          },
        ],
      });
      await refreshCatalog();
      const id = data.productIds?.[0];
      const fresh = (await accApi.catalog()).data.products.find((p) => p.id === id);
      if (!fresh) throw new Error("Saved to stock, but couldn't add it to the bill. Search it again.");
      toast(`${fresh.name} added to ${place === "GODOWN" ? "godown" : "shop"} · ${qty} pcs`);
      // On a wholesale bill the wholesale rate is used when given, else the selling price.
      onAdded(fresh, qty, wholesale || sell || 0, place);
    } catch (err) {
      toast(errorText(err), { tone: "error" });
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={name !== null}
      onClose={() => !busy && onClose()}
      title="Add to stock"
      subtitle="Saved in stock and added to this bill"
      footer={
        <button type="button" className="acc-btn is-primary is-big is-block" onClick={() => void save()} disabled={busy}>
          {busy ? <Loader2 className="acc-spin" /> : <Check />} Save & add to bill
        </button>
      }
    >
      <div className="acc-quick-stock">
        <div className="acc-field">
          <span>Keep in *</span>
          <div className="acc-soldfrom" role="group" aria-label="Keep in">
            {(
              [
                ["SHOP", "Shop"],
                ["GODOWN", "Godown"],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" className={clsx(place === k && "is-on", `is-${k.toLowerCase()}`)} onClick={() => setPlace(k)} aria-pressed={place === k}>
                {place === k ? <Check /> : null}
                {label}
              </button>
            ))}
          </div>
        </div>
        <label className="acc-field">
          <span>Product name *</span>
          <input value={form.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" />
        </label>
        <div className="acc-form-grid">
          <label className="acc-field">
            <span>Category *</span>
            <select value={form.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
              <option value="">Choose…</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="acc-field acc-brand-field">
            <span>Brand</span>
            <input
              value={form.brand}
              onChange={(e) => {
                set({ brand: e.target.value });
                setBrandOpen(true);
              }}
              onFocus={() => setBrandOpen(true)}
              onBlur={() => setBrandOpen(false)}
              onKeyDown={(e) => {
                if (e.key === "Escape" || e.key === "Enter") setBrandOpen(false);
              }}
              placeholder="Local"
              autoComplete="off"
            />
            {brandOpen && brandMatches.length ? (
              <ul className="acc-sheet-suggestions">
                {brandMatches.map((b) => (
                  <li key={b}>
                    <button
                      type="button"
                      tabIndex={-1}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        set({ brand: b });
                        setBrandOpen(false);
                      }}
                    >
                      {b}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </label>
          <label className="acc-field">
            <span>Quantity *</span>
            <input type="number" inputMode="numeric" min={1} value={form.qty} onChange={(e) => set({ qty: e.target.value })} />
          </label>
          <label className="acc-field">
            <span>Cost price / pc ₹</span>
            <input type="number" inputMode="decimal" min={0} value={form.cost} onChange={(e) => set({ cost: e.target.value })} />
          </label>
          <label className="acc-field">
            <span>Selling price ₹</span>
            <input type="number" inputMode="decimal" min={0} value={form.sell} onChange={(e) => set({ sell: e.target.value })} />
          </label>
          <label className="acc-field">
            <span>Wholesale price ₹</span>
            <input type="number" inputMode="decimal" min={0} value={form.wholesale} onChange={(e) => set({ wholesale: e.target.value })} placeholder="Used on this bill" />
          </label>
        </div>
        <label className="acc-field">
          <span>Supplier</span>
          <select value={form.supplierId} onChange={(e) => set({ supplierId: e.target.value })}>
            <option value="">No supplier (old stock)</option>
            {suppliers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <small className="acc-field-hint">With a supplier, the cost is added to their To pay.</small>
        </label>
      </div>
    </Sheet>
  );
}
