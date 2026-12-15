import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useDragControls } from "framer-motion";
import clsx from "clsx";
import { Check, Loader2, PackagePlus, Plus, Search, X } from "lucide-react";
import { api } from "../lib/api";
import { formatRupees } from "../lib/dueStatus";
import type { AddOnGroup } from "../types";
import { PhotoImg } from "./PhotoPicker";

const GOLD = "linear-gradient(135deg,#FFE27A 0%,#FFB020 55%,#E8870C 100%)";

/**
 * New Bill "Add on": pick accessories from stock. Each tap puts one unit on the
 * bill as its own line (no price here: the selling price is typed on the line).
 * Cost is never shown.
 */
export function AddOnSheet({
  phoneName,
  usedIds,
  onAdd,
  onClose,
}: {
  phoneName: string;
  /** Stock ids already on this bill */
  usedIds: Set<string>;
  onAdd: (stockId: string, name: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const [groups, setGroups] = useState<AddOnGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [added, setAdded] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [pulse, setPulse] = useState<string | null>(null);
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
  const total = Object.values(added).reduce((a, b) => a + b, 0);

  async function add(group: AddOnGroup) {
    const nextId = group.ids.find((id) => !usedIds.has(id));
    if (!nextId || busy) return;
    setBusy(group.name);
    try {
      await onAdd(nextId, group.name);
      setAdded((a) => ({ ...a, [group.name]: (a[group.name] ?? 0) + 1 }));
      setPulse(group.name);
      window.setTimeout(() => setPulse((p) => (p === group.name ? null : p)), 700);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add");
    } finally {
      setBusy(null);
    }
  }

  return createPortal(
    <motion.div className="fixed inset-0 z-[80] flex items-end justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-[#050B16]/55 backdrop-blur-[3px]" onClick={onClose} />
      <motion.div
        role="dialog"
        aria-label="Add on"
        className="relative flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[30px] bg-[#FBF9F4] shadow-[0_-20px_60px_-10px_rgba(0,0,0,0.5)] dark:bg-surface-elevated"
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
        <div className="relative touch-none overflow-hidden bg-gradient-to-br from-[#12203A] to-[#0B1220] px-5 pb-4 pt-3 text-white" onPointerDown={(e) => drag.start(e)}>
          <span aria-hidden className="pointer-events-none absolute -right-14 -top-16 h-44 w-44 rounded-full bg-[#FFB020]/25 blur-3xl" />
          <span className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-white/30" />
          <div className="relative flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-[#2A1A00]" style={{ background: GOLD }}>
              <PackagePlus className="h-5 w-5" strokeWidth={2.3} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.2em] text-[#FFC53D]">Add on</p>
              <h2 className="truncate font-display text-[19px] font-bold leading-tight">With {phoneName || "this phone"}</h2>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20">
              <X className="h-4 w-4" strokeWidth={2.6} />
            </button>
          </div>
          <label className="relative mt-3.5 flex h-11 items-center gap-2 rounded-2xl bg-white/10 px-3.5 ring-1 ring-white/10 transition focus-within:bg-white/15 focus-within:ring-[#FFC53D]/60">
            <Search className="h-4 w-4 text-white/50" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search accessory"
              className="min-w-0 flex-1 bg-transparent text-[15px] font-medium text-white outline-none placeholder:text-white/40"
            />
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
              const left = g.ids.filter((id) => !usedIds.has(id)).length;
              const n = added[g.name] ?? 0;
              const none = left === 0;
              return (
                <motion.li key={g.name} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.03 }}>
                  <button
                    type="button"
                    disabled={none || busy !== null}
                    onClick={() => void add(g)}
                    className={clsx(
                      "flex w-full items-center gap-3 rounded-[20px] border bg-white p-2.5 text-left shadow-[0_10px_24px_-18px_rgba(11,18,32,0.5)] transition active:scale-[0.99]",
                      n > 0 ? "border-[#FFB020]/60" : "border-ink-100",
                      none && "opacity-50",
                    )}
                  >
                    <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-ink-900/[0.06] ring-1 ring-ink-100">
                      {g.photoId ? <PhotoImg id={g.photoId} size="thumb" className="h-full w-full object-cover" /> : <PackagePlus className="h-5 w-5 text-ink-400" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-bold text-ink-900">{g.name}</span>
                      <span className="mt-0.5 block text-[12px] text-ink-500">
                        {left} in stock{g.lastPrice ? ` · last sold ${formatRupees(g.lastPrice)}` : ""}
                      </span>
                    </span>
                    <span className="relative grid h-10 w-10 shrink-0 place-items-center">
                      <AnimatePresence>
                        {pulse === g.name ? (
                          <motion.span
                            key="p"
                            aria-hidden
                            className="absolute inset-0 rounded-full border-2 border-[#FFB020]"
                            initial={{ scale: 0.8, opacity: 0.9 }}
                            animate={{ scale: 1.9, opacity: 0 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.65 }}
                          />
                        ) : null}
                      </AnimatePresence>
                      <span className={clsx("grid h-10 w-10 place-items-center rounded-full text-[#2A1A00]", none && "!bg-ink-100 text-ink-400")} style={none ? undefined : { background: GOLD }}>
                        {busy === g.name ? <Loader2 className="h-4 w-4 animate-spin" /> : n > 0 && pulse !== g.name ? <span className="text-[13px] font-bold">×{n}</span> : <Plus className="h-5 w-5" strokeWidth={2.8} />}
                      </span>
                    </span>
                  </button>
                </motion.li>
              );
            })}
          </ul>
        </div>

        <div className="border-t border-ink-100 bg-white/90 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
          <motion.button
            type="button"
            whileTap={{ scale: 0.98 }}
            onClick={onClose}
            className="fx-sheen relative inline-flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-gradient-to-b from-[#1A2A45] to-[#0B1220] text-[15px] font-bold text-[#FFC53D] shadow-[0_14px_28px_-14px_rgba(11,18,32,0.9)]"
          >
            <Check className="h-4 w-4" strokeWidth={3} />
            {total ? `Done · ${total} added to the bill` : "Done"}
          </motion.button>
          {total ? <p className="mt-1.5 text-center text-[11.5px] text-ink-500">Type each selling price on its line.</p> : null}
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
