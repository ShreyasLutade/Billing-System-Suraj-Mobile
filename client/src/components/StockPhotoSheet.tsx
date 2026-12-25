import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useDragControls } from "framer-motion";
import { Camera, Check, ChevronLeft, Search, X } from "lucide-react";
import clsx from "clsx";
import { api, formatStockUnitId } from "../lib/api";
import { matchesElasticFields } from "../lib/elasticSearch";
import {
  MAX_SITE_PHOTOS,
  draftsFromIds,
  photoIdsOf,
  photosBusy,
  photosFailed,
  type PhotoDraft,
} from "../lib/photos";
import type { StockItem } from "../types";
import { ImeiScanFieldButton, ScanFieldShell, scanFieldInputClass } from "./BarcodeImeiScanner";
import { PhotoImg, PhotoPicker } from "./PhotoPicker";
import { LoadingBlock } from "./ui";

/** Rows drawn at once; searching or scanning finds the rest. */
const SHOWN = 40;

function variantOf(unit: StockItem) {
  return [unit.color, unit.storage, unit.platform === "ANDROID" ? unit.ram : ""]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Stock page "Add photo": search or scan the IMEI of a phone already in
 * stock, take its photos, save, and carry on with the next phone.
 */
export function StockPhotoSheet({ onClose }: { onClose: () => void }) {
  const [phones, setPhones] = useState<StockItem[] | null>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<StockItem | null>(null);
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const drag = useDragControls();

  async function load() {
    try {
      const { data } = await api.listStock();
      setPhones(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load stock");
      setPhones((current) => current ?? []);
    }
  }

  useEffect(() => {
    void load();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const done = phones?.filter((unit) => unit.sitePhotoIds?.length).length ?? 0;
  const matches = useMemo(() => {
    const found = (phones ?? []).filter(
      (unit) =>
        !query.trim() ||
        matchesElasticFields(
          [unit.mobileName, unit.color, unit.storage, unit.ram, unit.imei, unit.serialNumber || ""],
          query,
        ),
    );
    // Phones still waiting for photos first.
    return [...found].sort(
      (a, b) => Number(Boolean(a.sitePhotoIds?.length)) - Number(Boolean(b.sitePhotoIds?.length)),
    );
  }, [phones, query]);

  function open(unit: StockItem) {
    setError(null);
    setSavedName(null);
    setPhotos(draftsFromIds(unit.sitePhotoIds));
    setPicked(unit);
  }

  function onScan(imei: string) {
    const unit = phones?.find((row) => row.imei === imei);
    if (unit) {
      open(unit);
      return;
    }
    setQuery(imei);
    setSavedName(null);
    setError(`IMEI ${imei} is not in stock.`);
  }

  async function save() {
    if (!picked) return;
    setSaving(true);
    setError(null);
    try {
      await api.setStockPhotos(picked.id, photoIdsOf(photos));
      setSavedName(picked.mobileName);
      setPicked(null);
      setQuery("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save photos");
    } finally {
      setSaving(false);
    }
  }

  const busy = photosBusy(photos);
  const failed = photosFailed(photos);
  const changed =
    picked !== null &&
    photoIdsOf(photos).join() !== (picked.sitePhotoIds ?? []).join();

  return createPortal(
    <motion.div
      className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-ink-950/45 backdrop-blur-[3px] dark:bg-black/60"
        onClick={onClose}
      />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Add photo"
        className="relative flex h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-white shadow-lift dark:bg-surface-elevated sm:h-[80dvh] sm:rounded-[28px]"
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: "spring", stiffness: 280, damping: 32 }}
        drag="y"
        dragListener={false}
        dragControls={drag}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.6 }}
        onDragEnd={(_, info) => {
          if (info.offset.y > 110 || info.velocity.y > 600) onClose();
        }}
      >
        <div className="touch-none px-4 pb-3 pt-2.5" onPointerDown={(event) => drag.start(event)}>
          <span className="mx-auto mb-2.5 block h-1.5 w-10 rounded-full bg-ink-100" />
          <div className="flex items-center gap-2">
            {picked ? (
              <button
                type="button"
                onClick={() => setPicked(null)}
                aria-label="Back to phones"
                className="-ml-1 grid h-9 w-9 place-items-center rounded-full text-ink-700 hover:bg-ink-50 dark:hover:bg-white/10"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            ) : null}
            <h2 className="min-w-0 flex-1 truncate font-display text-lg font-bold text-ink-900">
              {picked ? picked.mobileName : "Add photo"}
            </h2>
            {!picked && phones?.length ? (
              <span className="text-[12.5px] font-semibold tabular-nums text-ink-500">
                {done} of {phones.length} done
              </span>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="grid h-9 w-9 place-items-center rounded-full bg-ink-50 text-ink-600 dark:bg-white/10"
            >
              <X className="h-4 w-4" strokeWidth={2.6} />
            </button>
          </div>
        </div>

        {picked ? (
          <div className="flex min-h-0 flex-1 flex-col px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <p className="text-sm text-ink-600">
              {picked.condition === "NEW" ? "New" : "Second hand"} · {variantOf(picked)}
            </p>
            <p className="mb-5 mt-0.5 font-mono text-[13px] text-ink-500">{formatStockUnitId(picked)}</p>
            <PhotoPicker
              label="Front and back"
              value={photos}
              onChange={setPhotos}
              max={MAX_SITE_PHOTOS}
              disabled={saving}
            />
            {error ? <p className="mt-4 text-sm font-semibold text-rose-600">{error}</p> : null}
            <button
              type="button"
              className="btn-primary mt-auto min-h-[50px] w-full justify-center"
              disabled={saving || busy || failed || !changed}
              onClick={() => void save()}
            >
              {saving ? "Saving…" : busy ? "Uploading…" : "Save photos"}
            </button>
          </div>
        ) : (
          <>
            <div className="px-4 pb-3">
              <ScanFieldShell>
                <Search className="ml-3.5 h-[17px] w-[17px] shrink-0 text-ink-400" />
                <input
                  className={clsx(scanFieldInputClass, "!pl-2")}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setError(null);
                    setSavedName(null);
                  }}
                  placeholder="Search phone or scan IMEI"
                  aria-label="Search phone or IMEI"
                />
                <ImeiScanFieldButton onScan={onScan} disabled={!phones} />
              </ScanFieldShell>
              <AnimatePresence initial={false}>
                {savedName || error ? (
                  <motion.p
                    key={savedName ? "saved" : "error"}
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    role="status"
                    className={clsx(
                      "overflow-hidden text-[13px] font-semibold",
                      savedName ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600",
                    )}
                  >
                    <span className="flex items-center gap-1.5 pt-2">
                      {savedName ? <Check className="h-4 w-4" strokeWidth={3} /> : null}
                      {savedName ? `${savedName} saved. Pick or scan the next one.` : error}
                    </span>
                  </motion.p>
                ) : null}
              </AnimatePresence>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {!phones ? (
                <LoadingBlock label="Loading stock…" />
              ) : matches.length === 0 ? (
                <p className="py-10 text-center text-sm text-ink-500">No phone found.</p>
              ) : (
                <ul className="divide-y divide-ink-100">
                  {matches.slice(0, SHOWN).map((unit) => {
                    const cover = unit.sitePhotoIds?.[0];
                    return (
                      <li key={unit.id}>
                        <button
                          type="button"
                          onClick={() => open(unit)}
                          className="flex w-full items-center gap-3 py-2.5 text-left"
                        >
                          <span
                            className={clsx(
                              "grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl",
                              cover
                                ? "bg-ink-50"
                                : "border-[1.5px] border-dashed border-ink-300 text-ink-500",
                            )}
                          >
                            {cover ? (
                              <PhotoImg id={cover} size="thumb" className="h-full w-full object-cover" />
                            ) : (
                              <Camera className="h-5 w-5" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-semibold text-ink-900">
                              {unit.mobileName}
                            </span>
                            <span className="block truncate text-[13px] text-ink-500">
                              {unit.condition === "NEW" ? "New" : "Second hand"} · {variantOf(unit)}
                            </span>
                          </span>
                          <span className="shrink-0 font-mono text-[12px] text-ink-500">
                            …{formatStockUnitId(unit).slice(-6)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {matches.length > SHOWN ? (
                <p className="pt-3 text-center text-[13px] text-ink-500">
                  {matches.length - SHOWN} more. Search or scan to find one.
                </p>
              ) : null}
            </div>
          </>
        )}
      </motion.div>
    </motion.div>,
    document.body,
  );
}
