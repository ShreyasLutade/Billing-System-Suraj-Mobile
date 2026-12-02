import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import { CalendarDays, Check, KeyRound, Search, Smartphone, UserRound, X } from "lucide-react";
import { api } from "../lib/api";
import { formatCapacityLabel } from "../lib/phoneModelSearch";
import { photoIdsOf, photosBusy, photosFailed, type PhotoDraft } from "../lib/photos";
import { todayIST } from "./EntryDateIcon";
import { ImeiScanFieldButton, ScanFieldShell, scanFieldInputClass } from "./BarcodeImeiScanner";
import { PhotoPicker } from "./PhotoPicker";
import type { StockItem } from "../types";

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
  const [leaseDate, setLeaseDate] = useState(todayIST());
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  function pickByImei(imei: string) {
    const found = stock?.find((s) => s.imei === imei.trim() || s.serialNumber === imei.trim());
    if (found) {
      setUnit(found);
      setQuery("");
      setError(null);
    } else {
      setQuery(imei);
      setError("No mobile in stock with that IMEI");
    }
  }

  async function save() {
    if (!/^\d{10}$/.test(phone)) return setError("Enter a 10-digit mobile number");
    if (!name.trim()) return setError("Enter the name");
    if (!unit) return setError("Choose the mobile to lease");
    if (photosBusy(photos)) return setError("Photos are still uploading. Please wait a moment.");
    if (photosFailed(photos)) return setError("A photo didn't upload. Tap Retry on it, or remove it.");
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.createLease({
        customerName: name.trim(),
        customerPhone: phone,
        stockItemId: unit.id,
        leaseDate,
        amount: amount.trim() ? Number(amount) : null,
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
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 30 }}
      className="space-y-4"
    >
      <Card icon={UserRound} title="Person taking the mobile">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label required">Mobile number</span>
            <input
              className="field"
              inputMode="numeric"
              maxLength={10}
              placeholder="10-digit mobile"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
            />
          </label>
          <label className="block">
            <span className="label required">Name</span>
            <input className="field" placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
        </div>
      </Card>

      <Card icon={Smartphone} title="Mobile on lease">
        <AnimatePresence mode="wait" initial={false}>
          {unit ? (
            <motion.div
              key="picked"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              className="flex items-center gap-3 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 p-3 dark:border-amber-400/30 dark:from-amber-400/10 dark:to-orange-400/10"
            >
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#FFB020] to-[#F97316] text-white shadow-[0_8px_16px_-8px_rgba(249,115,22,0.9)]">
                <Smartphone className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14.5px] font-bold text-ink-900">{unitLabel(unit)}</p>
                <p className="truncate font-mono text-[12px] text-ink-500">
                  {unit.imei ? `IMEI ${unit.imei}` : unit.serialNumber ? `SN ${unit.serialNumber}` : ""}
                  {unit.condition === "USED" ? " · Second hand" : ""}
                </p>
              </div>
              <button
                type="button"
                aria-label="Change mobile"
                onClick={() => setUnit(null)}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/80 text-ink-500 transition hover:text-ink-900 dark:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </motion.div>
          ) : (
            <motion.div key="search" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <ScanFieldShell>
                <Search className="ml-3 h-4 w-4 shrink-0 text-ink-400" />
                <input
                  className={scanFieldInputClass}
                  placeholder={stock ? "Search model or IMEI…" : "Loading stock…"}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setError(null);
                  }}
                />
                <ImeiScanFieldButton onScan={pickByImei} />
              </ScanFieldShell>
              {matches.length ? (
                <ul className="mt-2 overflow-hidden rounded-2xl border border-ink-100 bg-white dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated">
                  {matches.map((s) => (
                    <li key={s.id} className="border-b border-ink-100/70 last:border-b-0 dark:border-[rgb(var(--color-line))]">
                      <button
                        type="button"
                        onClick={() => {
                          setUnit(s);
                          setQuery("");
                        }}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-amber-50 dark:hover:bg-amber-400/10"
                      >
                        <Smartphone className="h-4 w-4 shrink-0 text-ink-400" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-semibold text-ink-900">{unitLabel(s)}</span>
                          <span className="block truncate font-mono text-[11.5px] text-ink-400">
                            {s.imei ? `IMEI ${s.imei}` : s.serialNumber ? `SN ${s.serialNumber}` : ""}
                          </span>
                        </span>
                        {s.condition === "USED" ? (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-bold text-amber-700 dark:text-amber-300">
                            Old
                          </span>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : query.trim() && stock ? (
                <p className="mt-2 text-[12.5px] text-ink-500">No mobile in stock matches “{query.trim()}”.</p>
              ) : null}
            </motion.div>
          )}
        </AnimatePresence>
      </Card>

      <Card icon={CalendarDays} title="Lease details">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label required">Lease date</span>
            <input
              className="field"
              type="date"
              max={todayIST()}
              value={leaseDate}
              onChange={(e) => setLeaseDate(e.target.value || todayIST())}
            />
          </label>
          <label className="block">
            <span className="label">Amount taken (optional)</span>
            <input
              className="field"
              inputMode="decimal"
              placeholder="₹ deposit / lease amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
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
