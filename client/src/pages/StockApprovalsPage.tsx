import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import { format, formatDistanceToNowStrict } from "date-fns";
import {
  Cable,
  Check,
  CheckCheck,
  ClipboardCheck,
  Smartphone,
  Truck,
  Undo2,
  UserRound,
  X,
} from "lucide-react";
import { LoadingBlock, PageHeader } from "../components/ui";
import { DangerConfirmModal } from "../components/RemoveConfirmModals";
import { useFixedBottomBar } from "../hooks/useFixedBottomBar";
import { notifyApprovalsChanged } from "../hooks/useStockApprovals";
import { api } from "../lib/api";
import { formatRupees as formatINR } from "../lib/dueStatus";
import { formatCapacityLabel } from "../lib/phoneModelSearch";
import { joinAccessoryLabels, parseIncludedAccessories } from "../lib/exchangeAccessories";
import type { StockApprovalEntry, StockApprovalUnit } from "../types";

type Tab = "ALL" | "MOBILE" | "ACCESSORY";

const TABS: Array<{ key: Tab; label: string }> = [
  { key: "ALL", label: "All" },
  { key: "MOBILE", label: "Mobiles" },
  { key: "ACCESSORY", label: "Accessories" },
];

/** Seconds to undo an approval before it is saved. */
const UNDO_SECONDS = 3;

type PendingApprove = { ids: string[]; units: number; startedAt: number };

/** Admin: stock added by staff, waiting to go into stock. */
export function StockApprovalsPage() {
  const [entries, setEntries] = useState<StockApprovalEntry[] | null>(null);
  const [tab, setTab] = useState<Tab>("ALL");
  const [open, setOpen] = useState<StockApprovalEntry | null>(null);
  const [rejecting, setRejecting] = useState<StockApprovalEntry | null>(null);
  const [rejectBusy, setRejectBusy] = useState(false);
  const [pending, setPending] = useState<PendingApprove | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pendingRef = useRef<PendingApprove | null>(null);
  const timerRef = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.listStockApprovals();
      setEntries(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load approvals");
      setEntries((current) => current ?? []);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Save the approval now (timer ran out, another approval, or leaving). */
  const commit = useCallback(async () => {
    const job = pendingRef.current;
    if (!job) return;
    pendingRef.current = null;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setPending(null);
    try {
      await api.approveStock(job.ids);
      setEntries((current) => (current ?? []).filter((e) => !job.ids.includes(e.id)));
      notifyApprovalsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve");
    }
  }, []);

  // Leaving the page within the 3 seconds still saves the approval.
  useEffect(
    () => () => {
      void commit();
    },
    [commit],
  );

  function approve(ids: string[]) {
    if (!ids.length) return;
    void commit(); // an earlier one still counting down is saved first
    const units = (entries ?? [])
      .filter((e) => ids.includes(e.id))
      .reduce((sum, e) => sum + e.units.length, 0);
    const job = { ids, units, startedAt: Date.now() };
    pendingRef.current = job;
    setPending(job);
    setOpen(null);
    setError(null);
    timerRef.current = window.setTimeout(() => void commit(), UNDO_SECONDS * 1000);
  }

  function undo() {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    pendingRef.current = null;
    setPending(null);
  }

  async function reject(entry: StockApprovalEntry) {
    setRejectBusy(true);
    setError(null);
    try {
      await api.rejectStock([entry.id]);
      setEntries((current) => (current ?? []).filter((e) => e.id !== entry.id));
      setRejecting(null);
      setOpen(null);
      notifyApprovalsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reject");
    } finally {
      setRejectBusy(false);
    }
  }

  // Entries counting down to approval are hidden (they come back on Undo).
  const waiting = useMemo(
    () => (entries ?? []).filter((e) => !pending?.ids.includes(e.id)),
    [entries, pending],
  );
  const counts = useMemo(() => {
    const units = (kind: Tab) =>
      waiting
        .filter((e) => kind === "ALL" || e.kind === kind)
        .reduce((sum, e) => sum + e.units.length, 0);
    return { ALL: units("ALL"), MOBILE: units("MOBILE"), ACCESSORY: units("ACCESSORY") };
  }, [waiting]);
  const visible = waiting.filter((e) => tab === "ALL" || e.kind === tab);
  const visibleTotal = visible.reduce((sum, e) => sum + e.total, 0);
  const showBar = visible.length > 1 || Boolean(pending);
  const bar = useFixedBottomBar(rootRef, barRef, showBar);

  return (
    <div ref={rootRef} className="mx-auto max-w-2xl pb-4">
      <PageHeader icon={ClipboardCheck} title="Approvals" />
      <p className="-mt-1 mb-3 text-[13px] text-ink-500">
        Stock added by staff goes into stock only after you approve it. Tap an entry for details.
      </p>

      <div className="mb-3 grid grid-cols-3 gap-1 rounded-2xl border border-ink-100 bg-white/80 p-1 dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated/80">
        {TABS.map(({ key, label }) => {
          const on = tab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={clsx(
                "relative flex h-10 items-center justify-center gap-1.5 rounded-xl text-[13.5px] font-bold transition-colors",
                on ? "text-white dark:text-ink-50" : "text-ink-500 hover:text-ink-800",
              )}
            >
              {on ? (
                <motion.span
                  layoutId="approvals-tab"
                  className="absolute inset-0 rounded-xl bg-ink-900 dark:bg-tide-400"
                  transition={{ type: "spring", stiffness: 480, damping: 36 }}
                />
              ) : null}
              <span className="relative">{label}</span>
              <span
                className={clsx(
                  "relative min-w-[20px] rounded-full px-1.5 text-[11px] leading-5 tabular-nums",
                  on
                    ? "bg-white/20 text-white dark:bg-black/15 dark:text-ink-50"
                    : counts[key]
                      ? "bg-amber-400/25 text-amber-800 dark:text-amber-300"
                      : "bg-ink-900/[0.05] text-ink-400",
                )}
              >
                {counts[key]}
              </span>
            </button>
          );
        })}
      </div>

      {error ? (
        <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
          {error}
        </p>
      ) : null}

      {entries === null ? (
        <LoadingBlock label="Loading approvals…" />
      ) : visible.length === 0 ? (
        <AllCaughtUp tab={tab} />
      ) : (
        <ul className="overflow-hidden rounded-[20px] border border-ink-100 bg-white shadow-soft dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated">
          <AnimatePresence initial={false}>
            {visible.map((entry) => (
              <motion.li
                key={entry.id}
                layout
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0, transition: { duration: 0.2 } }}
                className="border-b border-ink-100/80 last:border-b-0 dark:border-[rgb(var(--color-line))]"
              >
                <EntryRow
                  entry={entry}
                  onOpen={() => setOpen(entry)}
                  onApprove={() => approve([entry.id])}
                />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      {showBar ? (
        <>
          <div aria-hidden style={{ height: bar.height + 8 }} />
          {createPortal(
            <div
              ref={barRef}
              className={clsx(
                "fixed z-30",
                bar.mobile &&
                  "border-t border-ink-100/80 bg-white/95 px-3 py-2 backdrop-blur dark:bg-surface-elevated/95",
              )}
              style={
                bar.mobile
                  ? { left: 0, right: 0, bottom: bar.bottom }
                  : { left: bar.left, width: bar.width, bottom: 16 }
              }
            >
              <AnimatePresence mode="wait" initial={false}>
                {pending ? (
                  <UndoBar key={pending.startedAt} job={pending} onUndo={undo} />
                ) : (
                  <motion.button
                    key="all"
                    type="button"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    whileTap={{ scale: 0.97 }}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#10B981] to-[#059669] text-[15px] font-bold text-white shadow-[0_12px_24px_-12px_rgba(5,150,105,0.95)]"
                    onClick={() => approve(visible.map((e) => e.id))}
                  >
                    <CheckCheck className="h-5 w-5" strokeWidth={2.6} />
                    Approve all {counts[tab]} · {formatINR(visibleTotal)}
                  </motion.button>
                )}
              </AnimatePresence>
            </div>,
            document.body,
          )}
        </>
      ) : null}

      <AnimatePresence>
        {open ? (
          <EntryDetail
            key={open.id}
            entry={open}
            onClose={() => setOpen(null)}
            onApprove={() => approve([open.id])}
            onReject={() => setRejecting(open)}
          />
        ) : null}
      </AnimatePresence>

      {rejecting ? (
        <DangerConfirmModal
          title="Reject this stock?"
          subtitle={`${rejecting.units.length} item${rejecting.units.length === 1 ? "" : "s"} from ${rejecting.supplierName}, added by ${rejecting.createdByName || "staff"}`}
          points={["It will not be added to stock", "It will not count in the supplier's dues"]}
          confirmLabel="Reject"
          workingLabel="Rejecting…"
          working={rejectBusy}
          error={null}
          onCancel={() => setRejecting(null)}
          onConfirm={() => void reject(rejecting)}
        />
      ) : null}
    </div>
  );
}

/** "iPhone 16, Galaxy S24 +1" */
function modelsSummary(units: StockApprovalUnit[]) {
  const names = [...new Set(units.map((u) => u.mobileName))];
  return names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ");
}

function whatAdded(entry: StockApprovalEntry) {
  const n = entry.units.length;
  if (entry.kind === "ACCESSORY") return `${n} accessor${n === 1 ? "y" : "ies"}`;
  return `${n} ${entry.condition === "USED" ? "second-hand" : "new"} mobile${n === 1 ? "" : "s"}`;
}

function KindTile({ entry, size = "md" }: { entry: StockApprovalEntry; size?: "md" | "lg" }) {
  const accessory = entry.kind === "ACCESSORY";
  const Icon = accessory ? Cable : Smartphone;
  return (
    <span
      className={clsx(
        "relative grid shrink-0 place-items-center rounded-xl",
        size === "lg" ? "h-12 w-12" : "h-10 w-10",
        accessory
          ? "bg-violet-500/10 text-violet-600 dark:text-violet-300"
          : entry.condition === "USED"
            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
            : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      )}
    >
      <Icon className={size === "lg" ? "h-6 w-6" : "h-5 w-5"} strokeWidth={2.1} />
      {entry.units.length > 1 ? (
        <span className="absolute -bottom-1 -right-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-ink-900 px-1 text-[10px] font-bold text-white ring-2 ring-white dark:bg-white dark:text-ink-50 dark:ring-surface-elevated">
          {entry.units.length}
        </span>
      ) : null}
    </span>
  );
}

/** One compact row per stock entry: tap for details, Approve on the right. */
function EntryRow({
  entry,
  onOpen,
  onApprove,
}: {
  entry: StockApprovalEntry;
  onOpen: () => void;
  onApprove: () => void;
}) {
  const when = new Date(entry.createdAt);
  return (
    <div className="flex items-center gap-3 px-3 py-2.5">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
        aria-label={`Details: ${whatAdded(entry)} from ${entry.supplierName}`}
      >
        <KindTile entry={entry} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-bold text-ink-900">
            {modelsSummary(entry.units)}
          </span>
          <span className="block truncate text-[11.5px] text-ink-500">
            {entry.createdByName || "Staff"} · {entry.supplierName} ·{" "}
            {formatDistanceToNowStrict(when, { addSuffix: true })}
          </span>
          <span className="block truncate text-[12.5px] font-bold tabular-nums text-ink-800">
            {formatINR(entry.total)}
            <span className="ml-1 font-medium text-ink-400">· {whatAdded(entry)}</span>
          </span>
        </span>
      </button>
      <motion.button
        type="button"
        whileTap={{ scale: 0.92 }}
        onClick={onApprove}
        className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-[#0E9E76] pl-2.5 pr-3.5 text-[13px] font-bold text-white shadow-[0_8px_16px_-10px_rgba(14,158,118,0.95)] transition hover:bg-[#0C8C69]"
      >
        <Check className="h-4 w-4" strokeWidth={3} />
        Approve
      </motion.button>
    </div>
  );
}

/** The 3-second "Approved · Undo" bar with a draining progress line. */
function UndoBar({ job, onUndo }: { job: PendingApprove; onUndo: () => void }) {
  const [left, setLeft] = useState(UNDO_SECONDS);
  useEffect(() => {
    const tick = window.setInterval(() => {
      const remaining = Math.max(UNDO_SECONDS - (Date.now() - job.startedAt) / 1000, 0);
      setLeft(Math.ceil(remaining));
    }, 200);
    return () => window.clearInterval(tick);
  }, [job.startedAt]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 10 }}
      className="relative flex h-12 items-center gap-3 overflow-hidden rounded-2xl bg-ink-900 pl-4 pr-1.5 text-white shadow-lift dark:bg-white dark:text-ink-50"
      role="status"
    >
      <motion.span
        aria-hidden
        className="absolute bottom-0 left-0 h-[3px] bg-emerald-400"
        initial={{ width: "100%" }}
        animate={{ width: "0%" }}
        transition={{ duration: UNDO_SECONDS, ease: "linear" }}
      />
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-500 text-white">
        <Check className="h-4 w-4" strokeWidth={3} />
      </span>
      <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">
        {job.units} item{job.units === 1 ? "" : "s"} approved
      </span>
      <button
        type="button"
        onClick={onUndo}
        className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-white/10 px-3 text-[13.5px] font-bold text-amber-300 transition hover:bg-white/15 dark:bg-ink-900/10 dark:text-amber-700"
      >
        <Undo2 className="h-4 w-4" strokeWidth={2.4} />
        Undo · {left}s
      </button>
    </motion.div>
  );
}

/** Pop-up with everything in the entry; Reject lives here. */
function EntryDetail({
  entry,
  onClose,
  onApprove,
  onReject,
}: {
  entry: StockApprovalEntry;
  onClose: () => void;
  onApprove: () => void;
  onReject: () => void;
}) {
  const when = new Date(entry.createdAt);
  const groups = groupUnits(entry.units);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <motion.div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-ink-950/50 backdrop-blur-[2px] sm:items-center sm:p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Stock entry details"
        initial={{ y: 40, opacity: 0.6 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        transition={{ type: "spring", stiffness: 420, damping: 36 }}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] bg-white shadow-lift dark:bg-surface-elevated sm:rounded-[28px]"
      >
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-ink-900/15 dark:bg-white/20 sm:hidden" aria-hidden />
        <div className="flex items-start gap-3 px-5 pb-3 pt-3">
          <KindTile entry={entry} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="text-[16px] font-bold leading-snug text-ink-900">{whatAdded(entry)}</p>
            <p className="mt-0.5 flex items-center gap-1 text-[12.5px] text-ink-500">
              <UserRound className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Added by {entry.createdByName || "staff"}</span>
            </p>
            <p className="flex items-center gap-1 text-[12.5px] text-ink-500">
              <Truck className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{entry.supplierName}</span>
            </p>
            <p className="text-[11.5px] text-ink-400">{format(when, "dd MMM yyyy, h:mm a")}</p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink-900/[0.05] text-ink-500 transition hover:bg-ink-900/10 dark:bg-white/10"
          >
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>

        <ul className="min-h-0 flex-1 divide-y divide-ink-100/70 overflow-y-auto border-y border-ink-100/80 dark:divide-[rgb(var(--color-line))] dark:border-[rgb(var(--color-line))]">
          {groups.map((group) => (
            <UnitRow key={group.unit.id} unit={group.unit} qty={group.qty} />
          ))}
        </ul>

        <div className="flex items-center justify-between px-5 py-3">
          <span className="text-[13px] font-semibold text-ink-500">Total</span>
          <span className="font-display text-[18px] font-bold tabular-nums text-ink-900">
            {formatINR(entry.total)}
          </span>
        </div>

        <div className="grid grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] gap-2 px-5 pb-[calc(16px+env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onReject}
            className="flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-rose-200 text-[14px] font-bold text-rose-600 transition hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400"
          >
            <X className="h-4 w-4" strokeWidth={2.6} />
            Reject
          </button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={onApprove}
            className="flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-[#0E9E76] text-[15px] font-bold text-white transition hover:bg-[#0C8C69]"
          >
            <Check className="h-[18px] w-[18px]" strokeWidth={3} />
            Approve
          </motion.button>
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}

/** Same item without IMEI / serial (e.g. 4 chargers) shows as one "× 4" row. */
function groupUnits(units: StockApprovalUnit[]) {
  const groups: Array<{ unit: StockApprovalUnit; qty: number }> = [];
  const byKey = new Map<string, { unit: StockApprovalUnit; qty: number }>();
  for (const unit of units) {
    if (unit.imei || unit.serialNumber) {
      groups.push({ unit, qty: 1 });
      continue;
    }
    const key = [unit.mobileName, unit.color, unit.storage, unit.ram, unit.purchasePrice].join("|");
    const found = byKey.get(key);
    if (found) found.qty += 1;
    else {
      const group = { unit, qty: 1 };
      byKey.set(key, group);
      groups.push(group);
    }
  }
  return groups;
}

function UnitRow({ unit, qty }: { unit: StockApprovalUnit; qty: number }) {
  const accessory = unit.kind === "ACCESSORY";
  const spec = accessory
    ? ""
    : [
        unit.color,
        formatCapacityLabel(unit.storage),
        unit.platform === "ANDROID" && unit.ram ? `${formatCapacityLabel(unit.ram)} RAM` : "",
      ]
        .filter(Boolean)
        .join(" · ");
  const id = unit.imei
    ? `IMEI ${unit.imei}`
    : unit.serialNumber
      ? `SN ${unit.serialNumber}`
      : accessory
        ? "No serial"
        : "";
  const received = parseIncludedAccessories(unit.receivedAccessories);
  return (
    <li className="flex items-center gap-3 px-5 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-semibold text-ink-900">
          {unit.mobileName}
          {qty > 1 ? <span className="ml-1 text-ink-500">× {qty}</span> : null}
        </p>
        {spec ? <p className="truncate text-[12px] text-ink-500">{spec}</p> : null}
        <p className="truncate font-mono text-[11.5px] text-ink-400">
          {id}
          {received.length ? (
            <span className="font-sans text-amber-700 dark:text-amber-300">
              {id ? " · " : ""}With {joinAccessoryLabels(received)}
            </span>
          ) : null}
        </p>
      </div>
      <span className="shrink-0 text-right text-[13px] font-semibold tabular-nums text-ink-700">
        {formatINR(unit.purchasePrice * qty)}
        {qty > 1 ? (
          <span className="block text-[10.5px] font-medium text-ink-400">
            {formatINR(unit.purchasePrice)} each
          </span>
        ) : null}
      </span>
    </li>
  );
}

function AllCaughtUp({ tab }: { tab: Tab }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      className="flex flex-col items-center rounded-[22px] border border-ink-100 bg-white px-6 py-12 text-center shadow-soft dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated"
    >
      <motion.span
        initial={{ scale: 0.6, rotate: -12 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: "spring", stiffness: 380, damping: 16, delay: 0.05 }}
        className="grid h-16 w-16 place-items-center rounded-full bg-gradient-to-br from-[#34D399] to-[#059669] text-white shadow-[0_14px_28px_-12px_rgba(5,150,105,0.9)]"
      >
        <CheckCheck className="h-8 w-8" strokeWidth={2.4} />
      </motion.span>
      <p className="mt-4 font-display text-lg font-bold text-ink-900">All caught up</p>
      <p className="mt-1 max-w-xs text-sm text-ink-500">
        {tab === "ALL"
          ? "Nothing is waiting. New stock added by staff shows up here."
          : `No ${tab === "MOBILE" ? "mobiles" : "accessories"} waiting for approval.`}
      </p>
    </motion.div>
  );
}
