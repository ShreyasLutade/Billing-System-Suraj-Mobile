import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useDragControls } from "framer-motion";
import clsx from "clsx";
import { Check, ChevronDown, Loader2, Plus, Trash2, X } from "lucide-react";
import { api } from "../lib/api";
import { formatRupees } from "../lib/dueStatus";
import type { BonusBrand, ProfitBonusEntry } from "../types";

const GOLD = "linear-gradient(135deg,#FFE27A 0%,#FFB020 55%,#E8870C 100%)";

/** Brand colours: a small glossy badge for each. */
export const BRANDS: { key: BonusBrand; label: string; mark: string; badge: string; glow: string }[] = [
  { key: "VIVO", label: "Vivo", mark: "V", badge: "linear-gradient(145deg,#6D8BFF,#2F4BE0)", glow: "#4F6BFF" },
  { key: "OPPO", label: "Oppo", mark: "O", badge: "linear-gradient(145deg,#4BE0A0,#11935A)", glow: "#22C58B" },
  { key: "APPLE", label: "Apple", mark: "A", badge: "linear-gradient(145deg,#F4F6FA,#9AA4B5)", glow: "#C8D0DD" },
  { key: "OTHERS", label: "Others", mark: "+", badge: "linear-gradient(145deg,#FFE27A,#E8870C)", glow: "#FFB020" },
];
const brandOf = (k: BonusBrand) => BRANDS.find((b) => b.key === k) ?? BRANDS[3];

function Badge({ brand, size = 40 }: { brand: BonusBrand; size?: number }) {
  const b = brandOf(brand);
  return (
    <span
      className="relative grid shrink-0 place-items-center overflow-hidden rounded-[30%] font-display font-extrabold text-[#0B1220] shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_6px_14px_-6px_rgba(0,0,0,0.6)]"
      style={{ width: size, height: size, background: b.badge, fontSize: size * 0.46 }}
    >
      <span aria-hidden className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/50 to-transparent" />
      <span className="relative">{b.mark}</span>
    </span>
  );
}

/* ---------------- Add sheet ---------------- */

export function ProfitBonusSheet({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const drag = useDragControls();
  const [brand, setBrand] = useState<BonusBrand | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const value = Number(amount);
  const ready = Boolean(brand) && value > 0;

  async function save() {
    if (!brand || !(value > 0) || saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.addProfitBonus({ brand, amount: value, note: note.trim() || undefined });
      setDone(true);
      onSaved();
      window.setTimeout(onClose, 1100);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
      setSaving(false);
    }
  }

  return createPortal(
    <motion.div className="fixed inset-0 z-[80] flex items-end justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-[#050B16]/60 backdrop-blur-[3px]" onClick={onClose} />
      <motion.div
        role="dialog"
        aria-label="Add profit"
        className="relative w-full max-w-md overflow-hidden rounded-t-[30px] bg-gradient-to-b from-[#16233D] to-[#0B1220] pb-[max(1rem,env(safe-area-inset-bottom))] text-white shadow-[0_-20px_60px_-10px_rgba(0,0,0,0.6)]"
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: "spring", stiffness: 260, damping: 30 }}
        drag="y"
        dragListener={false}
        dragControls={drag}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.6 }}
        onDragEnd={(_, info) => {
          if (info.offset.y > 110 || info.velocity.y > 600) onClose();
        }}
      >
        <span aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-[#5CE0AE]/20 blur-3xl" />
        <span aria-hidden className="pointer-events-none absolute -left-20 top-40 h-52 w-52 rounded-full bg-[#FFB020]/10 blur-3xl" />

        <div className="relative touch-none px-5 pt-3" onPointerDown={(e) => drag.start(e)}>
          <span className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-white/25" />
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10.5px] font-bold uppercase tracking-[0.2em] text-[#5CE0AE]">Add profit</p>
              <h2 className="font-display text-[22px] font-bold leading-tight">Brand bonus</h2>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20">
              <X className="h-4 w-4" strokeWidth={2.6} />
            </button>
          </div>
        </div>

        <div className="relative space-y-3.5 px-5 pb-1 pt-4">
          {/* Brand */}
          <div className="grid grid-cols-4 gap-2">
            {BRANDS.map((b) => {
              const on = brand === b.key;
              return (
                <motion.button
                  key={b.key}
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => setBrand(b.key)}
                  aria-pressed={on}
                  className={clsx(
                    "relative flex flex-col items-center gap-1.5 rounded-2xl border px-1 pb-2.5 pt-3 outline-none transition",
                    on ? "border-[#FFC53D] bg-white/[0.14]" : "border-white/10 bg-white/[0.05] hover:bg-white/[0.09]",
                  )}
                  style={on ? { boxShadow: `0 0 0 3px ${b.glow}33, 0 10px 26px -10px ${b.glow}` } : undefined}
                >
                  <Badge brand={b.key} size={42} />
                  <span className={clsx("text-[12.5px] font-bold", on ? "text-white" : "text-white/70")}>{b.label}</span>
                  <AnimatePresence>
                    {on ? (
                      <motion.span
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        exit={{ scale: 0 }}
                        className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full text-[#2A1A00] shadow"
                        style={{ background: GOLD }}
                      >
                        <Check className="h-3 w-3" strokeWidth={4} />
                      </motion.span>
                    ) : null}
                  </AnimatePresence>
                </motion.button>
              );
            })}
          </div>

          {/* Amount */}
          <label className="flex items-center gap-2 rounded-2xl border border-white/15 bg-black/25 px-4 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition focus-within:border-[#5CE0AE] focus-within:shadow-[0_0_0_4px_rgba(92,224,174,0.18)]">
            <span className="font-display text-[26px] font-bold text-[#5CE0AE]">₹</span>
            <input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
              placeholder="0"
              aria-label="Profit amount"
              className="min-w-0 flex-1 bg-transparent font-display text-[32px] font-bold tabular-nums text-white outline-none placeholder:text-white/25"
            />
          </label>

          {/* Note */}
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={200}
            placeholder="Note (scheme, target, month…)"
            aria-label="Note"
            className="h-12 w-full rounded-2xl border border-white/15 bg-white/[0.06] px-4 text-[15px] font-medium text-white outline-none transition placeholder:text-white/35 focus:border-[#FFB020] focus:shadow-[0_0_0_4px_rgba(255,176,32,0.16)]"
          />

          {error ? <p className="rounded-xl bg-rose-500/15 px-3 py-2 text-sm text-rose-200">{error}</p> : null}

          <motion.button
            type="button"
            whileTap={ready ? { scale: 0.98 } : undefined}
            disabled={!ready || saving}
            onClick={save}
            className={clsx(
              "relative flex h-[54px] w-full items-center justify-center gap-2 overflow-hidden rounded-2xl text-[16px] font-extrabold transition",
              ready ? "text-[#2A1A00] shadow-[0_14px_30px_-10px_rgba(232,135,12,0.9)]" : "bg-white/10 text-white/40",
            )}
            style={ready ? { background: GOLD } : undefined}
          >
            {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" strokeWidth={3} />}
            {!brand ? "Pick a brand" : !(value > 0) ? "Write the amount" : `Add ${formatRupees(value)} to profit`}
          </motion.button>
        </div>

        <AnimatePresence>
          {done ? (
            <motion.div className="absolute inset-0 z-10 grid place-items-center bg-[#0B1220]/92 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <div className="flex flex-col items-center">
                <motion.span
                  initial={{ scale: 0, rotate: -40 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", stiffness: 380, damping: 18 }}
                  className="grid h-20 w-20 place-items-center rounded-full text-[#0B1220] shadow-[0_0_50px_rgba(92,224,174,0.6)]"
                  style={{ background: "linear-gradient(135deg,#9BF2CF,#22C58B)" }}
                >
                  <Check className="h-10 w-10" strokeWidth={3.6} />
                </motion.span>
                <p className="mt-4 font-display text-[22px] font-bold">Added to profit</p>
                <p className="mt-1 text-lg font-bold text-[#5CE0AE]">+{formatRupees(value)}</p>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </motion.div>
    </motion.div>,
    document.body,
  );
}

/* ---------------- Strip under the profit tile ---------------- */

/** Only appears once some bonus exists: a glass row with the total, tap to see and remove entries. */
export function BonusStrip({ items, onChanged }: { items: ProfitBonusEntry[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  if (!items.length) return null;
  const total = items.reduce((s, b) => s + b.amount, 0);
  const brands = [...new Set(items.map((b) => b.brand))];

  async function remove(id: string) {
    setBusy(id);
    try {
      await api.deleteProfitBonus(id);
      onChanged();
    } finally {
      setBusy(null);
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-2 w-full overflow-hidden rounded-xl border border-white/15 bg-gradient-to-b from-white/[0.12] to-white/[0.03] text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-md"
    >
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-3 px-3 py-2.5 outline-none">
        <span className="flex -space-x-2">
          {brands.map((b) => (
            <span key={b} className="rounded-[30%] ring-2 ring-[#0E1626]">
              <Badge brand={b} size={26} />
            </span>
          ))}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[10px] font-bold uppercase tracking-[0.14em] text-[#8EA0BC]">Brand bonus</span>
          <span className="block font-display text-[16px] font-bold leading-tight text-[#5CE0AE]">+{formatRupees(total)}</span>
        </span>
        <ChevronDown className={clsx("h-4 w-4 text-white/60 transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t border-white/10">
            {items.map((b) => (
              <li key={b.id} className="flex items-center gap-2.5 px-3 py-2">
                <Badge brand={b.brand} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold text-white">{brandOf(b.brand).label}{b.note ? ` · ${b.note}` : ""}</span>
                </span>
                <span className="text-[13.5px] font-bold tabular-nums text-[#5CE0AE]">+{formatRupees(b.amount)}</span>
                <button type="button" onClick={() => remove(b.id)} disabled={busy === b.id} aria-label="Remove bonus" className="grid h-7 w-7 place-items-center rounded-full text-white/50 transition hover:bg-white/10 hover:text-rose-300">
                  {busy === b.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                </button>
              </li>
            ))}
          </motion.ul>
        ) : null}
      </AnimatePresence>
    </motion.div>
  );
}
