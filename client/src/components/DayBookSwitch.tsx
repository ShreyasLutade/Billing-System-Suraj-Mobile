import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BookOpenText, Check, Power, ReceiptText, UsersRound, Wallet } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { api } from "../lib/api";

const SPARKS = Array.from({ length: 18 }, (_, i) => {
  const angle = (i / 18) * Math.PI * 2;
  const dist = 120 + (i % 3) * 28;
  return { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist, size: 5 + (i % 4) * 2, delay: (i % 5) * 0.03 };
});

/**
 * Day book is off: a glowing book with what it does and "Activate". Tapping it
 * turns it on for the whole shop with a burst (rings, sparks, flip to a tick),
 * then shows the Day book.
 */
export function ActivateDayBook({ onDone }: { onDone: () => void }) {
  const { isAdmin } = useAuth();
  const [phase, setPhase] = useState<"off" | "saving" | "burst">("off");
  const [error, setError] = useState<string | null>(null);

  async function activate() {
    setPhase("saving");
    setError(null);
    try {
      await api.setDayBookSetting(true);
      setPhase("burst");
      window.setTimeout(onDone, 2100);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not turn it on");
      setPhase("off");
    }
  }

  const burst = phase === "burst";

  return (
    <div className="relative flex min-h-[70vh] flex-col items-center justify-center overflow-hidden rounded-[28px] px-5 py-10 text-center">
      {/* Background glow, flashes on activation */}
      <motion.div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_38%,rgba(251,191,36,0.28),transparent_62%)]"
        animate={burst ? { opacity: [0.6, 1, 0.75], scale: [1, 1.25, 1.1] } : { opacity: [0.55, 0.8, 0.55] }}
        transition={burst ? { duration: 0.9 } : { duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
      />

      <div className="relative grid h-[220px] w-[220px] place-items-center">
        {/* Slow dashed orbit while off */}
        <motion.span
          aria-hidden
          className="absolute inset-3 rounded-full border-2 border-dashed border-amber-400/50"
          animate={{ rotate: 360, opacity: burst ? 0 : 1 }}
          transition={{ rotate: { duration: 18, repeat: Infinity, ease: "linear" }, opacity: { duration: 0.3 } }}
        />
        {/* Shock rings */}
        {burst
          ? [0, 0.15, 0.3].map((delay) => (
              <motion.span
                key={delay}
                aria-hidden
                className="absolute h-28 w-28 rounded-full border-[3px] border-amber-400"
                initial={{ scale: 0.6, opacity: 0.9 }}
                animate={{ scale: 3.2, opacity: 0 }}
                transition={{ duration: 1.1, delay, ease: "easeOut" }}
              />
            ))
          : null}
        {/* Sparks */}
        {burst
          ? SPARKS.map((spark, i) => (
              <motion.span
                key={i}
                aria-hidden
                className="absolute rounded-full bg-gradient-to-br from-yellow-200 to-amber-500 shadow-[0_0_12px_rgba(251,191,36,0.9)]"
                style={{ width: spark.size, height: spark.size }}
                initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                animate={{ x: spark.x, y: spark.y, opacity: 0, scale: 0.3 }}
                transition={{ duration: 1, delay: 0.1 + spark.delay, ease: "easeOut" }}
              />
            ))
          : null}

        {/* The orb */}
        <motion.div
          className="relative grid h-32 w-32 place-items-center rounded-full bg-gradient-to-br from-[#FDE68A] via-[#F59E0B] to-[#B45309] text-white shadow-[0_24px_60px_-18px_rgba(217,119,6,0.95)]"
          animate={
            burst
              ? { scale: [1, 1.22, 1], rotateY: [0, 180, 360] }
              : phase === "saving"
                ? { scale: [1, 0.94, 1] }
                : { y: [0, -8, 0] }
          }
          transition={
            burst
              ? { duration: 1.1, ease: "easeInOut" }
              : phase === "saving"
                ? { duration: 0.6, repeat: Infinity }
                : { duration: 3, repeat: Infinity, ease: "easeInOut" }
          }
          style={{ transformPerspective: 600 }}
        >
          <span className="fx-sheen pointer-events-none absolute inset-0 rounded-full" />
          <span className="pointer-events-none absolute inset-2 rounded-full bg-gradient-to-b from-white/35 to-transparent" />
          <AnimatePresence mode="wait">
            {burst ? (
              <motion.span
                key="tick"
                initial={{ scale: 0, rotate: -40 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ delay: 0.55, type: "spring", stiffness: 320, damping: 14 }}
              >
                <Check className="h-14 w-14" strokeWidth={3.2} />
              </motion.span>
            ) : (
              <motion.span key="book" exit={{ scale: 0, opacity: 0 }} transition={{ duration: 0.25 }}>
                <BookOpenText className="h-14 w-14" strokeWidth={2.2} />
              </motion.span>
            )}
          </AnimatePresence>
        </motion.div>
      </div>

      <AnimatePresence mode="wait">
        {burst ? (
          <motion.div
            key="done"
            className="relative mt-2"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ delay: 0.6, type: "spring", stiffness: 220, damping: 20 }}
          >
            <h2 className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 bg-clip-text font-display text-[26px] font-bold text-transparent">
              Day book activated
            </h2>
            <p className="mt-1 text-[13px] text-ink-500">Opening today's book…</p>
          </motion.div>
        ) : (
          <motion.div key="off" className="relative mt-2 w-full max-w-sm" exit={{ opacity: 0, y: -10 }}>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-amber-600 dark:text-amber-400">Day book is off</p>
            <h2 className="mt-1 font-display text-[24px] font-bold leading-tight text-ink-900">Track every rupee of the day</h2>
            <ul className="mt-4 space-y-2 text-left">
              {[
                { icon: Wallet, text: "Who has the cash from every bill" },
                { icon: ReceiptText, text: "Today's business: cash, online, card" },
                { icon: UsersRound, text: "Everything each staff did, minute by minute" },
              ].map(({ icon: Icon, text }, i) => (
                <motion.li
                  key={text}
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.1 + i * 0.08 }}
                  className="flex items-center gap-2.5 rounded-2xl border border-ink-100 bg-white/80 px-3 py-2.5 text-[13px] font-semibold text-ink-800 backdrop-blur dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated/80"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
                    <Icon className="h-4 w-4" />
                  </span>
                  {text}
                </motion.li>
              ))}
            </ul>
            <p className="mt-3 text-[11.5px] text-ink-500">
              While it's on, New Bill asks who has the cash when cash is taken.
            </p>
            {error ? <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
            {!isAdmin ? (
              <p className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-semibold text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-300">
                Ask the owner to turn on the Day book.
              </p>
            ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={phase === "saving"}
              onClick={() => void activate()}
              className="fx-sheen relative mt-5 inline-flex h-14 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-gradient-to-r from-[#F59E0B] via-[#F97316] to-[#D97706] text-[16px] font-bold text-white shadow-[0_18px_36px_-14px_rgba(234,88,12,0.95)] disabled:opacity-70"
            >
              <Power className="h-5 w-5" strokeWidth={2.6} />
              {phase === "saving" ? "Activating…" : "Activate Day book"}
            </motion.button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Bottom of the Day book: turn it off for the shop (asks once more). */
export function TurnOffDayBook({ onOff }: { onOff: () => void }) {
  const { isAdmin } = useAuth();
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function turnOff() {
    setSaving(true);
    setError(null);
    try {
      await api.setDayBookSetting(false);
      onOff();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not turn it off");
      setSaving(false);
    }
  }

  if (!isAdmin) return null;

  return (
    <div className="mt-8 flex flex-col items-center">
      <AnimatePresence mode="wait" initial={false}>
        {asking ? (
          <motion.div
            key="ask"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="w-full rounded-2xl border border-rose-200 bg-rose-50/80 p-3.5 text-center dark:border-rose-400/30 dark:bg-rose-500/10"
          >
            <p className="text-[14px] font-bold text-ink-900">Turn off the Day book?</p>
            <p className="mt-0.5 text-[12px] text-ink-500">New Bill stops asking who has the cash. You can turn it on again anytime.</p>
            {error ? <p className="mt-2 text-[12px] text-rose-700">{error}</p> : null}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" className="btn-secondary !py-2.5" disabled={saving} onClick={() => setAsking(false)}>
                Keep on
              </button>
              <button
                type="button"
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-rose-700 disabled:opacity-60"
                disabled={saving}
                onClick={() => void turnOff()}
              >
                <Power className="h-4 w-4" />
                {saving ? "Turning off…" : "Turn off"}
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.button
            key="btn"
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setAsking(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-ink-200 bg-white/80 px-4 py-2 text-[12.5px] font-bold text-ink-600 transition hover:border-rose-300 hover:text-rose-600 dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated/80"
          >
            <Power className="h-3.5 w-3.5" />
            Turn off Day book
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
