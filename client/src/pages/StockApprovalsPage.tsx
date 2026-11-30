import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import { format, formatDistanceToNowStrict } from "date-fns";
import {
  BadgeCheck,
  Cable,
  Check,
  CheckCheck,
  ClipboardCheck,
  Smartphone,
  Truck,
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

/** Admin: stock added by staff, waiting to go into stock. */
export function StockApprovalsPage() {
  const [entries, setEntries] = useState<StockApprovalEntry[] | null>(null);
  const [tab, setTab] = useState<Tab>("ALL");
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<StockApprovalEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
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

  const counts = useMemo(() => {
    const list = entries ?? [];
    const units = (kind?: Tab) =>
      list
        .filter((e) => !kind || kind === "ALL" || e.kind === kind)
        .reduce((sum, e) => sum + e.units.length, 0);
    return { ALL: units("ALL"), MOBILE: units("MOBILE"), ACCESSORY: units("ACCESSORY") };
  }, [entries]);

  const visible = useMemo(
    () => (entries ?? []).filter((e) => tab === "ALL" || e.kind === tab),
    [entries, tab],
  );
  const visibleTotal = visible.reduce((sum, e) => sum + e.total, 0);
  const bar = useFixedBottomBar(rootRef, barRef, visible.length > 0);

  function showFlash(text: string) {
    setFlash(text);
    window.setTimeout(() => setFlash((current) => (current === text ? null : current)), 2600);
  }

  async function approve(ids: string[], key: string) {
    setBusy(key);
    setError(null);
    try {
      const { data } = await api.approveStock(ids);
      setEntries((current) => (current ?? []).filter((e) => !ids.includes(e.id)));
      notifyApprovalsChanged();
      showFlash(
        `${data.units} item${data.units === 1 ? "" : "s"} added to stock`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve");
    } finally {
      setBusy(null);
    }
  }

  async function reject(entry: StockApprovalEntry) {
    setBusy(`reject-${entry.id}`);
    setError(null);
    try {
      await api.rejectStock([entry.id]);
      setEntries((current) => (current ?? []).filter((e) => e.id !== entry.id));
      setRejecting(null);
      notifyApprovalsChanged();
      showFlash("Rejected · not added to stock");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reject");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div ref={rootRef} className="mx-auto max-w-2xl pb-4">
      <PageHeader icon={ClipboardCheck} title="Approvals" />
      <p className="-mt-1 mb-3 text-[13px] text-ink-500">
        Stock added by staff. It goes into stock only after you approve it.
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
        <ul className="space-y-3">
          <AnimatePresence initial={false}>
            {visible.map((entry) => (
              <motion.li
                key={entry.id}
                layout
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: 60, scale: 0.96, transition: { duration: 0.22 } }}
              >
                <EntryCard
                  entry={entry}
                  busy={busy}
                  onApprove={() => void approve([entry.id], entry.id)}
                  onReject={() => setRejecting(entry)}
                />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      {visible.length > 0 ? (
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
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                disabled={busy !== null}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#10B981] to-[#059669] text-[15px] font-bold text-white shadow-[0_12px_24px_-12px_rgba(5,150,105,0.95)] disabled:opacity-60"
                onClick={() => void approve(visible.map((e) => e.id), "all")}
              >
                <CheckCheck className="h-5 w-5" strokeWidth={2.6} />
                {busy === "all"
                  ? "Approving…"
                  : `Approve all ${counts[tab]} · ${formatINR(visibleTotal)}`}
              </motion.button>
            </div>,
            document.body,
          )}
        </>
      ) : null}

      <AnimatePresence>
        {flash ? (
          <motion.div
            key={flash}
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10 }}
            className="fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4rem)] z-50 mx-auto flex w-max max-w-[90vw] items-center gap-2 rounded-full bg-ink-900 px-4 py-2.5 text-[13.5px] font-semibold text-white shadow-lift dark:bg-white dark:text-ink-50"
            role="status"
          >
            <BadgeCheck className="h-[18px] w-[18px] text-emerald-400 dark:text-emerald-600" />
            {flash}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {rejecting ? (
        <DangerConfirmModal
          title="Reject this stock?"
          subtitle={`${rejecting.units.length} item${rejecting.units.length === 1 ? "" : "s"} from ${rejecting.supplierName}, added by ${rejecting.createdByName || "staff"}`}
          points={["It will not be added to stock", "It will not count in the supplier's dues"]}
          confirmLabel="Reject"
          workingLabel="Rejecting…"
          working={busy === `reject-${rejecting.id}`}
          error={null}
          onCancel={() => setRejecting(null)}
          onConfirm={() => void reject(rejecting)}
        />
      ) : null}
    </div>
  );
}

function EntryCard({
  entry,
  busy,
  onApprove,
  onReject,
}: {
  entry: StockApprovalEntry;
  busy: string | null;
  onApprove: () => void;
  onReject: () => void;
}) {
  const accessory = entry.kind === "ACCESSORY";
  const Icon = accessory ? Cable : Smartphone;
  const when = new Date(entry.createdAt);
  const by = entry.createdByName || "Staff";
  const count = entry.units.length;
  const what = accessory
    ? `${count} accessor${count === 1 ? "y" : "ies"}`
    : `${count} ${entry.condition === "USED" ? "second-hand " : ""}mobile${count === 1 ? "" : "s"}`;

  return (
    <div className="overflow-hidden rounded-[20px] border border-ink-100 bg-white shadow-soft dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated">
      <div className="flex items-start gap-3 border-b border-ink-100/80 px-4 py-3 dark:border-[rgb(var(--color-line))]">
        <span
          className={clsx(
            "grid h-10 w-10 shrink-0 place-items-center rounded-xl",
            accessory
              ? "bg-violet-500/10 text-violet-600 dark:text-violet-300"
              : entry.condition === "USED"
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
          )}
        >
          <Icon className="h-5 w-5" strokeWidth={2.1} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-bold leading-snug text-ink-900">
            {by} added {what}
          </p>
          <p className="mt-0.5 flex min-w-0 items-center gap-1 text-[12px] text-ink-500">
            <Truck className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{entry.supplierName}</span>
          </p>
          <p className="text-[11.5px] text-ink-400" title={format(when, "dd MMM yyyy, h:mm a")}>
            {formatDistanceToNowStrict(when, { addSuffix: true })} · {format(when, "dd MMM, h:mm a")}
          </p>
        </div>
        <span className="shrink-0 font-display text-[15px] font-bold tabular-nums text-ink-900">
          {formatINR(entry.total)}
        </span>
      </div>

      <ul className="divide-y divide-ink-100/70 dark:divide-[rgb(var(--color-line))]">
        {groupUnits(entry.units).slice(0, 6).map((group) => (
          <UnitRow key={group.unit.id} unit={group.unit} qty={group.qty} />
        ))}
        {groupUnits(entry.units).length > 6 ? (
          <li className="px-4 py-2 text-[12px] font-semibold text-ink-500">
            + {groupUnits(entry.units).length - 6} more
          </li>
        ) : null}
      </ul>

      <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-2 bg-ink-900/[0.015] px-4 py-3 dark:bg-white/[0.02]">
        <button
          type="button"
          disabled={busy !== null}
          onClick={onReject}
          className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-white text-[14px] font-bold text-rose-600 transition hover:bg-rose-50 disabled:opacity-60 dark:border-rose-500/30 dark:bg-transparent dark:text-rose-400"
        >
          <X className="h-4 w-4" strokeWidth={2.6} />
          Reject
        </button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          disabled={busy !== null}
          onClick={onApprove}
          className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#0E9E76] text-[14px] font-bold text-white transition hover:bg-[#0C8C69] disabled:opacity-60"
        >
          <Check className="h-4 w-4" strokeWidth={3} />
          {busy === entry.id ? "Approving…" : "Approve"}
        </motion.button>
      </div>
    </div>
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
    <li className="flex items-center gap-3 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-semibold text-ink-900">
          {unit.mobileName}
          {qty > 1 ? <span className="ml-1 text-ink-500">× {qty}</span> : null}
          {spec ? <span className="font-medium text-ink-500"> · {spec}</span> : null}
        </p>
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
      className="flex flex-col items-center rounded-[22px] border border-ink-100 bg-white px-6 py-14 text-center shadow-soft dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated"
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
