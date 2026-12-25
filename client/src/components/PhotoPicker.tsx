import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import { Camera, ChevronLeft, ChevronRight, ImageIcon, Loader2, RotateCw, X } from "lucide-react";
import {
  MAX_PHOTOS,
  compressForUpload,
  discardPhoto,
  photoObjectUrl,
  uploadPhoto,
  type PhotoDraft,
} from "../lib/photos";

type Updater = (update: (current: PhotoDraft[]) => PhotoDraft[]) => void;

/**
 * "Add photo" box; each photo added appears as a tile with the next
 * "Add photo" box beside it, up to `max`. Photos upload right away
 * (shrunk on the phone first) and show progress; a failed one can be
 * retried. The parent saves photoIdsOf(value) with its entry.
 */
export function PhotoPicker({
  value,
  onChange,
  label = "Photos",
  size = "md",
  max = MAX_PHOTOS,
  disabled,
}: {
  value: PhotoDraft[];
  onChange: Updater;
  label?: string;
  size?: "sm" | "md";
  /** Most photos this picker takes. */
  max?: number;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const left = max - value.length;
  // Four boxes in a row (photos + "Add photo"), square, filling the width.
  const tile = "aspect-square w-full";

  // Free local previews when the picker goes away.
  const previews = useRef(new Set<string>());
  useEffect(
    () => () => {
      for (const url of previews.current) URL.revokeObjectURL(url);
    },
    [],
  );

  function patch(key: string, change: Partial<PhotoDraft>) {
    onChange((current) => current.map((d) => (d.key === key ? { ...d, ...change } : d)));
  }

  async function send(key: string, blob: Blob) {
    patch(key, { status: "uploading", progress: 0, error: undefined });
    try {
      const id = await uploadPhoto(blob, (progress) => patch(key, { progress }));
      patch(key, { id, status: "done", progress: 1, file: undefined });
    } catch (error) {
      patch(key, {
        status: "error",
        error: error instanceof Error ? error.message : "Upload failed",
        file: blob,
      });
    }
  }

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    const picked = Array.from(files).filter((f) => f.type.startsWith("image/") || !f.type).slice(0, left);
    const drafts = picked.map((file) => {
      const previewUrl = URL.createObjectURL(file);
      previews.current.add(previewUrl);
      return { key: crypto.randomUUID(), status: "uploading" as const, progress: 0, previewUrl, file };
    });
    onChange((current) => [...current, ...drafts].slice(0, max));
    for (const draft of drafts) {
      const blob = await compressForUpload(draft.file as File);
      await send(draft.key, blob);
    }
  }

  function remove(draft: PhotoDraft) {
    onChange((current) => current.filter((d) => d.key !== draft.key));
    // Only a photo not yet saved with an entry is actually deleted.
    if (draft.id && draft.previewUrl) discardPhoto(draft.id);
  }

  const viewable = value.filter((d) => d.status === "done" && d.id);

  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-400">{label}</span>
        {value.length ? (
          <span className="text-[11px] font-semibold tabular-nums text-ink-400">
            {value.length}/{max}
          </span>
        ) : null}
      </div>
      <div className={clsx("grid max-w-md grid-cols-4", size === "sm" ? "gap-1.5" : "gap-2")}>
        <AnimatePresence initial={false}>
          {value.map((draft) => (
            <motion.div
              key={draft.key}
              layout
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              className={clsx("relative", tile)}
            >
              <button
                type="button"
                disabled={draft.status !== "done"}
                onClick={() => {
                  const index = viewable.findIndex((d) => d.key === draft.key);
                  if (index >= 0) setViewing(index);
                }}
                className="block h-full w-full overflow-hidden rounded-xl bg-ink-900/[0.05] ring-1 ring-ink-100 dark:bg-white/[0.06] dark:ring-[rgb(var(--color-line))]"
                aria-label="View photo"
              >
                <DraftThumb draft={draft} />
              </button>

              {draft.status === "uploading" ? (
                <div className="pointer-events-none absolute inset-0 grid place-items-center rounded-xl bg-ink-950/45">
                  <ProgressRing value={draft.progress ?? 0} />
                </div>
              ) : null}
              {draft.status === "error" ? (
                <button
                  type="button"
                  onClick={() => draft.file && void send(draft.key, draft.file)}
                  className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 rounded-xl bg-rose-600/80 text-[10px] font-bold text-white"
                  title={draft.error}
                >
                  <RotateCw className="h-4 w-4" strokeWidth={2.6} />
                  Retry
                </button>
              ) : null}

              {!disabled ? (
                <button
                  type="button"
                  onClick={() => remove(draft)}
                  aria-label="Remove photo"
                  className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-ink-900 text-white shadow ring-2 ring-white dark:bg-white dark:text-ink-50 dark:ring-surface-elevated"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={3} />
                </button>
              ) : null}
            </motion.div>
          ))}
        </AnimatePresence>

        {left > 0 && !disabled ? (
          <motion.button
            layout
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => inputRef.current?.click()}
            className={clsx(
              "flex flex-col items-center justify-center gap-1 rounded-xl border-[1.5px] border-dashed border-ink-200 bg-white/60 text-ink-500 transition hover:border-tide-400 hover:text-tide-600 dark:border-[rgb(var(--color-line))] dark:bg-transparent",
              tile,
            )}
          >
            <Camera className="h-5 w-5" strokeWidth={2.1} />
            <span className="text-[10.5px] font-bold leading-none">Add photo</span>
          </motion.button>
        ) : null}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(event) => {
          void addFiles(event.target.files);
          event.target.value = "";
        }}
      />
      <AnimatePresence>
        {viewing !== null ? (
          <PhotoViewer
            ids={viewable.map((d) => d.id!)}
            start={viewing}
            onClose={() => setViewing(null)}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/** The local preview; the uploaded photo once that preview is gone. */
function DraftThumb({ draft }: { draft: PhotoDraft }) {
  const [previewGone, setPreviewGone] = useState(false);
  if (draft.previewUrl && !(previewGone && draft.id)) {
    return (
      <img
        src={draft.previewUrl}
        alt=""
        className="h-full w-full object-cover"
        onError={() => setPreviewGone(true)}
      />
    );
  }
  return draft.id ? <PhotoImg id={draft.id} size="thumb" className="h-full w-full object-cover" /> : null;
}

function ProgressRing({ value }: { value: number }) {
  const r = 13;
  const c = 2 * Math.PI * r;
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" aria-label="Uploading">
      <circle cx="17" cy="17" r={r} fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="3" />
      <circle
        cx="17"
        cy="17"
        r={r}
        fill="none"
        stroke="white"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(0.06, Math.min(1, value)))}
        transform="rotate(-90 17 17)"
        style={{ transition: "stroke-dashoffset 0.2s" }}
      />
    </svg>
  );
}

/** An <img> for a stored photo (loaded with the login token). */
export function PhotoImg({
  id,
  size,
  className,
}: {
  id: string;
  size: "thumb" | "full";
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    photoObjectUrl(id, size)
      .then((next) => alive && setUrl(next))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [id, size]);
  if (failed) {
    return (
      <span className={clsx("grid place-items-center text-ink-400", className)}>
        <ImageIcon className="h-5 w-5" />
      </span>
    );
  }
  if (!url) {
    return (
      <span className={clsx("grid place-items-center", className)}>
        <Loader2 className="h-4 w-4 animate-spin text-ink-300" />
      </span>
    );
  }
  return <img src={url} alt="" className={className} draggable={false} />;
}

/** Small "📷 3" button for an entry that has photos; opens the viewer. */
export function PhotoCountButton({ ids, className }: { ids: string[]; className?: string }) {
  const [open, setOpen] = useState(false);
  if (!ids.length) return null;
  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
          setOpen(true);
        }}
        aria-label={`View ${ids.length} photo${ids.length === 1 ? "" : "s"}`}
        className={clsx(
          "relative z-[1] inline-flex items-center gap-1 rounded-full bg-[#2563EB] px-2 py-0.5 text-[10.5px] font-bold text-white shadow-[0_4px_10px_-4px_rgba(37,99,235,0.8)] ring-1 ring-white/60 transition hover:bg-[#1D4ED8] dark:bg-[#3B82F6] dark:ring-0",
          className,
        )}
      >
        <Camera className="h-3 w-3" strokeWidth={2.6} />
        {ids.length}
      </button>
      <AnimatePresence>
        {open ? <PhotoViewer ids={ids} start={0} onClose={() => setOpen(false)} /> : null}
      </AnimatePresence>
    </>
  );
}

/** Thumbnails in a row (read-only), tap one to open the viewer. */
export function PhotoStrip({ ids, size = "md" }: { ids: string[]; size?: "sm" | "md" }) {
  const [viewing, setViewing] = useState<number | null>(null);
  if (!ids.length) return null;
  const tile = size === "sm" ? "h-12 w-12" : "h-16 w-16";
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {ids.map((id, index) => (
          <button
            key={id}
            type="button"
            onClick={() => setViewing(index)}
            className={clsx(
              "overflow-hidden rounded-lg bg-ink-900/[0.05] ring-1 ring-ink-100 transition hover:ring-tide-400 dark:ring-[rgb(var(--color-line))]",
              tile,
            )}
            aria-label={`View photo ${index + 1}`}
          >
            <PhotoImg id={id} size="thumb" className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
      <AnimatePresence>
        {viewing !== null ? (
          <PhotoViewer ids={ids} start={viewing} onClose={() => setViewing(null)} />
        ) : null}
      </AnimatePresence>
    </>
  );
}

/** Full-screen photo viewer: swipe or arrows, counter, close. */
export function PhotoViewer({
  ids,
  start,
  onClose,
}: {
  ids: string[];
  start: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(Math.min(Math.max(start, 0), ids.length - 1));
  const [direction, setDirection] = useState(0);

  function go(step: number) {
    if (ids.length < 2) return;
    setDirection(step);
    setIndex((current) => (current + step + ids.length) % ids.length);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") go(1);
      if (event.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.length, onClose]);

  if (!ids.length) return null;
  return createPortal(
    <motion.div
      className="fixed inset-0 z-[90] flex flex-col bg-black"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label="Photos"
      onClick={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between px-4 pb-2 pt-[calc(env(safe-area-inset-top)+12px)] text-white">
        <span className="text-[14px] font-semibold tabular-nums text-white/80">
          {index + 1} / {ids.length}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid h-10 w-10 place-items-center rounded-full bg-white/10 transition hover:bg-white/20"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        <AnimatePresence initial={false} custom={direction} mode="popLayout">
          <motion.div
            key={ids[index]}
            custom={direction}
            initial={{ opacity: 0, x: direction * 80 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: direction * -80 }}
            transition={{ type: "spring", stiffness: 380, damping: 34 }}
            drag={ids.length > 1 ? "x" : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.6}
            onDragEnd={(_, info) => {
              if (info.offset.x < -60) go(1);
              else if (info.offset.x > 60) go(-1);
            }}
            className="flex h-full w-full items-center justify-center px-2"
          >
            <PhotoImg
              id={ids[index]}
              size="full"
              className="max-h-full max-w-full select-none rounded-lg object-contain text-white/60"
            />
          </motion.div>
        </AnimatePresence>
        {ids.length > 1 ? (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Previous photo"
              className="absolute left-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white backdrop-blur transition hover:bg-white/20"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Next photo"
              className="absolute right-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white backdrop-blur transition hover:bg-white/20"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        ) : null}
      </div>
      {ids.length > 1 ? (
        <div className="flex justify-center gap-1.5 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-3">
          {ids.map((id, i) => (
            <span
              key={id}
              className={clsx(
                "h-1.5 rounded-full transition-all",
                i === index ? "w-5 bg-white" : "w-1.5 bg-white/35",
              )}
            />
          ))}
        </div>
      ) : (
        <div className="h-[calc(env(safe-area-inset-bottom)+16px)]" />
      )}
    </motion.div>,
    document.body,
  );
}
