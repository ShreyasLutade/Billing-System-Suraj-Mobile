import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useDragControls } from "framer-motion";
import clsx from "clsx";
import { Check, Loader2, PackagePlus, Search, X } from "lucide-react";
import { api } from "../lib/api";
import { formatRupees } from "../lib/dueStatus";
import type { AddOnGroup } from "../types";
import { PhotoImg } from "./PhotoPicker";

const GOLD = "linear-gradient(135deg,#FFE27A 0%,#FFB020 55%,#E8870C 100%)";

type Pick = { price: string };

/**
 * New Bill "Add on": search the accessories in stock, tick the ones going with
 * the phone and the selling price glides in on the right. Cost is never shown.
 * The ticked ones are added inside the phone's card.
 */
export function AddOnSheet({
  phoneName,
  usedIds,
  onConfirm,
  onClose,
}: {
  phoneName: string;
  /** Stock ids already on this bill */
  usedIds: Set<string>;
  onConfirm: (picks: Array<{ stockId: string; rate: number }>) => Promise<void> | void;
  onClose: () => void;
}) {
  const [groups, setGroups] = useState<AddOnGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Record<string, Pick>>({});
  const [saving, setSaving] = useState(false);
  const drag = useDragControls();

  useEffect(() => {
    api
      .listAddOns()
      .then(({ data }) => setGroups(data))
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load accessories"));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const q = query.trim().toLowerCase();
  const rows = useMemo(
    () => (groups ?? []).filter((g) => !q || g.name.toLowerCase().includes(q)),
    [groups, q],
  );
  const leftOf = (g: AddOnGroup) => g.ids.filter((id) => !usedIds.has(id)).length;

  const chosen = Object.entries(picked);
  const missingPrice = chosen.some(([, p]) => !(Number(p.price) > 0));
  const ready = chosen.length > 0 && !missingPrice && !saving;
  const unitCount = chosen.length;

  function toggle(g: AddOnGroup) {
    if (leftOf(g) === 0) return;
    setPicked((cur) => {
      const next = { ...cur };
      if (next[g.name]) delete next[g.name];
      else next[g.name] = { price: "" };
      return next;
    });
  }

  const patch = (name: string, change: Partial<Pick>) =>
    setPicked((cur) => (cur[name] ? { ...cur, [name]: { ...cur[name], ...change } } : cur));

  async function confirm() {
    if (!ready || !groups) return;
    setSaving(true);
    setError(null);
    try {
      const picks: Array<{ stockId: string; rate: number }> = [];
      for (const [name, p] of chosen) {
        const g = groups.find((x) => x.name === name);
        if (!g) continue;
        const free = g.ids.filter((id) => !usedIds.has(id)).slice(0, 1);
        for (const id of free) picks.push({ stockId: id, rate: Number(p.price) });
      }
      await onConfirm(picks);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add");
      setSaving(false);
    }
  }

  return createPortal(
    <motion.div className="fixed inset-0 z-[80] flex items-end justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-[#050B16]/55 backdrop-blur-[3px]" onClick={onClose} />
      <motion.div
        role="dialog"
        aria-label="Add on"
        className="relative flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[30px] bg-[#FBF9F4] shadow-[0_-20px_60px_-10px_rgba(0,0,0,0.5)] dark:bg-surface-elevated"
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
        <div className="relative touch-none overflow-hidden bg-gradient-to-br from-[#12203A] to-[#0B1220] px-5 pb-3.5 pt-3 text-white" onPointerDown={(e) => drag.start(e)}>
          <span aria-hidden className="pointer-events-none absolute -right-14 -top-16 h-44 w-44 rounded-full bg-[#FFB020]/25 blur-3xl" />
          <span className="mx-auto mb-2.5 block h-1.5 w-10 rounded-full bg-white/30" />
          <div className="relative flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl text-[#2A1A00]" style={{ background: GOLD }}>
              <PackagePlus className="h-5 w-5" strokeWidth={2.3} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.2em] text-[#FFC53D]">Add on</p>
              <h2 className="truncate font-display text-[18px] font-bold leading-tight">With {phoneName || "this phone"}</h2>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20">
              <X className="h-4 w-4" strokeWidth={2.6} />
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="border-b border-ink-100 bg-white px-4 py-2.5">
          <label className="flex h-12 items-center gap-2.5 rounded-2xl border border-ink-200 bg-[#FBF9F4] px-3.5 transition focus-within:border-[#E8870C] focus-within:bg-white focus-within:shadow-[0_0_0_4px_rgba(255,176,32,0.18)]">
            <Search className="h-[18px] w-[18px] text-ink-400" strokeWidth={2.4} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search accessory…"
              aria-label="Search accessory"
              className="min-w-0 flex-1 bg-transparent text-[16px] font-semibold text-ink-900 outline-none placeholder:font-medium placeholder:text-ink-400"
            />
            {query ? (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="grid h-6 w-6 place-items-center rounded-full bg-ink-200/70 text-ink-600">
                <X className="h-3.5 w-3.5" strokeWidth={3} />
              </button>
            ) : null}
          </label>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3 pt-3">
          {error ? <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
          {groups === null && !error ? (
            <div className="grid place-items-center py-14 text-ink-400">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : null}
          {groups && !rows.length ? (
            <p className="py-12 text-center text-sm text-ink-500">{groups.length ? "No accessory with that name." : "No accessories in stock yet."}</p>
          ) : null}
          <ul className="space-y-2">
            {rows.map((g, i) => {
              const left = leftOf(g);
              const on = picked[g.name];
              const none = left === 0;
              return (
                <motion.li key={g.name} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.03 }}>
                  <div
                    className={clsx(
                      "flex items-center gap-2.5 rounded-[20px] border bg-white p-2.5 shadow-[0_10px_24px_-18px_rgba(11,18,32,0.5)] transition-colors",
                      on ? "border-[#FFB020] bg-[#FFFBEF]" : "border-ink-100",
                      none && "opacity-50",
                    )}
                  >
                    {/* tick + details (tap anywhere here to tick) */}
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={Boolean(on)}
                      disabled={none}
                      onClick={() => toggle(g)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left outline-none"
                    >
                      <span
                        className={clsx(
                          "grid h-7 w-7 shrink-0 place-items-center rounded-lg border-2 transition",
                          on ? "border-transparent text-[#2A1A00]" : "border-ink-200 bg-white text-transparent",
                        )}
                        style={on ? { background: GOLD } : undefined}
                      >
                        <Check className="h-4 w-4" strokeWidth={3.6} />
                      </span>
                      <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-ink-900/[0.06] ring-1 ring-ink-100">
                        {g.photoId ? <PhotoImg id={g.photoId} size="thumb" className="h-full w-full object-cover" /> : <PackagePlus className="h-4 w-4 text-ink-400" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14.5px] font-bold leading-tight text-ink-900">{g.name}</span>
                        <span className="mt-0.5 block truncate text-[11.5px] text-ink-500">
                          {none ? "All added" : `${left} in stock`}
                          {g.lastPrice ? ` · last ${formatRupees(g.lastPrice)}` : ""}
                        </span>
                      </span>
                    </button>

                    {/* selling price glides in from the right */}
                    <AnimatePresence initial={false}>
                      {on ? (
                        <motion.div
                          key="price"
                          className="flex shrink-0 items-center overflow-hidden"
                          initial={{ width: 0, opacity: 0, x: 40 }}
                          animate={{ width: 112, opacity: 1, x: 0 }}
                          exit={{ width: 0, opacity: 0, x: 40 }}
                          transition={{ type: "spring", stiffness: 340, damping: 32 }}
                        >
                          <label className="flex h-10 w-[112px] items-center gap-1 rounded-xl border-2 border-[#FFB020] bg-white px-2.5 shadow-[0_0_0_3px_rgba(255,176,32,0.18)]">
                            <span className="text-sm font-bold text-ink-400">₹</span>
                            <input
                              autoFocus
                              inputMode="decimal"
                              value={on.price}
                              onChange={(e) => patch(g.name, { price: e.target.value.replace(/[^0-9.]/g, "").slice(0, 8) })}
                              placeholder="Price"
                              aria-label={`Selling price of ${g.name}`}
                              className="min-w-0 flex-1 bg-transparent text-[16px] font-bold tabular-nums text-ink-900 outline-none placeholder:text-xs placeholder:font-medium placeholder:text-ink-300"
                            />
                          </label>
                        </motion.div>
                      ) : null}
                    </AnimatePresence>
                  </div>
                </motion.li>
              );
            })}
          </ul>
        </div>

        <div className="border-t border-ink-100 bg-white/90 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
          <motion.button
            type="button"
            whileTap={ready ? { scale: 0.98 } : undefined}
            disabled={!ready}
            onClick={() => void confirm()}
            className={clsx(
              "fx-sheen relative inline-flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl text-[15px] font-bold transition",
              ready ? "bg-gradient-to-b from-[#1A2A45] to-[#0B1220] text-[#FFC53D] shadow-[0_14px_28px_-14px_rgba(11,18,32,0.9)]" : "cursor-not-allowed bg-ink-100 text-ink-400",
            )}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" strokeWidth={3} />}
            {!chosen.length ? "Tick the accessories" : missingPrice ? "Write the selling price" : `Add ${unitCount} to the bill`}
          </motion.button>
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
