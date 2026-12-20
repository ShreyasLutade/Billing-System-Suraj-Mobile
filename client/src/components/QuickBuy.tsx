import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useDragControls } from "framer-motion";
import clsx from "clsx";
import { Camera, Check, Minus, Plus, RotateCcw, X, Zap } from "lucide-react";
import { api } from "../lib/api";
import { compressForUpload, discardPhoto, uploadPhoto } from "../lib/photos";

/** Tells the owner's bell to look again (also fires when the owner buys on their own phone). */
export const QUICK_BUY_EVENT = "quickbuy:changed";

export const QUICK_BUY_SHOPS = ["Pankaj Shopee", "Babu Mobile", "Tally"] as const;

const GOLD = "linear-gradient(135deg,#FFE27A 0%,#FFB020 55%,#E8870C 100%)";

/* ---------------- Header button ---------------- */

/** Camera button for the header: a navy lens with a slowly circling gold light. */
export function QuickBuyButton({ onClick }: { onClick: () => void }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.92 }}
      onClick={onClick}
      aria-label="Quick buy"
      title="Quick buy: photo, name, quantity"
      className="relative block h-9 w-9 shrink-0 overflow-hidden rounded-[13px] p-[1.5px] shadow-[0_8px_18px_-8px_rgba(232,135,12,0.9)] outline-none focus-visible:ring-2 focus-visible:ring-[#FFB020] sm:h-11 sm:w-11 sm:rounded-2xl"
    >
      <motion.span
        aria-hidden
        className="absolute -inset-[70%]"
        style={{ background: "conic-gradient(from 0deg,#FFE27A,#FFB020 22%,rgba(255,176,32,0) 46%,rgba(255,176,32,0) 70%,#FFE27A)" }}
        animate={{ rotate: 360 }}
        transition={{ duration: 5.5, repeat: Infinity, ease: "linear" }}
      />
      <span className="relative grid h-full w-full place-items-center rounded-[11.5px] bg-gradient-to-b from-[#1A2A45] to-[#0B1220] text-[#FFC53D] sm:rounded-[14px]">
        <Camera className="h-[17px] w-[17px] sm:h-5 sm:w-5" strokeWidth={2.1} />
        <Zap className="absolute right-[5px] top-[5px] h-2.5 w-2.5 fill-[#FFE27A] text-[#FFE27A] sm:right-[7px] sm:top-[7px]" strokeWidth={0} />
      </span>
    </motion.button>
  );
}

/* ---------------- Capture sheet ---------------- */

type Shot = { previewUrl: string; id?: string; progress: number; status: "uploading" | "done" | "error"; blob: Blob };

export function QuickBuySheet({ onClose }: { onClose: () => void }) {
  const [shot, setShot] = useState<Shot | null>(null);
  const [flash, setFlash] = useState(0);
  const [shop, setShop] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [qtyText, setQtyText] = useState("1");
  const [names, setNames] = useState<{ name: string; inStock: number; lastPrice: number; lastSupplier: string | null }[]>([]);
  const [picked, setPicked] = useState(false);
  const [phase, setPhase] = useState<"form" | "saving" | "done">("form");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ name: string; qty: number } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const idRef = useRef<string | undefined>(undefined);
  const savedRef = useRef(false);
  const drag = useDragControls();

  const qty = Math.max(0, Math.min(200, parseInt(qtyText, 10) || 0));

  useEffect(() => {
    api.listAccessoryDetails().then(({ data }) => setNames(data)).catch(() => undefined);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function close() {
    // A photo that was never saved with a quick buy is removed.
    if (!savedRef.current && idRef.current) discardPhoto(idRef.current);
    onClose();
  }

  async function takePhoto(file: File) {
    if (idRef.current) discardPhoto(idRef.current);
    idRef.current = undefined;
    setError(null);
    const blob = await compressForUpload(file);
    const previewUrl = URL.createObjectURL(blob);
    setFlash((n) => n + 1);
    setShot({ previewUrl, progress: 0, status: "uploading", blob });
    void send(blob, previewUrl);
  }

  async function send(blob: Blob, previewUrl: string) {
    setShot({ previewUrl, progress: 0, status: "uploading", blob });
    try {
      const id = await uploadPhoto(blob, (p) =>
        setShot((s) => (s && s.previewUrl === previewUrl ? { ...s, progress: p } : s)),
      );
      idRef.current = id;
      setShot((s) => (s && s.previewUrl === previewUrl ? { ...s, id, status: "done", progress: 1 } : s));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
      setShot((s) => (s && s.previewUrl === previewUrl ? { ...s, status: "error" } : s));
    }
  }

  const trimmed = name.trim();
  const suggestions = useMemo(() => {
    if (!names.length || !trimmed) return [];
    const q = trimmed.toLowerCase();
    const starts = names.filter((n) => n.name.toLowerCase().startsWith(q));
    const rest = names.filter((n) => !n.name.toLowerCase().startsWith(q) && n.name.toLowerCase().includes(q));
    return [...starts, ...rest].slice(0, 4);
  }, [names, trimmed]);

  const ready = Boolean(shop) && shot?.status === "done" && trimmed.length >= 2 && qty >= 1;

  async function save() {
    if (!ready || !shot?.id || !shop) return;
    setPhase("saving");
    setError(null);
    try {
      await api.createQuickBuy({ name: trimmed, quantity: qty, shop: shop as string, photoIds: [shot.id] });
      savedRef.current = true;
      setSaved({ name: trimmed, qty });
      setPhase("done");
      window.dispatchEvent(new Event(QUICK_BUY_EVENT));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
      setPhase("form");
    }
  }

  function again() {
    savedRef.current = false;
    idRef.current = undefined;
    setShot(null);
    setName("");
    setPicked(false);
    setQtyText("1");
    setSaved(null);
    setError(null);
    setPhase("form");
  }

  const step = (by: number) => setQtyText(String(Math.max(1, Math.min(200, (qty || 1) + by))));

  return createPortal(
    <motion.div
      className="fixed inset-0 z-[80] flex items-end justify-center"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <button type="button" aria-label="Close" className="absolute inset-0 bg-[#050B16]/70 backdrop-blur-[4px]" onClick={close} />
      <motion.div
        role="dialog"
        aria-label="Quick buy"
        className="relative flex max-h-[95dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[32px] bg-[#0B1220] text-white shadow-[0_-20px_60px_-10px_rgba(0,0,0,0.6)]"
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
          if (info.offset.y > 110 || info.velocity.y > 600) close();
        }}
      >
        {/* glow */}
        <span aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[#FFB020]/20 blur-3xl" />
        <span aria-hidden className="pointer-events-none absolute -left-24 bottom-10 h-56 w-56 rounded-full bg-[#2B5BFF]/15 blur-3xl" />

        <div className="relative touch-none px-5 pb-2 pt-3" onPointerDown={(e) => drag.start(e)}>
          <span className="mx-auto mb-2.5 block h-1.5 w-10 rounded-full bg-white/25" />
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.22em] text-[#FFC53D]">Quick buy</p>
              <h2 className="font-display text-[20px] font-bold leading-tight">Bought something nearby?</h2>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20"
            >
              <X className="h-4 w-4" strokeWidth={2.6} />
            </button>
          </div>
        </div>

        <div className="relative overflow-y-auto overscroll-contain px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void takePhoto(file);
            }}
          />

          {/* Shop */}
          <div className="mb-3.5">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.2em] text-white/55">Bought from</p>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
              {QUICK_BUY_SHOPS.map((label) => {
                const on = shop === label;
                return (
                  <motion.button
                    key={label}
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => setShop(label)}
                    aria-pressed={on}
                    className={clsx(
                      "flex h-11 items-center justify-center whitespace-nowrap rounded-2xl px-1 text-[12.5px] font-extrabold outline-none transition",
                      on ? "text-[#2A1A00] shadow-[0_10px_22px_-10px_rgba(255,176,32,0.95)]" : "border border-white/10 bg-white/[0.06] text-white/75 hover:text-white",
                    )}
                    style={on ? { background: GOLD } : undefined}
                  >
                    {label}
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Photo tile + name */}
          <div className="flex items-end gap-3">
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => (shot?.status === "error" ? void send(shot.blob, shot.previewUrl) : fileRef.current?.click())}
              aria-label={shot ? "Retake photo" : "Take a photo"}
              className={clsx(
                "relative grid h-[88px] w-[88px] shrink-0 place-items-center overflow-hidden rounded-[24px] outline-none transition",
                shot ? "ring-2 ring-[#FFC53D]/80" : "border-[1.5px] border-dashed border-[#FFC53D]/60 bg-white/[0.05]",
              )}
            >
              {shot ? (
                <motion.img
                  key={shot.previewUrl}
                  src={shot.previewUrl}
                  alt="Accessory"
                  className="absolute inset-0 h-full w-full object-cover"
                  initial={{ scale: 1.25, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 200, damping: 20 }}
                />
              ) : (
                <span className="flex flex-col items-center gap-1 text-[#FFC53D]">
                  <motion.span
                    animate={{ scale: [1, 1.12, 1] }}
                    transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
                    className="grid h-9 w-9 place-items-center rounded-full text-[#2A1A00]"
                    style={{ background: GOLD }}
                  >
                    <Camera className="h-[18px] w-[18px]" strokeWidth={2.4} />
                  </motion.span>
                  <span className="text-[11px] font-bold">Photo</span>
                </span>
              )}
              {shot?.status === "uploading" ? (
                <span className="absolute inset-0 grid place-items-center bg-black/45">
                  <span className="text-[13px] font-bold text-white">{Math.round(shot.progress * 100)}%</span>
                </span>
              ) : null}
              {shot?.status === "done" ? (
                <span className="absolute bottom-1.5 right-1.5 grid h-5 w-5 place-items-center rounded-full bg-[#FFC53D] text-[#2A1A00] shadow">
                  <Check className="h-3 w-3" strokeWidth={3.6} />
                </span>
              ) : null}
              {shot?.status === "error" ? (
                <span className="absolute inset-0 grid place-items-center bg-rose-600/80 text-center text-[10.5px] font-bold leading-tight text-white">
                  <span className="flex flex-col items-center gap-0.5">
                    <RotateCcw className="h-4 w-4" strokeWidth={2.6} />
                    Retry
                  </span>
                </span>
              ) : null}
              {flash > 0 ? (
                <motion.span
                  key={flash}
                  aria-hidden
                  className="pointer-events-none absolute inset-0 bg-white"
                  initial={{ opacity: 0.95 }}
                  animate={{ opacity: 0 }}
                  transition={{ duration: 0.5, ease: "easeOut" }}
                />
              ) : null}
            </motion.button>

            <div className="min-w-0 flex-1">
              <label htmlFor="qb-name" className="block text-[10.5px] font-bold uppercase tracking-[0.2em] text-white/55">
                What did you buy
              </label>
              <input
                id="qb-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setPicked(false);
                }}
                placeholder="e.g. Type-C cable"
                autoComplete="off"
                className="mt-1.5 h-[52px] w-full rounded-2xl border border-white/10 bg-white/[0.06] px-3.5 text-[16px] font-semibold text-white outline-none transition placeholder:font-normal placeholder:text-white/30 focus:border-[#FFC53D]/70 focus:bg-white/[0.09] focus:shadow-[0_0_0_4px_rgba(255,197,61,0.12)]"
              />
            </div>
          </div>

          <AnimatePresence initial={false}>
            {suggestions.length && !picked ? (
              <motion.div
                key="sugg"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18 }}
                className="overflow-hidden"
              >
                <ul className="mt-2.5 divide-y divide-white/[0.07] overflow-hidden rounded-2xl border border-white/10 bg-white/[0.05]">
                  {suggestions.map((n) => (
                    <li key={n.name}>
                      <button
                        type="button"
                        onClick={() => {
                          setName(n.name);
                          setPicked(true);
                        }}
                        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition active:bg-white/10"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14.5px] font-bold text-white">{n.name}</span>
                          <span className="mt-0.5 block truncate text-[11.5px] font-medium text-white/50">
                            {n.inStock > 0 ? `${n.inStock} in stock` : "Out of stock"}
                            {n.lastSupplier ? ` · ${n.lastSupplier}` : ""}
                          </span>
                        </span>
                        {n.lastPrice > 0 ? (
                          <span className="shrink-0 rounded-full bg-[#FFC53D]/15 px-2.5 py-1 text-[12px] font-extrabold text-[#FFC53D]">
                            ₹{Math.round(n.lastPrice).toLocaleString("en-IN")}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              </motion.div>
            ) : null}
          </AnimatePresence>

          {/* Quantity */}
          <div className="mt-3.5 flex items-center gap-2.5">
            <div className="flex h-[52px] min-w-0 flex-1 items-center gap-1 rounded-2xl border border-white/10 bg-white/[0.05] p-1">
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                onClick={() => step(-1)}
                aria-label="One less"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
              >
                <Minus className="h-4 w-4" strokeWidth={2.8} />
              </motion.button>
              <input
                inputMode="numeric"
                value={qtyText}
                onChange={(e) => setQtyText(e.target.value.replace(/\D/g, "").slice(0, 3))}
                aria-label="Quantity"
                className="h-11 min-w-0 flex-1 bg-transparent text-center font-display text-[26px] font-bold tabular-nums text-white outline-none"
              />
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                onClick={() => step(1)}
                aria-label="One more"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[#2A1A00]"
                style={{ background: GOLD }}
              >
                <Plus className="h-4 w-4" strokeWidth={3} />
              </motion.button>
            </div>
          </div>
          <div className="mt-2 flex gap-1.5 pl-[66px]">
            {[2, 5, 10, 12, 20].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setQtyText(String(n))}
                className={clsx(
                  "h-7 flex-1 rounded-full text-[12px] font-bold transition",
                  qty === n ? "bg-[#FFC53D] text-[#2A1A00]" : "border border-white/10 bg-white/[0.06] text-white/75 hover:text-white",
                )}
              >
                {n}
              </button>
            ))}
          </div>

          {error ? <p className="mt-3 rounded-xl bg-rose-500/15 px-3 py-2 text-[12.5px] font-semibold text-rose-200">{error}</p> : null}

          <motion.button
            type="button"
            whileTap={ready ? { scale: 0.98 } : undefined}
            disabled={!ready || phase === "saving"}
            onClick={() => void save()}
            className={clsx(
              "fx-sheen relative mt-4 inline-flex h-[52px] w-full items-center justify-center gap-2 overflow-hidden rounded-2xl text-[16px] font-bold transition",
              ready ? "text-[#2A1A00] shadow-[0_16px_32px_-14px_rgba(255,176,32,0.95)]" : "cursor-not-allowed bg-white/10 text-white/35",
            )}
            style={ready ? { background: GOLD } : undefined}
          >
            <Zap className="h-5 w-5" strokeWidth={2.6} />
            {phase === "saving" ? "Adding…" : !shop ? "Pick the shop" : !shot ? "Take the photo first" : trimmed.length < 2 ? "Write the name" : "Add to stock"}
          </motion.button>
        </div>

        {/* Success */}
        <AnimatePresence>
          {phase === "done" && saved ? (
            <motion.div
              key="done"
              className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#0B1220]/95 px-8 text-center backdrop-blur-sm"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <div className="relative grid h-40 w-40 place-items-center">
                {[0, 0.18, 0.36].map((d) => (
                  <motion.span
                    key={d}
                    aria-hidden
                    className="absolute h-20 w-20 rounded-full border-[3px] border-[#FFC53D]"
                    initial={{ scale: 0.6, opacity: 0.9 }}
                    animate={{ scale: 2.6, opacity: 0 }}
                    transition={{ duration: 1.1, delay: d, ease: "easeOut" }}
                  />
                ))}
                {Array.from({ length: 14 }, (_, i) => {
                  const a = (i / 14) * Math.PI * 2;
                  const r = 62 + (i % 3) * 14;
                  return (
                    <motion.span
                      key={i}
                      aria-hidden
                      className="absolute h-1.5 w-1.5 rounded-full bg-[#FFE27A] shadow-[0_0_10px_rgba(255,197,61,0.9)]"
                      initial={{ x: 0, y: 0, opacity: 1 }}
                      animate={{ x: Math.cos(a) * r, y: Math.sin(a) * r, opacity: 0, scale: 0.3 }}
                      transition={{ duration: 0.9, delay: 0.12, ease: "easeOut" }}
                    />
                  );
                })}
                <motion.span
                  className="relative grid h-24 w-24 place-items-center rounded-full text-[#2A1A00] shadow-[0_22px_50px_-14px_rgba(255,176,32,0.95)]"
                  style={{ background: GOLD }}
                  initial={{ scale: 0.3, rotate: -30 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", stiffness: 260, damping: 15 }}
                >
                  <Check className="h-12 w-12" strokeWidth={3.4} />
                </motion.span>
              </div>
              <motion.h3 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }} className="mt-3 font-display text-[26px] font-bold">
                Added to stock
              </motion.h3>
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }} className="mt-1 text-[15px] font-semibold text-[#FFD36B]">
                {saved.qty} × {saved.name}
              </motion.p>
              <p className="mt-1 text-[12.5px] text-white/50">The owner will add the price.</p>
              <div className="mt-7 grid w-full max-w-xs grid-cols-2 gap-2.5">
                <button type="button" onClick={again} className="h-12 rounded-2xl border border-white/15 bg-white/5 text-[14px] font-bold text-white transition hover:bg-white/10">
                  Add another
                </button>
                <button type="button" onClick={onClose} className="h-12 rounded-2xl text-[14px] font-bold text-[#2A1A00]" style={{ background: GOLD }}>
                  Done
                </button>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
