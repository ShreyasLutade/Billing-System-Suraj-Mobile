import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import { format, isToday } from "date-fns";
import { Bell, Check, Loader2, Pencil, Sparkles, X } from "lucide-react";
import { api } from "../lib/api";
import { formatRupees } from "../lib/dueStatus";
import type { QuickBuyEntry } from "../types";
import { PhotoImg, PhotoViewer } from "./PhotoPicker";
import { QUICK_BUY_EVENT } from "./QuickBuy";

const GOLD = "linear-gradient(135deg,#FFE27A 0%,#FFB020 55%,#E8870C 100%)";

const when = (iso: string) => (isToday(new Date(iso)) ? `Today ${format(new Date(iso), "h:mm a")}` : format(new Date(iso), "d MMM, h:mm a"));

/* ---------------- Bell ---------------- */

/** Owner's header bell: glows red while something bought by staff still needs a price. */
export function QuickBuyBell() {
  const [pending, setPending] = useState(0);
  const [open, setOpen] = useState(false);
  const [burst, setBurst] = useState(0);
  const prev = useRef<number | null>(null);

  const refresh = useCallback(() => {
    api
      .quickBuyPendingCount()
      .then(({ data }) => setPending(data.pending))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(QUICK_BUY_EVENT, refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(QUICK_BUY_EVENT, refresh);
    };
  }, [refresh]);

  // A bigger pulse when a new one arrives.
  useEffect(() => {
    if (prev.current !== null && pending > prev.current) setBurst((n) => n + 1);
    prev.current = pending;
  }, [pending]);

  const hot = pending > 0;

  return (
    <>
      <motion.button
        type="button"
        whileTap={{ scale: 0.92 }}
        onClick={() => setOpen(true)}
        aria-label={hot ? `${pending} new purchase${pending > 1 ? "s" : ""} to price` : "Purchases"}
        title="New purchases"
        className={clsx(
          "relative grid h-9 w-9 shrink-0 place-items-center rounded-[13px] outline-none transition focus-visible:ring-2 focus-visible:ring-rose-400 sm:h-11 sm:w-11 sm:rounded-2xl",
          hot
            ? "bg-gradient-to-b from-[#FFF1F2] to-[#FFE0E3] text-rose-600 shadow-[0_0_0_1px_rgba(244,63,94,0.35),0_10px_24px_-8px_rgba(225,29,72,0.75)]"
            : "bg-ink-900/[0.06] text-ink-700 ring-1 ring-ink-100",
        )}
      >
        {hot ? (
          <>
            {[0, 0.9].map((d) => (
              <motion.span
                key={d}
                aria-hidden
                className="pointer-events-none absolute inset-0 rounded-[inherit] border-2 border-rose-500"
                animate={{ scale: [1, 1.75], opacity: [0.65, 0] }}
                transition={{ duration: 1.8, repeat: Infinity, delay: d, ease: "easeOut" }}
              />
            ))}
          </>
        ) : null}
        {burst > 0 && hot
          ? [0, 0.12, 0.24].map((d) => (
              <motion.span
                key={`${burst}-${d}`}
                aria-hidden
                className="pointer-events-none absolute inset-0 rounded-full border-[3px] border-rose-500"
                initial={{ scale: 0.8, opacity: 0.9 }}
                animate={{ scale: 3.4, opacity: 0 }}
                transition={{ duration: 1.1, delay: d, ease: "easeOut" }}
              />
            ))
          : null}
        <motion.span
          className="relative"
          animate={hot ? { rotate: [0, -16, 14, -10, 6, 0] } : { rotate: 0 }}
          transition={hot ? { duration: 0.9, repeat: Infinity, repeatDelay: 2.2, ease: "easeInOut" } : undefined}
          style={{ transformOrigin: "50% 15%" }}
        >
          <Bell className="h-[18px] w-[18px] sm:h-5 sm:w-5" strokeWidth={2.2} fill={hot ? "currentColor" : "none"} />
        </motion.span>
        <AnimatePresence>
          {hot ? (
            <motion.span
              key={pending}
              initial={{ scale: 0.2, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.2, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 16 }}
              className="absolute -right-1.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-gradient-to-br from-rose-500 to-red-600 px-1 text-[10.5px] font-bold leading-none text-white shadow-[0_4px_10px_-2px_rgba(225,29,72,0.9)] ring-2 ring-white dark:ring-surface"
            >
              {pending > 99 ? "99+" : pending}
            </motion.span>
          ) : null}
        </AnimatePresence>
      </motion.button>
      <AnimatePresence>{open ? <PurchasesDrawer key="drawer" onClose={() => { setOpen(false); refresh(); }} onChanged={refresh} /> : null}</AnimatePresence>
    </>
  );
}

/* ---------------- Drawer ---------------- */

function PurchasesDrawer({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [pending, setPending] = useState<QuickBuyEntry[] | null>(null);
  const [history, setHistory] = useState<QuickBuyEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .listQuickBuys()
      .then(({ data }) => {
        setPending(data.pending);
        setHistory(data.history);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 25_000);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !zoom && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, zoom]);

  function priced(entry: QuickBuyEntry) {
    setPending((list) => (list ?? []).filter((e) => e.id !== entry.id));
    setHistory((list) => [entry, ...list.filter((e) => e.id !== entry.id)]);
    onChanged();
  }

  const count = pending?.length ?? 0;

  return createPortal(
    <motion.div className="fixed inset-0 z-[80]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-[#050B16]/55 backdrop-blur-[3px]" onClick={onClose} />
      <motion.aside
        role="dialog"
        aria-label="New purchases"
        className="absolute inset-y-0 right-0 flex w-full max-w-[430px] flex-col bg-[#F4F1EA] shadow-[-24px_0_60px_-20px_rgba(0,0,0,0.5)] dark:bg-surface"
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "spring", stiffness: 280, damping: 32 }}
      >
        {/* Header */}
        <div className="relative overflow-hidden bg-gradient-to-br from-[#12203A] via-[#0B1220] to-[#0B1220] px-5 pb-5 pt-[calc(env(safe-area-inset-top)+18px)] text-white">
          <span aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-[#FFB020]/25 blur-3xl" />
          <span aria-hidden className="pointer-events-none absolute -left-10 bottom-0 h-32 w-32 rounded-full bg-rose-500/20 blur-3xl" />
          <div className="relative flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.22em] text-[#FFC53D]">From the field</p>
              <h2 className="font-display text-[26px] font-bold leading-tight">Quick buys</h2>
              <p className="mt-0.5 text-[12.5px] text-white/60">Staff photo + name + quantity. You add the price.</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20">
              <X className="h-5 w-5" strokeWidth={2.4} />
            </button>
          </div>
          <div className="relative mt-4 flex gap-2">
            <span className={clsx("inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[12px] font-bold", count ? "bg-rose-500/20 text-rose-100 ring-1 ring-rose-400/40" : "bg-white/10 text-white/70")}>
              {count ? (
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-80" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-rose-500" />
                </span>
              ) : (
                <Check className="h-3.5 w-3.5" strokeWidth={3} />
              )}
              {count ? `${count} need${count === 1 ? "s" : ""} your price` : "All priced"}
            </span>
            <span className="inline-flex items-center rounded-full bg-white/10 px-3 py-1.5 text-[12px] font-bold text-white/70">{history.length} in history</span>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4">
          {error ? <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
          {pending === null && !error ? (
            <div className="grid place-items-center py-16 text-ink-400">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : null}

          {pending && pending.length === 0 ? (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-5 flex flex-col items-center rounded-[24px] border border-dashed border-ink-200 bg-white/60 px-6 py-8 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full text-[#2A1A00]" style={{ background: GOLD }}>
                <Sparkles className="h-6 w-6" />
              </span>
              <p className="mt-3 font-display text-[18px] font-bold text-ink-900">All caught up</p>
              <p className="mt-0.5 text-[12.5px] text-ink-500">New things bought by staff will show here.</p>
            </motion.div>
          ) : null}

          {pending && pending.length ? (
            <>
              <p className="mb-2 px-1 text-[11px] font-bold uppercase tracking-[0.18em] text-rose-600">Needs your price</p>
              <ul className="space-y-3">
                <AnimatePresence initial={false}>
                  {pending.map((entry) => (
                    <motion.li
                      key={entry.id}
                      layout
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: 90, scale: 0.94 }}
                      transition={{ type: "spring", stiffness: 300, damping: 30 }}
                    >
                      <PriceCard entry={entry} onPriced={priced} onZoom={setZoom} />
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            </>
          ) : null}

          {history.length ? (
            <>
              <p className="mb-2 mt-6 px-1 text-[11px] font-bold uppercase tracking-[0.18em] text-ink-500">History</p>
              <ul className="space-y-2">
                <AnimatePresence initial={false}>
                  {history.map((entry) => (
                    <motion.li key={entry.id} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 300, damping: 30 }}>
                      <HistoryRow entry={entry} onPriced={priced} onZoom={setZoom} />
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            </>
          ) : null}
        </div>
      </motion.aside>
      <AnimatePresence>{zoom ? <PhotoViewer key="zoom" ids={[zoom]} start={0} onClose={() => setZoom(null)} /> : null}</AnimatePresence>
    </motion.div>,
    document.body,
  );
}

function Thumb({ entry, size, onZoom }: { entry: QuickBuyEntry; size: number; onZoom: (id: string) => void }) {
  const id = entry.photoIds[0];
  return (
    <button
      type="button"
      disabled={!id}
      onClick={() => id && onZoom(id)}
      style={{ width: size, height: size }}
      className="relative shrink-0 overflow-hidden rounded-2xl bg-ink-900/[0.06] ring-1 ring-ink-100"
      aria-label="View photo"
    >
      {id ? <PhotoImg id={id} size="thumb" className="h-full w-full object-cover" /> : null}
    </button>
  );
}

/** ₹ per piece box with a live total; Save sets the cost of every unit (sold ones too). */
function PriceEditor({ entry, onPriced, autoFocus, onCancel }: { entry: QuickBuyEntry; onPriced: (e: QuickBuyEntry) => void; autoFocus?: boolean; onCancel?: () => void }) {
  const [text, setText] = useState(entry.pricePerPiece ? String(entry.pricePerPiece) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = Number(text);
  const valid = Number.isFinite(value) && value > 0;

  async function save() {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.setQuickBuyPrice(entry.id, value);
      onPriced(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex gap-2">
        <label className="flex h-12 min-w-0 flex-1 items-center gap-1.5 rounded-2xl border border-ink-200 bg-white px-3 transition focus-within:border-[#E8870C] focus-within:shadow-[0_0_0_4px_rgba(255,176,32,0.18)]">
          <span className="font-display text-[18px] font-bold text-ink-400">₹</span>
          <input
            autoFocus={autoFocus}
            inputMode="decimal"
            value={text}
            onChange={(e) => setText(e.target.value.replace(/[^0-9.]/g, "").slice(0, 9))}
            onKeyDown={(e) => e.key === "Enter" && void save()}
            placeholder="Price per piece"
            aria-label={`Price per piece for ${entry.name}`}
            className="min-w-0 flex-1 bg-transparent text-[17px] font-bold tabular-nums text-ink-900 outline-none placeholder:text-[14px] placeholder:font-medium placeholder:text-ink-300"
          />
        </label>
        {onCancel ? (
          <button type="button" onClick={onCancel} aria-label="Cancel" className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-ink-200 bg-white text-ink-500">
            <X className="h-5 w-5" />
          </button>
        ) : null}
        <motion.button
          type="button"
          whileTap={valid ? { scale: 0.95 } : undefined}
          disabled={!valid || busy}
          onClick={() => void save()}
          className={clsx(
            "inline-flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-2xl px-5 text-[14px] font-bold transition",
            valid ? "bg-gradient-to-b from-[#1A2A45] to-[#0B1220] text-[#FFC53D] shadow-[0_12px_24px_-12px_rgba(11,18,32,0.9)]" : "bg-ink-100 text-ink-400",
          )}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" strokeWidth={3} />}
          Save
        </motion.button>
      </div>
      <AnimatePresence initial={false}>
        {valid ? (
          <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden px-1 pt-2 text-[12.5px] font-semibold text-ink-600">
            {entry.quantity} × {formatRupees(value)} = <span className="text-emerald-600">{formatRupees(value * entry.quantity)}</span> total
          </motion.p>
        ) : null}
      </AnimatePresence>
      {error ? <p className="px-1 pt-2 text-[12px] font-semibold text-rose-600">{error}</p> : null}
    </div>
  );
}

function PriceCard({ entry, onPriced, onZoom }: { entry: QuickBuyEntry; onPriced: (e: QuickBuyEntry) => void; onZoom: (id: string) => void }) {
  return (
    <div className="relative overflow-hidden rounded-[24px] border border-white bg-white p-3.5 shadow-[0_14px_30px_-18px_rgba(11,18,32,0.45)] dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated">
      <span aria-hidden className="absolute inset-y-4 left-0 w-1 rounded-r-full bg-gradient-to-b from-rose-400 to-red-600" />
      <div className="flex gap-3.5 pl-1.5">
        <Thumb entry={entry} size={76} onZoom={onZoom} />
        <div className="min-w-0 flex-1">
          <p className="font-display text-[17px] font-bold leading-tight text-ink-900">{entry.name}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="rounded-full px-2.5 py-0.5 text-[12px] font-bold text-[#2A1A00]" style={{ background: GOLD }}>
              × {entry.quantity}
            </span>
            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-rose-600">New</span>
          </div>
          <p className="mt-1.5 text-[12px] text-ink-500">
            {entry.addedByName || "Staff"} · {when(entry.createdAt)}
          </p>
        </div>
      </div>
      <div className="mt-3.5 pl-1.5">
        <PriceEditor entry={entry} onPriced={onPriced} />
      </div>
    </div>
  );
}

function HistoryRow({ entry, onPriced, onZoom }: { entry: QuickBuyEntry; onPriced: (e: QuickBuyEntry) => void; onZoom: (id: string) => void }) {
  const [editing, setEditing] = useState(false);
  const total = (entry.pricePerPiece ?? 0) * entry.quantity;
  return (
    <div className="rounded-[18px] border border-ink-100/80 bg-white/75 p-2.5 dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated/70">
      <div className="flex items-center gap-3">
        {entry.photoIds.length ? (
          <Thumb entry={entry} size={46} onZoom={onZoom} />
        ) : (
          <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full bg-emerald-500/12 text-emerald-600">
            <Check className="h-[18px] w-[18px]" strokeWidth={3} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-bold text-ink-900">{entry.name}</p>
          <p className="truncate text-[11.5px] text-ink-500">
            {entry.quantity} × {formatRupees(entry.pricePerPiece ?? 0)} · {entry.addedByName || "Staff"} · {when(entry.createdAt)}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end">
          <span className="font-display text-[15px] font-bold tabular-nums text-emerald-600">{formatRupees(total)}</span>
          <button type="button" onClick={() => setEditing((v) => !v)} className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-bold text-ink-500 hover:text-ink-800">
            <Pencil className="h-3 w-3" /> Edit
          </button>
        </div>
      </div>
      <AnimatePresence initial={false}>
        {editing ? (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <div className="pt-2.5">
              <PriceEditor
                entry={entry}
                autoFocus
                onCancel={() => setEditing(false)}
                onPriced={(e) => {
                  setEditing(false);
                  onPriced(e);
                }}
              />
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
