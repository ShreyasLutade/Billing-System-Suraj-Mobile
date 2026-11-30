import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, PackageCheck, X } from "lucide-react";
import type { StockApprovalCount } from "../types";

const SEEN_KEY = "suraj-approvals-seen-at";

function readSeen() {
  try {
    return window.localStorage.getItem(SEEN_KEY) || "";
  } catch {
    return "";
  }
}

function writeSeen(value: string) {
  try {
    window.localStorage.setItem(SEEN_KEY, value);
  } catch {
    // Private mode: it just shows again next time.
  }
}

/**
 * Admin: when staff added stock since the admin last looked, a small card
 * slides in once ("New stock added. Please approve.") with a Review button.
 */
export function ApprovalNotice({ count }: { count: StockApprovalCount | null }) {
  const navigate = useNavigate();
  const location = useLocation();
  const onPage = location.pathname.startsWith("/approvals");
  const [seen, setSeen] = useState(readSeen);

  // Opening the Approvals page counts as seeing everything waiting.
  useEffect(() => {
    if (onPage && count?.latestAt && count.latestAt > seen) {
      writeSeen(count.latestAt);
      setSeen(count.latestAt);
    }
  }, [onPage, count?.latestAt, seen]);

  const show = Boolean(
    count && count.batches > 0 && count.latestAt && count.latestAt > seen && !onPage,
  );

  function dismiss() {
    if (!count?.latestAt) return;
    writeSeen(count.latestAt);
    setSeen(count.latestAt);
  }

  const units = count?.units ?? 0;
  const by = count?.latestBy || "Staff";

  return (
    <AnimatePresence>
      {show ? (
        <motion.div
          role="alertdialog"
          aria-label="New stock waiting for approval"
          initial={{ opacity: 0, y: -24, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -16, scale: 0.97 }}
          transition={{ type: "spring", stiffness: 420, damping: 30 }}
          className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+4rem)] z-[60] mx-auto max-w-md overflow-hidden rounded-[22px] border border-amber-200/80 bg-white shadow-[0_24px_60px_-20px_rgba(16,25,40,0.45)] dark:border-amber-400/25 dark:bg-surface-elevated sm:top-24"
        >
          <div className="flex items-start gap-3 p-4">
            <motion.span
              initial={{ rotate: -14, scale: 0.7 }}
              animate={{ rotate: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 360, damping: 12, delay: 0.1 }}
              className="relative grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#FFD24D] to-[#F5A300] text-[#3B2600] shadow-[0_10px_20px_-10px_rgba(245,163,0,0.9)]"
            >
              <PackageCheck className="h-[22px] w-[22px]" strokeWidth={2.2} />
              <span className="absolute -right-1 -top-1 flex h-3.5 w-3.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" />
                <span className="relative inline-flex h-3.5 w-3.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-surface-elevated" />
              </span>
            </motion.span>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-bold text-ink-900">New stock to approve</p>
              <p className="mt-0.5 text-[13px] leading-snug text-ink-500">
                {by} added {units} item{units === 1 ? "" : "s"}. Please approve.
              </p>
            </div>
            <button
              type="button"
              aria-label="Later"
              onClick={dismiss}
              className="-mr-1 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-400 transition hover:bg-ink-900/5 hover:text-ink-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] gap-2 px-4 pb-4">
            <button
              type="button"
              onClick={dismiss}
              className="h-10 rounded-xl bg-ink-900/[0.05] text-[13.5px] font-bold text-ink-600 transition hover:bg-ink-900/10 dark:bg-white/[0.07] dark:text-ink-700"
            >
              Later
            </button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => {
                dismiss();
                navigate("/approvals");
              }}
              className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-ink-900 text-[13.5px] font-bold text-white transition hover:bg-ink-800 dark:bg-tide-400 dark:text-ink-50"
            >
              Review now
              <ArrowRight className="h-4 w-4" strokeWidth={2.6} />
            </motion.button>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
