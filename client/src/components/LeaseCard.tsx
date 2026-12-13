import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { BookOpenText, ChevronRight, CircleSlash, KeyRound } from "lucide-react";
import { formatRupees } from "../lib/dueStatus";
import { api } from "../lib/api";

/**
 * Analytics → "Where the money came from": last row, due money taken as N/A
 * (not cash or online). Count + total since the start day; opens the list.
 */
export function NaRow() {
  const [info, setInfo] = useState<{ count: number; total: number } | null>(null);
  useEffect(() => {
    api
      .naPayments()
      .then(({ data }) => setInfo({ count: data.payments.length, total: data.total }))
      .catch(() => setInfo({ count: 0, total: 0 }));
  }, []);
  return (
    <Link
      to="/analytics/na-payments"
      className="interactive-card-row flex min-h-[56px] items-center gap-3 border-t border-[#EEF1F5] px-4 py-2.5 dark:border-[rgb(var(--color-line))]"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-slate-500/10 text-slate-600 dark:text-slate-300">
        <CircleSlash className="h-4 w-4" strokeWidth={2.2} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-sm font-semibold text-ink-900">N/A received</span>
          <span className="shrink-0 text-sm font-bold tabular-nums text-ink-900">
            {info ? `₹${info.total.toLocaleString("en-IN")}` : "…"}
          </span>
        </span>
        <span className="mt-0.5 block text-[11px] font-semibold text-ink-500">
          {info === null
            ? "Loading…"
            : info.count
              ? `${info.count} due payment${info.count === 1 ? "" : "s"} marked N/A`
              : "Due money marked N/A shows here"}
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-ink-300" aria-hidden />
    </Link>
  );
}

/** Analytics: how many mobiles are out on lease; opens the list. */
export function LeaseCard() {
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    api
      .listLeases("ACTIVE")
      .then(({ data }) => setActive(data.active))
      .catch(() => setActive(0));
  }, []);
  return (
    <motion.div whileTap={{ scale: 0.98 }} className="mb-4">
      <Link
        to="/analytics/leases"
        className="lease-banner flex items-center gap-3 rounded-[20px] px-4 py-3.5 text-white"
      >
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/20">
          <KeyRound className="h-5 w-5" strokeWidth={2.3} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[16px] font-bold">Leased mobiles</span>
          <span className="block text-[12.5px] text-white/85">
            {active === null ? "Loading…" : active ? `${active} on lease right now` : "None on lease right now"}
          </span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-white/90" />
      </Link>
    </motion.div>
  );
}

/** Analytics: today's Day book (business, cash, who has it); opens the page. */
export function DayBookCard() {
  const [info, setInfo] = useState<{ total: number; bills: number; cash: number; holders: number } | null>(null);
  /** null while checking; the Day book is off until an admin activates it. */
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .dayBookSetting()
      .then(({ data: setting }) => {
        if (!alive) return;
        setOn(setting.on);
        if (!setting.on) return;
        return api.dayBook().then(({ data }) => {
          if (alive) {
            setInfo({ total: data.totals.total, bills: data.totals.bills, cash: data.cashFlow.net, holders: data.holders.length });
          }
        });
      })
      .catch(() => setInfo(null));
    return () => {
      alive = false;
    };
  }, []);
  if (on === false) {
    return (
      <motion.div whileTap={{ scale: 0.98 }} className="mb-4">
        <Link
          to="/analytics/day-book"
          className="relative flex items-center gap-3 overflow-hidden rounded-[20px] border border-dashed border-amber-300 bg-white/80 px-4 py-3.5 shadow-soft dark:border-amber-400/40 dark:bg-surface-elevated/80"
        >
          <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
            <BookOpenText className="h-5 w-5" strokeWidth={2.3} />
          </span>
          <span className="relative min-w-0 flex-1">
            <span className="flex items-center gap-2 font-display text-[16px] font-bold text-ink-900">
              Day book
              <span className="rounded-full bg-ink-900/[0.06] px-2 py-px text-[10.5px] font-bold uppercase tracking-wide text-ink-500 dark:bg-white/10">
                Off
              </span>
            </span>
            <span className="block truncate text-[12.5px] text-ink-500">Tap to activate · track cash and staff</span>
          </span>
          <ChevronRight className="relative h-5 w-5 shrink-0 text-ink-400" />
        </Link>
      </motion.div>
    );
  }
  return (
    <motion.div whileTap={{ scale: 0.98 }} className="mb-4">
      <Link
        to="/analytics/day-book"
        className="fx-sheen relative flex items-center gap-3 overflow-hidden rounded-[20px] bg-gradient-to-br from-[#FCD34D] via-[#F59E0B] to-[#D97706] px-4 py-3.5 text-white shadow-[0_14px_30px_-16px_rgba(217,119,6,0.9)]"
      >
        <span className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/25 blur-2xl" />
        <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/20">
          <BookOpenText className="h-5 w-5" strokeWidth={2.3} />
        </span>
        <span className="relative min-w-0 flex-1">
          <span className="block font-display text-[16px] font-bold">Day book · today</span>
          <span className="block truncate text-[12.5px] text-white/90">
            {info
              ? `${formatRupees(info.total)} · ${info.bills} bill${info.bills === 1 ? "" : "s"} · cash ${formatRupees(info.cash)}`
              : "Business, cash and who has it"}
          </span>
        </span>
        <ChevronRight className="relative h-5 w-5 shrink-0 text-white/90" />
      </Link>
    </motion.div>
  );
}
