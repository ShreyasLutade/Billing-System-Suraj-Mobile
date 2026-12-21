import { memo, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import { ChevronDown, Headphones } from "lucide-react";
import { formatINR } from "../lib/api";
import { fromState } from "../lib/navMemory";
import type { AccessorySaleRow } from "../types";

const GOLD = "linear-gradient(135deg,#FFE27A 0%,#FFB020 55%,#E8870C 100%)";
/** Rows drawn before "Show more", so a busy month stays light. */
const PAGE = 25;

const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/**
 * Analytics → first card of the sold history: every accessory sold on its own
 * (name, quantity, price). Collapsed by default; tap the header to open it.
 */
export const AccessorySalesCard = memo(function AccessorySalesCard({ rows }: { rows: AccessorySaleRow[] }) {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(PAGE);

  const totals = useMemo(
    () => ({
      pieces: rows.reduce((sum, r) => sum + r.quantity, 0),
      amount: rows.reduce((sum, r) => sum + r.amount, 0),
    }),
    [rows],
  );

  if (!rows.length) return null;

  return (
    <section className="mb-3 overflow-hidden rounded-2xl border border-[#FFB020]/40 bg-white/90 shadow-soft dark:bg-surface-elevated/90">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
      >
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-[#2A1A00]" style={{ background: GOLD }}>
          <Headphones className="h-5 w-5" strokeWidth={2.3} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[15px] font-bold text-ink-900">Accessories</span>
          <span className="block text-[12.5px] font-medium text-ink-500">
            {totals.pieces} piece{totals.pieces === 1 ? "" : "s"} · {rows.length} sale{rows.length === 1 ? "" : "s"}
          </span>
        </span>
        <span className="font-display text-[16px] font-bold tabular-nums text-ink-900">{formatINR(totals.amount)}</span>
        <ChevronDown className={clsx("h-4 w-4 shrink-0 text-ink-400 transition-transform", open && "rotate-180")} strokeWidth={2.6} />
      </button>

      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="rows"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: "spring", stiffness: 340, damping: 34 }}
            className="overflow-hidden"
          >
            <ul className="border-t border-[#FFB020]/30 bg-gradient-to-b from-[#FFF9E8]/70 to-transparent dark:from-[#FFB020]/10">
              {rows.slice(0, shown).map((row) => (
                <li key={row.entryId} className="border-b border-ink-100/70 last:border-b-0 dark:border-[rgb(var(--color-line))]">
                  <Link
                    to={`/bills/${row.id}`}
                    state={fromState(location)}
                    className="flex items-center gap-3 px-4 py-3 transition active:bg-amber-50 dark:active:bg-amber-400/10"
                  >
                    <span className="grid h-8 min-w-8 shrink-0 place-items-center rounded-lg bg-ink-900/[0.06] px-1.5 text-[12.5px] font-extrabold tabular-nums text-ink-900">
                      ×{row.quantity}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-bold text-ink-900">{row.name}</span>
                      <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink-500">
                        <span className="truncate">
                          {row.invoiceNumber} · {dayLabel(row.billDate)}
                        </span>
                        {row.onDue ? (
                          <span className="shrink-0 rounded-md bg-rose-50 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
                            Due
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <span className="shrink-0 text-[14px] font-bold tabular-nums text-ink-900">{formatINR(row.amount)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {rows.length > shown ? (
              <button
                type="button"
                onClick={() => setShown((n) => n + PAGE)}
                className="w-full border-t border-ink-100/70 py-3 text-[13px] font-bold text-[#8A5A00] dark:text-[#FFC53D]"
              >
                Show more ({rows.length - shown})
              </button>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
});
