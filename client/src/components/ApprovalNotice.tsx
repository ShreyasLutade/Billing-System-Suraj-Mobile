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
          key="approval-overlay"
          className="fixed inset-0 z-[80] flex items-center justify-center bg-ink-950/55 p-5 backdrop-blur-[3px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={dismiss}
        >
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="approval-notice-title"
            initial={{ opacity: 0, y: 24, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 380, damping: 28 }}
            onClick={(event) => event.stopPropagation()}
            className="relative w-full max-w-[340px] overflow-hidden rounded-[28px] bg-white px-6 pb-5 pt-7 text-center shadow-[0_30px_80px_-24px_rgba(16,25,40,0.6)] dark:bg-surface-elevated"
          >
            <button
              type="button"
              aria-label="Close"
              onClick={dismiss}
              className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full text-ink-400 transition hover:bg-ink-900/5 hover:text-ink-700"
            >
              <X className="h-4 w-4" />
            </button>
            <motion.span
              initial={{ rotate: -14, scale: 0.6 }}
              animate={{ rotate: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 340, damping: 12, delay: 0.08 }}
              className="relative mx-auto grid h-16 w-16 place-items-center rounded-[20px] bg-gradient-to-br from-[#FFD24D] to-[#F5A300] text-[#3B2600] shadow-[0_16px_30px_-14px_rgba(245,163,0,0.95)]"
            >
              <PackageCheck className="h-8 w-8" strokeWidth={2.1} />
              <span className="absolute -right-1.5 -top-1.5 grid h-6 min-w-[24px] place-items-center rounded-full bg-rose-500 px-1.5 text-[12px] font-bold text-white ring-[3px] ring-white dark:ring-surface-elevated">
                {units}
              </span>
            </motion.span>
            <p id="approval-notice-title" className="mt-4 font-display text-[19px] font-bold text-ink-900">
              New stock to approve
            </p>
            <p className="mt-1 text-[14px] leading-snug text-ink-500">
              {by} added {units} item{units === 1 ? "" : "s"}. Please approve.
            </p>
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => {
                dismiss();
                navigate("/approvals");
              }}
              className="mt-5 flex h-12 w-full items-center justify-center gap-1.5 rounded-2xl bg-ink-900 text-[15px] font-bold text-white transition hover:bg-ink-800 dark:bg-tide-400 dark:text-ink-50"
            >
              Review now
              <ArrowRight className="h-[18px] w-[18px]" strokeWidth={2.6} />
            </motion.button>
            <button
              type="button"
              onClick={dismiss}
              className="mt-2 h-10 w-full rounded-xl text-[14px] font-semibold text-ink-500 transition hover:bg-ink-900/5"
            >
              Later
            </button>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
