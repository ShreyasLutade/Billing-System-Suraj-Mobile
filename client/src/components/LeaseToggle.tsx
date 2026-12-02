import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import { KeyRound } from "lucide-react";

/** Beside the New bill title: a small Lease switch; on = lease mode (orange theme). */
export function LeaseToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Lease mobile"
        onClick={() => onChange(!on)}
        className={clsx(
          "flex h-10 items-center gap-2 rounded-full pl-3 pr-1.5 text-[13.5px] font-bold transition-colors duration-500",
          on
            ? "lease-banner text-white"
            : "border border-amber-200 bg-white/90 text-amber-700 shadow-soft dark:border-amber-400/25 dark:bg-surface-elevated dark:text-amber-300",
        )}
      >
        <motion.span
          animate={on ? { rotate: [0, -20, 14, 0] } : { rotate: 0 }}
          transition={{ duration: 0.6 }}
          className="grid place-items-center"
        >
          <KeyRound className="h-4 w-4" strokeWidth={2.4} />
        </motion.span>
        Lease
        <span
          className={clsx(
            "flex h-7 w-12 items-center rounded-full p-0.5 transition-colors duration-300",
            on ? "justify-end bg-white/35" : "justify-start bg-amber-500/15",
          )}
        >
          <motion.span
            layout
            transition={{ type: "spring", stiffness: 600, damping: 32 }}
            className={clsx("block h-6 w-6 rounded-full shadow", on ? "bg-white" : "bg-gradient-to-br from-[#FFB020] to-[#F97316]")}
          />
        </span>
      </button>
      {/* A soft orange burst as the page turns into lease mode (outside the
          page, so it never makes the page scroll sideways). */}
      {createPortal(
      <AnimatePresence>
        {on ? (
          <motion.span
            key="burst"
            aria-hidden
            initial={{ opacity: 0, scale: 0.4 }}
            animate={{ opacity: [0, 0.9, 0], scale: [0.4, 2.4, 3.4] }}
            transition={{ duration: 0.9, ease: "easeOut" }}
            className="pointer-events-none fixed right-0 top-16 z-0 h-72 w-72 translate-x-1/3 rounded-full bg-[radial-gradient(circle,rgba(251,146,60,0.5),transparent_70%)]"
          />
        ) : null}
      </AnimatePresence>,
      document.body,
      )}
    </>
  );
}
