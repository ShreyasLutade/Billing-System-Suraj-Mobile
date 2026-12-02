import { useRef } from "react";
import { motion } from "framer-motion";
import clsx from "clsx";
import { KeyRound } from "lucide-react";

/**
 * Beside the New bill title: a small Lease switch. The page flips like a
 * card to the orange lease side (see CreateBillPage).
 */
export function LeaseToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const ref = useRef<HTMLButtonElement | null>(null);

  function toggle() {
    onChange(!on);
  }

  return (
    <>
      <button
        ref={ref}
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Lease mobile"
        onClick={toggle}
        className={clsx(
          "relative z-[1] flex h-10 items-center gap-2 rounded-full pl-3 pr-1.5 text-[13.5px] font-bold transition-[background-color,color,box-shadow] duration-700 ease-out",
          on
            ? "lease-pill text-white"
            : "border border-amber-200 bg-white/90 text-amber-700 shadow-soft dark:border-amber-400/25 dark:bg-surface-elevated dark:text-amber-300",
        )}
      >
        <motion.span
          animate={{ rotate: on ? 360 : 0 }}
          transition={{ type: "spring", stiffness: 120, damping: 16 }}
          className="grid place-items-center"
        >
          <KeyRound className="h-4 w-4" strokeWidth={2.4} />
        </motion.span>
        Lease
        <span
          className={clsx(
            "flex h-7 w-12 items-center rounded-full p-0.5 transition-colors duration-500",
            on ? "justify-end bg-white/30" : "justify-start bg-amber-500/15",
          )}
        >
          <motion.span
            layout
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className={clsx(
              "block h-6 w-6 rounded-full shadow transition-colors duration-500",
              on ? "bg-white" : "bg-gradient-to-br from-[#FFB020] to-[#F97316]",
            )}
          />
        </span>
      </button>
    </>
  );
}
