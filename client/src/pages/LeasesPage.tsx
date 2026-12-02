import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import clsx from "clsx";
import { format } from "date-fns";
import { CalendarDays, KeyRound, Phone, RotateCcw, Smartphone, UserRound } from "lucide-react";
import { BackButton, LoadingBlock, PageHeader } from "../components/ui";
import { PhotoImg, PhotoStrip } from "../components/PhotoPicker";
import { DangerConfirmModal } from "../components/RemoveConfirmModals";
import { useAuth } from "../auth/AuthContext";
import { api } from "../lib/api";
import { formatCapacityLabel } from "../lib/phoneModelSearch";
import type { Lease } from "../types";

function unitText(lease: Lease) {
  const u = lease.unit;
  const name = lease.mobileName || u?.mobileName || "Mobile";
  const storage = lease.storage || u?.storage || "";
  const ram = lease.ram || (u?.platform === "ANDROID" ? u.ram : "");
  return [name, storage ? formatCapacityLabel(storage) : "", ram ? `${formatCapacityLabel(ram)} RAM` : ""]
    .filter(Boolean)
    .join(" · ");
}

function day(iso: string) {
  return format(new Date(iso), "dd MMM yyyy");
}

/** Analytics → Leased mobiles: compact cards, tap for the full page. */
export function LeasesPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<"ACTIVE" | "RETURNED">("ACTIVE");
  const [data, setData] = useState<{ leases: Lease[]; active: number; returned: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    api
      .listLeases(tab)
      .then(({ data: next }) => setData(next))
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load leases"));
  }, [tab]);

  return (
    <div className="mx-auto max-w-2xl pb-6">
      <BackButton className="mb-3" onClick={() => navigate("/analytics")}>Analytics</BackButton>
      <PageHeader icon={KeyRound} title="Leased mobiles" />
      <div className="mb-3 grid grid-cols-2 gap-1 rounded-2xl border border-ink-100 bg-white/80 p-1 dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated/80">
        {(["ACTIVE", "RETURNED"] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={clsx(
              "h-10 rounded-xl text-[13.5px] font-bold transition",
              tab === key ? "bg-gradient-to-r from-[#F97316] to-[#F59E0B] text-white shadow" : "text-ink-500",
            )}
          >
            {key === "ACTIVE" ? "On lease" : "Returned"}
            {data ? ` · ${key === "ACTIVE" ? data.active : data.returned}` : ""}
          </button>
        ))}
      </div>
      {error ? <p className="text-sm text-rose-600">{error}</p> : null}
      {!data ? (
        <LoadingBlock label="Loading leases…" />
      ) : data.leases.length === 0 ? (
        <div className="rounded-[22px] border border-ink-100 bg-white px-6 py-12 text-center text-sm text-ink-500 shadow-soft dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated">
          {tab === "ACTIVE" ? "No mobile is on lease right now." : "No returned leases yet."}
        </div>
      ) : (
        <ul className="space-y-2.5">
          {data.leases.map((lease, index) => (
            <motion.li
              key={lease.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(index, 10) * 0.03 }}
            >
              <Link
                to={`/leases/${lease.id}`}
                className="flex items-center gap-3 rounded-[18px] border border-ink-100 bg-white p-2.5 pr-3.5 shadow-soft transition hover:border-amber-300 dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated"
              >
                <span className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-amber-500/10">
                  {lease.photoIds[0] ? (
                    <PhotoImg id={lease.photoIds[0]} size="thumb" className="h-full w-full object-cover" />
                  ) : (
                    <span className="grid h-full w-full place-items-center text-amber-600">
                      <Smartphone className="h-6 w-6" />
                    </span>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] font-bold text-ink-900">{lease.customerName}</span>
                  <span className="block truncate text-[12.5px] text-ink-600">{unitText(lease)}</span>
                  <span className="block truncate text-[11.5px] text-ink-400">
                    {day(lease.leaseDate)} · {lease.customerPhone}
                    {lease.photoIds.length ? ` · ${lease.photoIds.length} photo${lease.photoIds.length === 1 ? "" : "s"}` : ""}
                  </span>
                </span>
                <span
                  className={clsx(
                    "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold",
                    lease.status === "ACTIVE"
                      ? "bg-amber-400/20 text-amber-800 dark:text-amber-300"
                      : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                  )}
                >
                  {lease.status === "ACTIVE" ? "On lease" : "Returned"}
                </span>
              </Link>
            </motion.li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One lease: person, mobile, date, amount, photos; admin can mark it returned. */
export function LeaseDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { isAdmin } = useAuth();
  const [lease, setLease] = useState<Lease | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const justCreated = Boolean((location.state as { justCreated?: boolean } | null)?.justCreated);

  const load = useCallback(() => {
    api
      .getLease(id)
      .then(({ data }) => setLease(data))
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load the lease"));
  }, [id]);
  useEffect(load, [load]);

  async function markReturned() {
    setBusy(true);
    try {
      await api.returnLease(id);
      setConfirm(false);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update");
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="text-sm text-rose-600">{error}</p>;
  if (!lease) return <LoadingBlock label="Loading lease…" />;
  const u = lease.unit;
  const active = lease.status === "ACTIVE";

  return (
    <div className="mx-auto max-w-2xl pb-6">
      <BackButton className="mb-3" onClick={() => navigate(isAdmin ? "/analytics/leases" : "/")}>
        {isAdmin ? "Leased mobiles" : "New bill"}
      </BackButton>
      {justCreated ? (
        <motion.p
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-3 rounded-2xl bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-700 dark:text-emerald-300"
        >
          Lease saved. The mobile is now marked Leased in stock.
        </motion.p>
      ) : null}

      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="overflow-hidden rounded-[24px] bg-white shadow-lift dark:bg-surface-elevated"
      >
        <div className="lease-banner px-5 py-5 text-white">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/80">
            {active ? "On lease" : `Returned ${lease.returnedAt ? day(lease.returnedAt) : ""}`}
          </p>
          <p className="mt-1 font-display text-[22px] font-bold leading-tight">{lease.customerName}</p>
          <p className="mt-0.5 text-[13px] text-white/85">{unitText(lease)}</p>
        </div>
        <dl className="grid grid-cols-2 gap-px bg-ink-100/70 dark:bg-[rgb(var(--color-line))]">
          <Info icon={Phone} label="Mobile number">
            <a href={`tel:${lease.customerPhone}`} className="text-tide-600 dark:text-tide-400">{lease.customerPhone}</a>
          </Info>
          <Info icon={CalendarDays} label="Lease date">{day(lease.leaseDate)}</Info>
          <Info icon={Smartphone} label="IMEI">
            <span className="font-mono text-[13px]">{lease.imei || u?.imei || u?.serialNumber || "—"}</span>
          </Info>
          <Info icon={UserRound} label="Type">
            {(lease.platform || u?.platform) === "ANDROID" ? "Android" : "iOS"}
            {lease.stockItemId ? " · from stock" : ""}
          </Info>
        </dl>
        {lease.notes ? (
          <p className="border-t border-ink-100/70 px-5 py-3 text-[13.5px] text-ink-700 dark:border-[rgb(var(--color-line))]">
            {lease.notes}
          </p>
        ) : null}
        <div className="border-t border-ink-100/70 px-5 py-4 dark:border-[rgb(var(--color-line))]">
          <p className="mb-2 text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-400">
            Photos {lease.photoIds.length ? `· ${lease.photoIds.length}` : ""}
          </p>
          {lease.photoIds.length ? <PhotoStrip ids={lease.photoIds} /> : <p className="text-sm text-ink-400">No photos</p>}
        </div>
        <p className="border-t border-ink-100/70 px-5 py-2.5 text-[11.5px] text-ink-400 dark:border-[rgb(var(--color-line))]">
          Added by {lease.createdByName || "staff"} · {format(new Date(lease.createdAt), "dd MMM yyyy, h:mm a")}
        </p>
      </motion.section>

      {isAdmin && active ? (
        <button
          type="button"
          onClick={() => setConfirm(true)}
          className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-emerald-300 bg-white text-[15px] font-bold text-emerald-700 transition hover:bg-emerald-50 dark:border-emerald-400/30 dark:bg-surface-elevated dark:text-emerald-300"
        >
          <RotateCcw className="h-4 w-4" />
          Mobile returned · put back in stock
        </button>
      ) : null}

      {confirm ? (
        <DangerConfirmModal
          title="Mobile returned?"
          subtitle={`${unitText(lease)} from ${lease.customerName}`}
          points={["The lease is closed", "The mobile goes back into stock"]}
          confirmLabel="Yes, returned"
          workingLabel="Saving…"
          working={busy}
          error={null}
          onCancel={() => setConfirm(false)}
          onConfirm={() => void markReturned()}
        />
      ) : null}
    </div>
  );
}

function Info({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof Phone;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white px-4 py-3 dark:bg-surface-elevated">
      <dt className="flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-400">
        <Icon className="h-3 w-3" />
        {label}
      </dt>
      <dd className="mt-1 text-[14px] font-semibold text-ink-900">{children}</dd>
    </div>
  );
}
