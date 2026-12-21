import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import clsx from "clsx";
import { CalendarDays, Check, KeyRound, Search, Smartphone, UserRound } from "lucide-react";
import { api } from "../lib/api";
import { formatCapacityLabel } from "../lib/phoneModelSearch";
import { photoIdsOf, photosBusy, photosFailed, type PhotoDraft } from "../lib/photos";
import { todayIST } from "./EntryDateIcon";
import { ImeiScanFieldButton, ScanFieldShell, scanFieldInputClass } from "./BarcodeImeiScanner";
import { PhotoPicker } from "./PhotoPicker";
import type { StockItem } from "../types";

/**
 * Phones don't scroll a field into view above the keyboard inside our page.
 * Once the keyboard is up: the mobile search goes right under the header (so
 * its results show above the keyboard); other fields just above the keyboard.
 */
export function keepAboveKeyboard(event: React.FocusEvent<HTMLElement>) {
  const field = event.target as HTMLElement;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
  if (field instanceof HTMLInputElement && ["date", "file", "checkbox", "radio"].includes(field.type)) return;
  const toTop = field.dataset.focusTop === "true";
  window.setTimeout(() => {
    const main = field.closest("main");
    if (!main) return;
    const box = field.getBoundingClientRect();
    const header = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
    const visible = window.visualViewport?.height ?? window.innerHeight;
    let shift = 0;
    if (toTop) shift = box.top - (header + 12);
    else if (box.bottom > visible - 24) shift = box.bottom - (visible - 24);
    else if (box.top < header + 8) shift = box.top - (header + 8);
    if (Math.abs(shift) > 2) main.scrollBy({ top: shift, behavior: "smooth" });
  }, 320);
}

type Field = "phone" | "name" | "model" | "storage";

function unitLabel(unit: StockItem) {
  return [unit.mobileName, unit.color, formatCapacityLabel(unit.storage)].filter(Boolean).join(" · ");
}

/** New Bill → Lease mobile: give a stock phone on lease. */
export function LeaseForm() {
  const navigate = useNavigate();
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [stock, setStock] = useState<StockItem[] | null>(null);
  const [unit, setUnit] = useState<StockItem | null>(null);
  const [platform, setPlatform] = useState<"IOS" | "ANDROID">("IOS");
  const [storage, setStorage] = useState("");
  const [ram, setRam] = useState("");
  const [imei, setImei] = useState("");
  const [leaseDate, setLeaseDate] = useState(todayIST());
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The required field that is missing (red, scrolled to, focused). */
  const [invalid, setInvalid] = useState<Field | null>(null);
  const refs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({});

  function fail(field: Field, message: string) {
    setError(message);
    setInvalid(field);
    const el = refs.current[field];
    // Focusing scrolls it into view above the keyboard (keepAboveKeyboard).
    el?.focus({ preventScroll: true });
    window.setTimeout(() => {
      const main = el?.closest("main");
      if (!el || !main) return;
      const box = el.getBoundingClientRect();
      const header = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
      const visible = window.visualViewport?.height ?? window.innerHeight;
      if (box.top < header + 8 || box.bottom > visible - 24) {
        main.scrollBy({ top: box.top - (header + 90), behavior: "smooth" });
      }
    }, 60);
  }

  function errorClass(field: Field) {
    return invalid === field ? "field-invalid" : "";
  }

  useEffect(() => {
    api
      .listStock(undefined, undefined, "MOBILE")
      .then(({ data }) => setStock(data.filter((s) => s.status === "AVAILABLE")))
      .catch(() => setStock([]));
  }, []);

  // A known customer's name fills in from their number.
  useEffect(() => {
    if (!/^\d{10}$/.test(phone)) return;
    const ctrl = new AbortController();
    api
      .lookupCustomerByPhone(phone, { signal: ctrl.signal })
      .then(({ data }) => {
        if (data?.customerName) setName((current) => current || data.customerName);
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [phone]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !stock) return [];
    return stock
      .filter((s) =>
        [s.mobileName, s.color, s.storage, s.imei, s.serialNumber]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [query, stock]);

  function pick(found: StockItem) {
    setUnit(found);
    setQuery(found.mobileName);
    setPlatform(found.platform === "ANDROID" ? "ANDROID" : "IOS");
    setStorage(found.storage || "");
    setRam(found.ram || "");
    setImei(found.imei || found.serialNumber || "");
    setError(null);
    setInvalid(null);
  }

  function pickByImei(scanned: string) {
    const code = scanned.trim();
    const found = stock?.find((s) => s.imei === code || s.serialNumber === code);
    if (found) pick(found);
    else {
      setUnit(null);
      setImei(code);
    }
  }

  async function save() {
    if (!/^\d{10}$/.test(phone)) return fail("phone", "Enter a 10-digit mobile number");
    if (!name.trim()) return fail("name", "Enter the name");
    if (!query.trim()) return fail("model", "Enter or pick the mobile model");
    if (!storage.trim()) return fail("storage", "Enter the storage");
    setInvalid(null);
    if (photosBusy(photos)) return setError("Photos are still uploading. Please wait a moment.");
    if (photosFailed(photos)) return setError("A photo didn't upload. Tap Retry on it, or remove it.");
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.createLease({
        customerName: name.trim(),
        customerPhone: phone,
        stockItemId: unit?.id ?? null,
        mobileName: query.trim(),
        platform,
        storage: storage.trim(),
        ram: platform === "ANDROID" ? ram.trim() || null : null,
        imei: imei.trim() || null,
        leaseDate,
        notes: notes.trim() || null,
        photoIds: photoIdsOf(photos),
      });
      navigate(`/leases/${data.id}`, { replace: false, state: { justCreated: true } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the lease");
      setSaving(false);
    }
  }

  return (
    <motion.div className="space-y-4" onFocus={keepAboveKeyboard}>
      <Card icon={UserRound} title="Person taking the mobile">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label required">Mobile number</span>
            <input
              ref={(el) => { refs.current.phone = el; }}
              className={clsx("field", errorClass("phone"))}
              inputMode="numeric"
              maxLength={10}
              placeholder="10-digit mobile"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value.replace(/\D/g, "").slice(0, 10));
                if (invalid === "phone") setInvalid(null);
              }}
            />
          </label>
          <label className="block">
            <span className="label required">Name</span>
            <input
              ref={(el) => { refs.current.name = el; }}
              className={clsx("field", errorClass("name"))}
              placeholder="Full name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (invalid === "name") setInvalid(null);
              }}
            />
          </label>
        </div>
      </Card>

      <Card icon={Smartphone} title="Mobile on lease">
        <ScanFieldShell className={errorClass("model")}>
          <Search className="ml-3 h-4 w-4 shrink-0 text-ink-400" />
          <input
            ref={(el) => { refs.current.model = el; }}
            className={scanFieldInputClass}
            placeholder={stock ? "Search model or IMEI…" : "Loading stock…"}
            data-focus-top="true"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setUnit(null);
              setError(null);
              if (invalid === "model") setInvalid(null);
            }}
          />
          <ImeiScanFieldButton onScan={pickByImei} />
        </ScanFieldShell>
        {!unit && matches.length ? (
          <ul className="mt-2 overflow-hidden rounded-2xl border border-ink-100 bg-white dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated">
            {matches.map((s) => (
              <li key={s.id} className="border-b border-ink-100/70 last:border-b-0 dark:border-[rgb(var(--color-line))]">
                <button
                  type="button"
                  onClick={() => pick(s)}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left transition hover:bg-amber-50 dark:hover:bg-amber-400/10"
                >
                  <Smartphone className="h-4 w-4 shrink-0 text-ink-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-semibold text-ink-900">{unitLabel(s)}</span>
                    <span className="block truncate font-mono text-[11.5px] text-ink-400">
                      {s.imei ? `IMEI ${s.imei}` : s.serialNumber ? `SN ${s.serialNumber}` : ""}
                    </span>
                  </span>
                  <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
                    In stock
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {unit ? (
          <p className="mt-1.5 flex items-center gap-1 text-[12px] font-semibold text-amber-700 dark:text-amber-300">
            <Check className="h-3.5 w-3.5" strokeWidth={3} />
            From stock · will show as Leased
          </p>
        ) : null}

        <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-ink-900/[0.05] p-1 dark:bg-white/[0.06]">
          {(["ANDROID", "IOS"] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setPlatform(option)}
              className={clsx(
                "h-9 rounded-lg text-[13.5px] font-bold transition",
                platform === option
                  ? "bg-gradient-to-r from-[#F97316] to-[#F59E0B] text-white shadow"
                  : "text-ink-500",
              )}
            >
              {option === "ANDROID" ? "Android" : "iOS"}
            </button>
          ))}
        </div>
        <div className={clsx("mt-2 grid gap-2", platform === "ANDROID" ? "grid-cols-2" : "grid-cols-1")}>
          <input
            ref={(el) => { refs.current.storage = el; }}
            className={clsx("field", errorClass("storage"))}
            placeholder="Storage (e.g. 128 GB)"
            value={storage}
            onChange={(e) => {
              setStorage(e.target.value);
              if (invalid === "storage") setInvalid(null);
            }}
          />
          {platform === "ANDROID" ? (
            <input className="field" placeholder="RAM (e.g. 8 GB)" value={ram} onChange={(e) => setRam(e.target.value)} />
          ) : null}
        </div>
      </Card>

      <Card icon={CalendarDays} title="Lease details">
        <div className="grid gap-3">
          <label className="block">
            <span className="label required">Lease date</span>
            <input
              className="field sheet-date min-h-[48px]"
              type="date"
              max={todayIST()}
              value={leaseDate}
              onChange={(e) => setLeaseDate(e.target.value || todayIST())}
            />
          </label>
        </div>
        <label className="mt-3 block">
          <span className="label">Notes (optional)</span>
          <input
            className="field"
            maxLength={500}
            placeholder="Condition, return date promised…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        <div className="mt-3">
          <PhotoPicker label="Photos of the person / mobile" value={photos} onChange={setPhotos} disabled={saving} />
        </div>
      </Card>

      {error ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
          {error}
        </p>
      ) : null}

      <motion.button
        type="button"
        whileTap={{ scale: 0.98 }}
        disabled={saving}
        onClick={() => void save()}
        className="lease-cta flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-[16px] font-bold text-white disabled:opacity-60"
      >
        {saving ? "Saving…" : (
          <>
            <Check className="h-5 w-5" strokeWidth={2.8} />
            Give on lease
          </>
        )}
      </motion.button>
    </motion.div>
  );
}

function Card({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof KeyRound;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className={clsx("rounded-[20px] border border-amber-200/70 bg-white/90 p-4 shadow-soft dark:border-amber-400/20 dark:bg-surface-elevated/90 sm:p-5")}>
      <h3 className="mb-3 flex items-center gap-2 font-display text-[15px] font-bold text-ink-900">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300">
          <Icon className="h-4 w-4" strokeWidth={2.2} />
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}
