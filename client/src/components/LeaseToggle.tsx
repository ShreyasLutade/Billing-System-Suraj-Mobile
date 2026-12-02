import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import { KeyRound } from "lucide-react";

type Wave = { key: number; x: number; y: number; r: number; on: boolean };

/**
 * Beside the New bill title: a small Lease switch. Switching it sends a
 * soft colour wave out from the switch across the screen, which then melts
 * into the page's new (orange / normal) background.
 */
export function LeaseToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const [wave, setWave] = useState<Wave | null>(null);

  function toggle() {
    const next = !on;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const box = ref.current?.getBoundingClientRect();
    if (box && !reduced) {
      const x = box.left + box.width - 22;
      const y = box.top + box.height / 2;
      const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
      setWave({ key: Date.now(), x, y, r, on: next });
    }
    onChange(next);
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
      {createPortal(
        <AnimatePresence>
          {wave ? (
            <motion.div
              key={wave.key}
              aria-hidden
              className="pointer-events-none fixed inset-0 z-[5]"
              style={{
                background: wave.on
                  ? "radial-gradient(circle at var(--wx) var(--wy), rgba(251,146,60,0.55), rgba(245,158,11,0.35) 45%, rgba(255,237,213,0.25) 75%)"
                  : "radial-gradient(circle at var(--wx) var(--wy), rgba(255,255,255,0.7), rgba(255,250,240,0.45) 60%)",
                ["--wx" as string]: `${wave.x}px`,
                ["--wy" as string]: `${wave.y}px`,
              }}
              initial={{ clipPath: `circle(0px at ${wave.x}px ${wave.y}px)`, opacity: 1 }}
              animate={{
                clipPath: `circle(${wave.r}px at ${wave.x}px ${wave.y}px)`,
                opacity: [1, 1, 0],
              }}
              transition={{
                clipPath: { duration: 0.9, ease: [0.22, 1, 0.36, 1] },
                opacity: { duration: 1.3, times: [0, 0.5, 1], ease: "easeOut" },
              }}
              onAnimationComplete={() => setWave((current) => (current?.key === wave.key ? null : current))}
            />
          ) : null}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
