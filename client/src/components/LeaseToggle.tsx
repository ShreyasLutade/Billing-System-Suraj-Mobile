import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import { KeyRound } from "lucide-react";

/** Top of New Bill: switch between a normal bill and giving a mobile on lease. */
export function LeaseToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="mb-4">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Lease mobile"
        onClick={() => onChange(!on)}
        className={clsx(
          "relative flex w-full items-center gap-3 overflow-hidden rounded-[18px] border p-3.5 text-left transition-colors duration-500",
          on
            ? "lease-banner border-transparent text-white"
            : "border-amber-200/80 bg-white/90 shadow-soft hover:border-amber-300 dark:border-amber-400/20 dark:bg-surface-elevated/90",
        )}
      >
        <motion.span
          animate={on ? { rotate: [0, -18, 14, 0], scale: [1, 1.15, 1] } : { rotate: 0, scale: 1 }}
          transition={{ duration: 0.7 }}
          className={clsx(
            "relative grid h-11 w-11 shrink-0 place-items-center rounded-xl",
            on ? "bg-white/20 text-white" : "bg-gradient-to-br from-[#FFB020] to-[#F97316] text-white shadow-[0_8px_16px_-8px_rgba(249,115,22,0.9)]",
          )}
        >
          <KeyRound className="h-5 w-5" strokeWidth={2.3} />
        </motion.span>
        <span className="relative min-w-0 flex-1">
          <span className="block font-display text-[16px] font-bold">
            {on ? "Lease mode is on" : "Lease mobile"}
          </span>
          <span className={clsx("block text-[12.5px]", on ? "text-white/85" : "text-ink-500")}>
            {on ? "Giving a stock mobile on lease · tap to go back to a bill" : "Give a mobile from stock on lease"}
          </span>
        </span>
        <span
          className={clsx(
            "relative h-7 w-12 shrink-0 rounded-full p-0.5 transition-colors duration-300",
            on ? "bg-white/35" : "bg-ink-900/10 dark:bg-white/15",
          )}
        >
          <motion.span
            layout
            transition={{ type: "spring", stiffness: 600, damping: 32 }}
            className={clsx("block h-6 w-6 rounded-full bg-white shadow", on ? "ml-auto" : "")}
          />
        </span>
      </button>
      <AnimatePresence>
        {on ? (
          <motion.div
            key="sparkle"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: [0, 1, 0], scale: [0.6, 1.6, 2.2] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.9, ease: "easeOut" }}
            className="pointer-events-none fixed left-1/2 top-1/3 z-0 h-64 w-64 -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(251,146,60,0.45),transparent_70%)]"
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}
