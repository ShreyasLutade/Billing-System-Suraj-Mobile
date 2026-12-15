import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useDragControls } from "framer-motion";
import clsx from "clsx";
import { Camera, Check, Minus, Plus, RotateCcw, X, Zap } from "lucide-react";
import { api } from "../lib/api";
import { compressForUpload, discardPhoto, uploadPhoto } from "../lib/photos";

/** Tells the owner's bell to look again (also fires when the owner buys on their own phone). */
export const QUICK_BUY_EVENT = "quickbuy:changed";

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
  const [name, setName] = useState("");
  const [qtyText, setQtyText] = useState("1");
  const [names, setNames] = useState<string[]>([]);
  const [phase, setPhase] = useState<"form" | "saving" | "done">("form");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ name: string; qty: number } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const idRef = useRef<string | undefined>(undefined);
  const savedRef = useRef(false);
  const drag = useDragControls();

  const qty = Math.max(0, Math.min(200, parseInt(qtyText, 10) || 0));

  useEffect(() => {
    api.listAccessoryNames().then(({ data }) => setNames(data)).catch(() => undefined);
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
    if (!names.length) return [];
    const q = trimmed.toLowerCase();
    return names
      .filter((n) => n.toLowerCase() !== q && (!q || n.toLowerCase().includes(q)))
      .slice(0, 6);
  }, [names, trimmed]);

  const ready = shot?.status === "done" && trimmed.length >= 2 && qty >= 1;

  async function save() {
    if (!ready || !shot?.id) return;
    setPhase("saving");
    setError(null);
    try {
      await api.createQuickBuy({ name: trimmed, quantity: qty, photoIds: [shot.id] });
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
          <span className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-white/25" />
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.22em] text-[#FFC53D]">Quick buy</p>
              <h2 className="font-display text-[22px] font-bold leading-tight">Bought something nearby?</h2>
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

        <div className="relative overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
          {/* Viewfinder */}
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[26px] bg-[#0A1424] ring-1 ring-white/10">
            {shot ? (
              <motion.img
                key={shot.previewUrl}
                src={shot.previewUrl}
                alt="Accessory"
                className="absolute inset-0 h-full w-full object-cover"
                initial={{ scale: 1.18, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 180, damping: 22 }}
              />
            ) : (
              <>
                <span aria-hidden className="absolute inset-0 opacity-40 [background:linear-gradient(to_right,transparent_33%,rgba(255,255,255,.07)_33.2%,transparent_33.6%,transparent_66.4%,rgba(255,255,255,.07)_66.6%,transparent_67%),linear-gradient(to_bottom,transparent_33%,rgba(255,255,255,.07)_33.2%,transparent_33.6%,transparent_66.4%,rgba(255,255,255,.07)_66.6%,transparent_67%)]" />
                <motion.span
                  aria-hidden
                  className="absolute inset-x-6 h-px bg-gradient-to-r from-transparent via-[#FFC53D] to-transparent shadow-[0_0_14px_2px_rgba(255,176,32,0.6)]"
                  animate={{ top: ["12%", "88%", "12%"] }}
                  transition={{ duration: 4.2, repeat: Infinity, ease: "easeInOut" }}
                />
              </>
            )}

            {/* corner brackets */}
            {["left-3.5 top-3.5 border-l-2 border-t-2 rounded-tl-xl", "right-3.5 top-3.5 border-r-2 border-t-2 rounded-tr-xl", "bottom-3.5 left-3.5 border-b-2 border-l-2 rounded-bl-xl", "bottom-3.5 right-3.5 border-b-2 border-r-2 rounded-br-xl"].map((c) => (
              <motion.span
                key={c}
                aria-hidden
                className={clsx("absolute h-6 w-6 border-[#FFC53D]", c)}
                animate={shot ? { opacity: 0.9 } : { opacity: [0.5, 1, 0.5] }}
                transition={{ duration: 2.4, repeat: Infinity }}
              />
            ))}

            {!shot ? (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="absolute inset-0 flex flex-col items-center justify-center gap-3 outline-none"
                aria-label="Take a photo"
              >
                <span className="relative grid h-[76px] w-[76px] place-items-center">
                  <motion.span
                    aria-hidden
                    className="absolute inset-0 rounded-full border-2 border-white/60"
                    animate={{ scale: [1, 1.35], opacity: [0.7, 0] }}
                    transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }}
                  />
                  <span className="absolute inset-0 rounded-full border-[3px] border-white/90" />
                  <span className="grid h-[58px] w-[58px] place-items-center rounded-full text-[#2A1A00]" style={{ background: GOLD }}>
                    <Camera className="h-6 w-6" strokeWidth={2.3} />
                  </span>
                </span>
                <span className="text-[13px] font-semibold text-white/80">Tap to take the photo</span>
              </button>
            ) : (
              <>
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/70 to-transparent px-4 pb-3.5 pt-10">
                  <span
                    className={clsx(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-bold backdrop-blur",
                      shot.status === "done" ? "bg-[#FFC53D] text-[#2A1A00]" : shot.status === "error" ? "bg-rose-500 text-white" : "bg-white/20 text-white",
                    )}
                  >
                    {shot.status === "done" ? (
                      <>
                        <Check className="h-3.5 w-3.5" strokeWidth={3.2} /> Photo ready
                      </>
                    ) : shot.status === "error" ? (
                      <button type="button" onClick={() => void send(shot.blob, shot.previewUrl)}>
                        Failed · tap to retry
                      </button>
                    ) : (
                      <>Uploading {Math.round(shot.progress * 100)}%</>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-[11.5px] font-bold text-white backdrop-blur transition hover:bg-white/30"
                  >
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={2.6} /> Retake
                  </button>
                </div>
                {shot.status === "uploading" ? (
                  <span className="absolute inset-x-0 bottom-0 h-[3px] bg-white/15">
                    <span className="block h-full bg-[#FFC53D] transition-[width]" style={{ width: `${Math.max(6, shot.progress * 100)}%` }} />
                  </span>
                ) : null}
              </>
            )}

            {/* shutter flash */}
            {flash > 0 ? (
              <motion.span
                key={flash}
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-white"
                initial={{ opacity: 0.95 }}
                animate={{ opacity: 0 }}
                transition={{ duration: 0.55, ease: "easeOut" }}
              />
            ) : null}
          </div>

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

          {/* Name */}
          <label htmlFor="qb-name" className="mt-5 block text-[10.5px] font-bold uppercase tracking-[0.2em] text-white/55">
            What did you buy
          </label>
          <input
            id="qb-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Type-C cable, Tempered glass"
            autoComplete="off"
            className="mt-2 h-14 w-full rounded-2xl border border-white/10 bg-white/[0.06] px-4 text-[16px] font-semibold text-white placeholder:font-normal placeholder:text-white/30 outline-none transition focus:border-[#FFC53D]/70 focus:bg-white/[0.09] focus:shadow-[0_0_0_4px_rgba(255,197,61,0.12)]"
          />
          {suggestions.length ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setName(s)}
                  className="rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-[12px] font-semibold text-white/80 transition hover:border-[#FFC53D]/60 hover:text-white"
                >
                  {s}
                </button>
              ))}
            </div>
          ) : null}

          {/* Quantity */}
          <p className="mt-5 text-[10.5px] font-bold uppercase tracking-[0.2em] text-white/55">How many</p>
          <div className="mt-2 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => step(-1)}
              aria-label="One less"
              className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
            >
              <Minus className="h-5 w-5" strokeWidth={2.6} />
            </motion.button>
            <input
              inputMode="numeric"
              value={qtyText}
              onChange={(e) => setQtyText(e.target.value.replace(/\D/g, "").slice(0, 3))}
              aria-label="Quantity"
              className="h-12 min-w-0 flex-1 bg-transparent text-center font-display text-[34px] font-bold tabular-nums text-white outline-none"
            />
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => step(1)}
              aria-label="One more"
              className="grid h-12 w-12 shrink-0 place-items-center rounded-xl text-[#2A1A00]"
              style={{ background: GOLD }}
            >
              <Plus className="h-5 w-5" strokeWidth={2.8} />
            </motion.button>
          </div>
          <div className="mt-2 flex gap-1.5">
            {[2, 5, 10, 12, 20].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setQtyText(String(n))}
                className={clsx(
                  "h-8 flex-1 rounded-full text-[12.5px] font-bold transition",
                  qty === n ? "bg-[#FFC53D] text-[#2A1A00]" : "border border-white/10 bg-white/[0.06] text-white/75 hover:text-white",
                )}
              >
                {n}
              </button>
            ))}
          </div>

          {error ? <p className="mt-4 rounded-xl bg-rose-500/15 px-3 py-2 text-[13px] font-semibold text-rose-200">{error}</p> : null}

          <motion.button
            type="button"
            whileTap={ready ? { scale: 0.98 } : undefined}
            disabled={!ready || phase === "saving"}
            onClick={() => void save()}
            className={clsx(
              "fx-sheen relative mt-5 inline-flex h-14 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl text-[16px] font-bold transition",
              ready ? "text-[#2A1A00] shadow-[0_18px_36px_-14px_rgba(255,176,32,0.95)]" : "cursor-not-allowed bg-white/10 text-white/35",
            )}
            style={ready ? { background: GOLD } : undefined}
          >
            <Zap className="h-5 w-5" strokeWidth={2.6} />
            {phase === "saving" ? "Adding…" : "Add to stock"}
          </motion.button>
          <p className="mt-2.5 text-center text-[11.5px] text-white/45">The owner adds the price later.</p>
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
