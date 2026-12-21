import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import {
  Banknote,
  CalendarDays,
  Check,
  ChevronRight,
  Headphones,
  Loader2,
  Minus,
  Plus,
  Search,
  Smartphone,
  StickyNote,
  X,
} from "lucide-react";
import { ApiError, api, formatINR } from "../lib/api";
import {
  checkAccessorySale,
  lineTotal,
  priceOf,
  type AccessoryPayMethod,
  type AccessorySaleField,
} from "../lib/accessorySale";
import { todayIST } from "./EntryDateIcon";
import { keepAboveKeyboard } from "./LeaseForm";
import type { AddOnGroup } from "../types";

const GOLD = "linear-gradient(135deg,#FFE27A 0%,#FFB020 55%,#E8870C 100%)";

const METHODS: Array<{ key: AccessoryPayMethod; label: string; Icon: typeof Banknote }> = [
  { key: "cash", label: "Cash", Icon: Banknote },
  { key: "online", label: "UPI", Icon: Smartphone },
  { key: "due", label: "Due", Icon: CalendarDays },
];

type Sold = { id: string; invoice: string; summary: string };

/**
 * New Bill → Accessories: sell accessories from stock over the counter.
 * Pick from the searchable list, set the price, then Cash / UPI / Due.
 * A due needs a note, a phone number and a due date.
 */
export function AccessorySaleForm() {
  const [groups, setGroups] = useState<AddOnGroup[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<AddOnGroup | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [price, setPrice] = useState("");
  const [method, setMethod] = useState<AccessoryPayMethod>("cash");
  const [note, setNote] = useState("");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [dueDate, setDueDate] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<AccessorySaleField | null>(null);
  const [sold, setSold] = useState<Sold | null>(null);

  const searchRef = useRef<HTMLInputElement | null>(null);
  const fieldRefs = useRef<Partial<Record<AccessorySaleField, HTMLElement | null>>>({});

  const loadStock = useCallback(async () => {
    try {
      const { data } = await api.listAddOns();
      setGroups(data);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load accessories");
    }
  }, []);

  useEffect(() => {
    void loadStock();
  }, [loadStock]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (groups ?? []).filter((g) => !q || g.name.toLowerCase().includes(q));
  }, [groups, query]);

  const unit = priceOf(price);
  const total = lineTotal(unit, quantity);

  function choose(next: AddOnGroup) {
    setGroup(next);
    setQuantity(1);
    setPrice(next.lastPrice ? String(Math.round(next.lastPrice)) : "");
    setOpen(false);
    setQuery("");
    setError(null);
    setInvalid(null);
    setSold(null);
  }

  function clearChoice() {
    setGroup(null);
    setPrice("");
    setQuantity(1);
    window.setTimeout(() => searchRef.current?.focus(), 0);
  }

  function reset() {
    setGroup(null);
    setQuery("");
    setPrice("");
    setQuantity(1);
    setNote("");
    setPhone("");
    setName("");
    setDueDate("");
    setMethod("cash");
  }

  function flag(field: AccessorySaleField, message: string) {
    setInvalid(field);
    setError(message);
    window.setTimeout(() => {
      const el = fieldRefs.current[field];
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      if (el instanceof HTMLInputElement) el.focus({ preventScroll: true });
    }, 30);
  }

  async function save() {
    if (saving) return;
    const check = checkAccessorySale({ group, quantity, price, method, note, phone, name, dueDate });
    if (!check.ok) {
      flag(check.field, check.message);
      return;
    }
    setSaving(true);
    setError(null);
    setInvalid(null);
    try {
      const { data } = await api.createBill(check.payload);
      setSold({
        id: data.id,
        invoice: data.invoiceNumber,
        summary: `${quantity} × ${group!.name} · ${formatINR(check.total)}${method === "due" ? " on due" : ""}`,
      });
      reset();
      await loadStock();
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Could not save the sale");
      // Stock may have changed under us (sold by someone else): refresh the list.
      await loadStock();
    } finally {
      setSaving(false);
    }
  }

  const ring = (field: AccessorySaleField) => (invalid === field ? "!border-rose-400 ring-2 ring-rose-200" : "");
  const clearInvalid = (field: AccessorySaleField) => invalid === field && setInvalid(null);

  return (
    <motion.div className="space-y-4" onFocus={keepAboveKeyboard}>
      <AnimatePresence>
        {sold ? (
          <motion.div
            key="sold"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-400/25 dark:bg-emerald-500/10"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-500 text-white">
              <Check className="h-5 w-5" strokeWidth={3} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-bold text-emerald-900 dark:text-emerald-200">Sold · {sold.invoice}</p>
              <p className="truncate text-[12.5px] text-emerald-800/80 dark:text-emerald-300/80">{sold.summary}</p>
            </div>
            <Link
              to={`/bills/${sold.id}`}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-lg px-2 py-1.5 text-[12.5px] font-bold text-emerald-800 hover:bg-emerald-100 dark:text-emerald-200"
            >
              Bill <ChevronRight className="h-3.5 w-3.5" strokeWidth={3} />
            </Link>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <Card icon={Headphones} title="Accessory">
        {group ? (
          <div className="flex items-center gap-3 rounded-2xl border-2 border-[#FFB020] bg-[#FFFBEF] p-3 dark:bg-[#FFB020]/10">
            <span
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[#2A1A00]"
              style={{ background: GOLD }}
            >
              <Headphones className="h-5 w-5" strokeWidth={2.4} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-bold text-ink-900">{group.name}</p>
              <p className="text-[12.5px] font-medium text-ink-500">{group.ids.length} in stock</p>
            </div>
            <button
              type="button"
              onClick={clearChoice}
              aria-label="Change accessory"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink-900/[0.06] text-ink-500 transition active:scale-90"
            >
              <X className="h-4 w-4" strokeWidth={2.6} />
            </button>
          </div>
        ) : (
          <div ref={(el) => { fieldRefs.current.item = el; }}>
            <label
              className={clsx(
                "field flex items-center gap-2 !py-0 pl-3 pr-2",
                ring("item"),
                open && "!border-[#FFB020] ring-2 ring-[#FFB020]/25",
              )}
            >
              <Search className="h-4 w-4 shrink-0 text-ink-400" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setOpen(true);
                  clearInvalid("item");
                }}
                onFocus={() => setOpen(true)}
                placeholder={groups ? "Search accessory…" : "Loading stock…"}
                autoComplete="off"
                data-focus-top="true"
                aria-label="Search accessory"
                className="h-12 min-w-0 flex-1 bg-transparent text-[16px] font-medium text-ink-900 outline-none placeholder:font-normal placeholder:text-ink-300"
              />
              {query ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setQuery("")}
                  className="grid h-7 w-7 place-items-center rounded-full bg-ink-900/[0.06] text-ink-500"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={2.6} />
                </button>
              ) : null}
            </label>

            <AnimatePresence initial={false}>
              {open && groups ? (
                <motion.ul
                  key="list"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18 }}
                  className="mt-2 max-h-64 divide-y divide-ink-100/80 overflow-y-auto overscroll-contain rounded-2xl border border-ink-100 bg-white shadow-soft dark:divide-[rgb(var(--color-line))] dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated"
                >
                  {matches.length ? (
                    matches.map((g) => (
                      <li key={g.name}>
                        <button
                          type="button"
                          onClick={() => choose(g)}
                          className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition active:bg-amber-50 dark:active:bg-amber-400/10"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14.5px] font-bold text-ink-900">{g.name}</span>
                            <span className="block text-[12px] font-medium text-ink-500">{g.available} in stock</span>
                          </span>
                          {g.lastPrice ? (
                            <span className="shrink-0 rounded-full bg-[#FFB020]/15 px-2.5 py-1 text-[12px] font-extrabold text-[#8A5A00] dark:text-[#FFC53D]">
                              {formatINR(g.lastPrice)}
                            </span>
                          ) : null}
                        </button>
                      </li>
                    ))
                  ) : (
                    <li className="px-4 py-6 text-center text-sm text-ink-500">
                      {groups.length ? "No accessory with that name" : "No accessories in stock yet"}
                    </li>
                  )}
                </motion.ul>
              ) : null}
            </AnimatePresence>
            {loadError ? <p className="mt-2 text-sm font-medium text-rose-600">{loadError}</p> : null}
          </div>
        )}
      </Card>

      <AnimatePresence initial={false}>
        {group ? (
          <motion.div
            key="price"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="space-y-4"
          >
            <Card icon={Banknote} title="Price">
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-end gap-3">
                <div>
                  <span className="label">Quantity</span>
                  <div className="flex h-[50px] items-center gap-1 rounded-xl border border-ink-100 bg-ink-900/[0.03] p-1 dark:border-[rgb(var(--color-line))]">
                    <button
                      type="button"
                      aria-label="One less"
                      disabled={quantity <= 1}
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      className="grid h-10 w-10 place-items-center rounded-lg bg-white text-ink-900 shadow-sm transition active:scale-90 disabled:opacity-40 dark:bg-surface-elevated"
                    >
                      <Minus className="h-4 w-4" strokeWidth={2.8} />
                    </button>
                    <span className="w-8 text-center text-[16px] font-bold tabular-nums text-ink-900">{quantity}</span>
                    <button
                      type="button"
                      aria-label="One more"
                      disabled={quantity >= group.ids.length}
                      onClick={() => setQuantity((q) => Math.min(group.ids.length, q + 1))}
                      className="grid h-10 w-10 place-items-center rounded-lg text-[#2A1A00] shadow-sm transition active:scale-90 disabled:opacity-40"
                      style={{ background: GOLD }}
                    >
                      <Plus className="h-4 w-4" strokeWidth={2.8} />
                    </button>
                  </div>
                </div>
                <label className="block min-w-0">
                  <span className="label required">Price each</span>
                  <span className={clsx("field flex items-center gap-1.5 !py-0", ring("price"))}>
                    <span className="text-[15px] font-bold text-ink-400">₹</span>
                    <input
                      ref={(el) => { fieldRefs.current.price = el; }}
                      inputMode="decimal"
                      value={price}
                      onChange={(e) => {
                        setPrice(e.target.value.replace(/[^0-9.]/g, "").slice(0, 8));
                        clearInvalid("price");
                      }}
                      placeholder="0"
                      aria-label="Selling price of one piece"
                      className="h-12 min-w-0 flex-1 bg-transparent text-[16px] font-bold tabular-nums text-ink-900 outline-none placeholder:font-normal placeholder:text-ink-300"
                    />
                  </span>
                </label>
              </div>
              <div className="mt-3 flex items-center justify-between rounded-xl bg-ink-900/[0.04] px-3.5 py-2.5 dark:bg-white/[0.05]">
                <span className="text-[13px] font-semibold text-ink-500">
                  {quantity} × {unit ? formatINR(unit) : "—"}
                </span>
                <span className="font-display text-[18px] font-bold tabular-nums text-ink-900">
                  {unit ? formatINR(total) : "—"}
                </span>
              </div>
            </Card>

            <Card icon={Banknote} title="Payment">
              <div role="radiogroup" aria-label="Payment" className="grid grid-cols-3 gap-1 rounded-2xl bg-ink-900/[0.05] p-1 dark:bg-white/[0.06]">
                {METHODS.map(({ key, label, Icon }) => {
                  const on = method === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => {
                        setMethod(key);
                        setError(null);
                        setInvalid(null);
                      }}
                      className={clsx(
                        "relative flex h-11 items-center justify-center gap-1.5 rounded-xl text-[14px] font-bold transition-colors",
                        on ? "text-[#2A1A00]" : "text-ink-500",
                      )}
                    >
                      {on ? (
                        <motion.span
                          layoutId="acc-pay"
                          transition={{ type: "spring", stiffness: 420, damping: 34 }}
                          className="absolute inset-0 rounded-xl shadow-[0_8px_18px_-10px_rgba(255,176,32,0.95)]"
                          style={{ background: GOLD }}
                        />
                      ) : null}
                      <Icon className="relative h-4 w-4" strokeWidth={2.4} />
                      <span className="relative">{label}</span>
                    </button>
                  );
                })}
              </div>

              <AnimatePresence initial={false}>
                {method === "due" ? (
                  <motion.div
                    key="due"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-3 pt-3.5">
                      <label className="block">
                        <span className="label required">Note</span>
                        <span className={clsx("field flex items-center gap-2 !py-0", ring("note"))}>
                          <StickyNote className="h-4 w-4 shrink-0 text-ink-400" />
                          <input
                            ref={(el) => { fieldRefs.current.note = el; }}
                            value={note}
                            maxLength={200}
                            onChange={(e) => {
                              setNote(e.target.value);
                              clearInvalid("note");
                            }}
                            placeholder="Why it is on due"
                            className="h-12 min-w-0 flex-1 bg-transparent text-[16px] text-ink-900 outline-none placeholder:text-ink-300"
                          />
                        </span>
                      </label>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="block">
                          <span className="label required">Phone number</span>
                          <input
                            ref={(el) => { fieldRefs.current.phone = el; }}
                            className={clsx("field min-h-[48px]", ring("phone"))}
                            inputMode="numeric"
                            maxLength={10}
                            placeholder="10-digit mobile"
                            value={phone}
                            onChange={(e) => {
                              setPhone(e.target.value.replace(/\D/g, "").slice(0, 10));
                              clearInvalid("phone");
                            }}
                          />
                        </label>
                        <label className="block">
                          <span className="label">Name</span>
                          <input
                            className="field min-h-[48px]"
                            placeholder="Customer name"
                            maxLength={80}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                          />
                        </label>
                      </div>
                      <label className="block">
                        <span className="label required">Due date</span>
                        <input
                          ref={(el) => { fieldRefs.current.dueDate = el; }}
                          className={clsx("field sheet-date min-h-[48px]", ring("dueDate"))}
                          type="date"
                          min={todayIST()}
                          value={dueDate}
                          onChange={(e) => {
                            setDueDate(e.target.value);
                            clearInvalid("dueDate");
                          }}
                        />
                      </label>
                    </div>
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </Card>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
        >
          {error}
        </p>
      ) : null}

      {group ? (
        <motion.button
          type="button"
          whileTap={{ scale: 0.98 }}
          disabled={saving}
          onClick={() => void save()}
          className="fx-sheen relative flex h-14 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-gradient-to-b from-[#1A2A45] to-[#0B1220] text-[16px] font-bold text-[#FFC53D] shadow-[0_16px_30px_-14px_rgba(11,18,32,0.9)] disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" strokeWidth={3} />}
          {saving
            ? "Saving…"
            : method === "due"
              ? `Save due${unit ? ` · ${formatINR(total)}` : ""}`
              : `Sell${unit ? ` · ${formatINR(total)}` : ""} · ${method === "cash" ? "Cash" : "UPI"}`}
        </motion.button>
      ) : null}
    </motion.div>
  );
}

function Card({ icon: Icon, title, children }: { icon: typeof Headphones; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[20px] border border-ink-100/80 bg-white/90 p-4 shadow-soft dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated/90 sm:p-5">
      <h3 className="mb-3 flex items-center gap-2 font-display text-[15px] font-bold text-ink-900">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#FFB020]/15 text-[#B26B00] dark:text-[#FFC53D]">
          <Icon className="h-4 w-4" strokeWidth={2.2} />
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}
