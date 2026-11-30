import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ChevronRight, Hourglass } from "lucide-react";
import { useStockApprovalCount } from "../hooks/useStockApprovals";

/**
 * Stock page: what's waiting for approval. Staff see their own ("waiting for
 * admin"), the admin sees everything with a tap to review.
 */
export function PendingApprovalStrip({ isAdmin }: { isAdmin: boolean }) {
  const { count } = useStockApprovalCount(true);
  const units = count?.units ?? 0;
  if (units <= 0) return null;

  const body = (
    <>
      <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-amber-400/25 text-amber-700 dark:text-amber-300">
        <Hourglass className="h-4 w-4" strokeWidth={2.3} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-bold text-ink-900">
          {units} item{units === 1 ? "" : "s"} waiting for {isAdmin ? "your" : "admin"} approval
        </span>
        <span className="block truncate text-[11.5px] text-ink-500">
          {isAdmin ? "Approve to add them to stock" : "They show in stock once the admin approves"}
        </span>
      </span>
      {isAdmin ? <ChevronRight className="h-4 w-4 shrink-0 text-ink-400" /> : null}
    </>
  );
  const className =
    "mb-3 flex items-center gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/80 px-3 py-2.5 dark:border-amber-400/25 dark:bg-amber-400/[0.07]";

  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
      {isAdmin ? (
        <Link to="/approvals" className={`${className} transition hover:bg-amber-100/70`}>
          {body}
        </Link>
      ) : (
        <div className={className} role="status">
          {body}
        </div>
      )}
    </motion.div>
  );
}
