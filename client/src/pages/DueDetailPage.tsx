import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronRight,
  Download,
  Lock,
  Phone,
  Trash2,
  X,
} from "lucide-react";
import clsx from "clsx";
import { useAuth } from "../auth/AuthContext";
import { useFixedBottomBar } from "../hooks/useFixedBottomBar";
import { useVisualViewportStyle } from "../hooks/useVisualViewport";
import { EmptyState, LoadingBlock, BackLink } from "../components/ui";
import { WhatsAppIcon } from "../components/WhatsAppIcon";
import { EntryDateIcon, todayIST } from "../components/EntryDateIcon";
import { CalcAmount, CalcKeypad, evalAmount } from "../components/CalcAmount";
import { EntryActions } from "../components/EntryActions";
import { PhotoCountButton, PhotoPicker } from "../components/PhotoPicker";
import { photoIdsOf, photosBusy, photosFailed, type PhotoDraft } from "../lib/photos";
import { api, formatINR, round2 } from "../lib/api";
import { formatRupees, initials, URGENCY_TONE, type DueUrgency } from "../lib/dueStatus";
import { dueReminderLink } from "../lib/dueReminder";
import { backLabel, fromState, readFromState } from "../lib/navMemory";
import type { CustomerDueDetail } from "../types";

type Entry = CustomerDueDetail["entries"][number];

export function formatDate(value: string | null, withYear = true) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
  }).format(date);
}

/** "12 Oct" this year, "12 Oct 2025" otherwise. */
export function shortDate(value: string) {
  const sameYear =
    new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", year: "numeric" }) ===
    new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", year: "numeric" });
  return formatDate(value, !sameYear);
}

/** IST date for an <input type="date"> (YYYY-MM-DD). */
/** India date of an entry, YYYY-MM-DD. */
function entryDay(iso: string) {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function inputDate(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/** Signed balance: above 0 they owe you, below 0 you owe them. */
function signedBalance(due: CustomerDueDetail) {
  return round2(due.pending - (due.advance ?? 0));
}

/** "₹500" when they owe you, "You'll give ₹500" when you owe them. */
function balanceText(balance: number) {
  return balance < -0.005 ? `You'll give ${formatRupees(-balance)}` : formatRupees(balance);
}

function lateText(days: number | null) {
  if (days === null || days <= 0) return null;
  return `${days}d late`;
}

export function DueDetailPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const from = readFromState(location.state);
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  // Just added from the Dues "+": show it right away (the card morphs in).
  const created = (location.state as { created?: CustomerDueDetail } | null)?.created;
  const createdHere = created && created.id === id ? created : null;
  const [justCreated] = useState(Boolean(createdHere));
  const [data, setData] = useState<CustomerDueDetail | null>(createdHere);
  const [loading, setLoading] = useState(!createdHere);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [sheet, setSheet] = useState<"got" | "gave" | "date" | "delete" | null>(null);
  /** Latest entry the admin is about to undo (confirm sheet open). */
  const [undoing, setUndoing] = useState<Entry | null>(null);
  /** Entry the admin is editing (the You got / You gave sheet opens filled in). */
  const [editing, setEditing] = useState<Entry | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const showBar = Boolean(isAdmin && data);
  // You gave / You got stay stuck at the bottom (above the phone nav), measured.
  const bar = useFixedBottomBar(rootRef, barRef, showBar);

  // Lift the scroll-to-top button above the bar (same as the Add stock button).
  useEffect(() => {
    if (!showBar) return;
    document.body.classList.add("has-fab");
    return () => document.body.classList.remove("has-fab");
  }, [showBar]);

  async function load() {
    if (!id) return;
    let moved = false;
    try {
      const { data: detail } = await api.getCustomerDue(id);
      // Only one due on this number: its own page is the ledger.
      if (detail.person && detail.person.bills.length === 1) {
        moved = true;
        navigate(`/dues/${detail.person.bills[0].id}`, { replace: true, state: location.state });
        return;
      }
      setData(detail);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load due");
    } finally {
      if (!moved) setLoading(false);
    }
  }

  useEffect(() => {
    if (!data || data.id !== id) setLoading(true);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function downloadStatement() {
    if (!id) return;
    setDownloading(true);
    setError(null);
    try {
      await api.downloadDueStatement(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download statement");
    } finally {
      setDownloading(false);
    }
  }

  if (loading) return <LoadingBlock label="Loading due…" />;
  if (!data) {
    return (
      <div className="space-y-3">
        <BackLink to={from ?? "/dues"} className="mb-4">
          {from ? backLabel(from) : "Back to dues"}
        </BackLink>
        <EmptyState title="Due not found" description={error || "This bill does not exist."} />
      </div>
    );
  }

  const advance = data.advance ?? 0;
  const owes = data.pending > 0.005;
  const late = owes && data.delayDays !== null && data.delayDays > 0;
  const urgency: DueUrgency = data.settled || advance > 0
    ? "upcoming"
    : late
      ? "overdue"
      : data.delayDays === 0
        ? "today"
        : data.delayDays === null
          ? "none"
          : "upcoming";
  const tone = URGENCY_TONE[urgency];
  const products = data.products.map((p) => p.label).filter(Boolean);
  const productSummary = products.length
    ? `${products[0]}${products.length > 1 ? ` +${products.length - 1} more` : ""}`
    : null;
  const newestFirst = [...data.entries].reverse();
  // Every "You gave" / "You got" can be edited or deleted (never the bill itself).
  const backText = from ? backLabel(from) : "Back to dues";
  const reminder = !owes
    ? null
    : dueReminderLink({
        customerName: data.customerName,
        customerPhone: data.customerPhone,
        dueAmount: data.pending,
        productLabels: products,
      });
  const gotCount = data.entries.filter((e) => e.kind === "got").length;
  const billCount = data.entries.filter((e) => e.kind === "bill").length;
  const gaveCount = data.entries.filter((e) => e.kind === "gave").length;

  const dateLine = advance > 0
    ? data.entries[0]?.kind === "got"
      ? "They paid you first"
      : "Extra money kept as advance"
    : data.settled
    ? data.settledAt
      ? `Cleared on ${formatDate(data.settledAt)}`
      : "Nothing pending"
    : data.dueDate
      ? `Collect by ${formatDate(data.dueDate)}`
      : "No collect-by date";
  const dateStatus = !owes
    ? null
    : late
      ? `${data.delayDays} day${data.delayDays === 1 ? "" : "s"} late`
      : data.delayDays === 0
        ? "due today"
        : data.delayDays !== null
          ? `in ${-data.delayDays} day${data.delayDays === -1 ? "" : "s"}`
          : null;

  const actions: Array<{
    key: string;
    label: string;
    icon: ReactNode;
    href?: string;
    onClick?: () => void;
    disabled?: boolean;
    busy?: boolean;
    className?: string;
  }> = [
    {
      key: "call",
      label: "Call",
      icon: <Phone className="h-[15px] w-[15px]" />,
      href: `tel:${data.customerPhone}`,
    },
    {
      key: "remind",
      label: "Remind",
      icon: <WhatsAppIcon className="h-[15px] w-[15px]" />,
      href: reminder ?? undefined,
      disabled: !reminder,
      className: "text-[#1DA851] dark:text-[#3BD07A]",
    },
    ...(isAdmin
      ? [
          {
            key: "date",
            label: "Date",
            icon: <CalendarDays className="h-[15px] w-[15px]" />,
            onClick: () => setSheet("date"),
            disabled: !owes,
          },
        ]
      : []),
    {
      key: "pdf",
      label: "PDF",
      icon: <Download className="h-[15px] w-[15px]" />,
      onClick: () => void downloadStatement(),
      busy: downloading,
    },
  ];

  return (
    <div ref={rootRef} className="mx-auto max-w-2xl pb-4">
      {/* Back · customer · private */}
      <div className="mb-2.5 flex items-center gap-2.5">
        <Link
          to={from ?? "/dues"}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[#E7EAF0] bg-white text-ink-900 shadow-sm transition hover:border-ink-300 dark:border-[rgb(var(--color-line))] dark:bg-surface"
          aria-label={backText}
          title={backText}
        >
          <ArrowLeft className="h-[18px] w-[18px]" />
        </Link>
        <div
          className={clsx(
            "grid h-10 w-10 shrink-0 place-items-center rounded-full text-[14px] font-bold",
            tone.avatar,
          )}
          aria-hidden
        >
          {initials(data.customerName)}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-[17px] font-bold leading-tight tracking-tight text-ink-900">
            {data.customerName}
          </h1>
          <p className="mt-px flex items-center gap-1.5 text-[12.5px] text-ink-400">
            <span className="tabular-nums">{data.customerPhone}</span>
            {isAdmin && data.duePrivate ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-ink-900/[0.07] px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-ink-700 dark:bg-white/10 dark:text-ink-800">
                <Lock className="h-2.5 w-2.5" strokeWidth={2.6} />
                Private
              </span>
            ) : null}
            {data.person ? (
              <span className="rounded-full bg-tide-500/10 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-tide-600 dark:text-tide-400">
                All dues
              </span>
            ) : data.noPurchase ? (
              <span className="rounded-full bg-indigo-500/10 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">
                No bill
              </span>
            ) : null}
          </p>
        </div>
        {isAdmin && data.noPurchase && !data.person ? (
          <button
            type="button"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[#E7EAF0] bg-white text-rose-600 shadow-sm transition hover:border-rose-300 dark:border-[rgb(var(--color-line))] dark:bg-surface dark:text-rose-400"
            aria-label={`Delete ${data.customerName}'s khata`}
            title="Delete"
            onClick={() => setSheet("delete")}
          >
            <Trash2 className="h-[17px] w-[17px]" />
          </button>
        ) : null}
      </div>

      {error ? (
        <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </div>
      ) : null}

      {/* Balance + quick actions */}
      <motion.section
        className={clsx("due-card px-3.5 pb-3 pt-3.5", justCreated && "due-card-new")}
        style={{ viewTransitionName: "due-hero" } as React.CSSProperties}
        initial={justCreated ? { scale: 0.97 } : false}
        animate={{ scale: 1 }}
        transition={{ type: "spring", stiffness: 300, damping: 22, delay: 0.25 }}
      >
        <div className="absolute inset-x-0 top-0 h-1" style={{ background: tone.accent }} aria-hidden />
        {justCreated ? (
          <motion.span
            className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[11px] font-bold text-white shadow-[0_6px_14px_-6px_rgba(16,185,129,0.9)]"
            initial={{ opacity: 0, scale: 0.4, y: -6 }}
            animate={{ opacity: [0, 1, 1, 0], scale: [0.4, 1.08, 1, 0.9], y: [-6, 0, 0, -4] }}
            transition={{ duration: 2.6, times: [0, 0.14, 0.85, 1], delay: 0.35 }}
          >
            <Check className="h-3 w-3" strokeWidth={3} />
            Added
          </motion.span>
        ) : null}
        <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink-400">
          {advance > 0 ? "You will give" : data.settled ? "Settled" : "You will get"}
        </p>
        <p
          className={clsx(
            "mt-px font-display text-[26px] font-bold leading-tight tracking-tight tabular-nums",
            data.settled || advance > 0
              ? "text-emerald-600 dark:text-emerald-400"
              : late
                ? "text-rose-600 dark:text-rose-400"
                : "text-ink-900",
          )}
        >
          {advance > 0
            ? formatRupees(advance)
            : data.settled
              ? data.noPurchase
                ? "All clear"
                : "Fully paid"
              : formatRupees(data.pending)}
        </p>
        <p className="mt-0.5 text-[12.5px] text-ink-500">
          {dateLine}
          {dateStatus ? (
            <>
              {" · "}
              <b
                className={clsx(
                  "font-bold",
                  late
                    ? "text-rose-600 dark:text-rose-400"
                    : data.delayDays === 0
                      ? "text-amber-600 dark:text-amber-300"
                      : "text-emerald-600 dark:text-emerald-400",
                )}
              >
                {dateStatus}
              </b>
            </>
          ) : null}
        </p>

        <div
          className="mt-2.5 grid gap-1.5"
          style={{ gridTemplateColumns: `repeat(${actions.length}, minmax(0, 1fr))` }}
        >
          {actions.map((action) => {
            const cls = clsx(
              "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-ink-900/[0.045] text-[12px] font-bold text-ink-700 transition hover:bg-ink-900/[0.08] dark:bg-white/[0.06] dark:text-ink-800 dark:hover:bg-white/10",
              action.disabled && "pointer-events-none opacity-40",
              action.className,
            );
            const inner = (
              <>
                {action.busy ? (
                  <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-tide-500" />
                ) : (
                  action.icon
                )}
                {action.label}
              </>
            );
            return action.href ? (
              <a
                key={action.key}
                href={action.href}
                className={cls}
                aria-disabled={action.disabled || undefined}
                {...(action.key === "remind" ? { target: "_blank", rel: "noreferrer" } : {})}
              >
                {inner}
              </a>
            ) : (
              <button
                key={action.key}
                type="button"
                className={cls}
                disabled={action.disabled || action.busy}
                onClick={action.onClick}
              >
                {inner}
              </button>
            );
          })}
        </div>
      </motion.section>

      {/* Entries, newest first, ending with the bill */}
      <div className="mb-1.5 mt-4 flex items-center justify-between gap-3 px-1">
        <h2 className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink-400">Entries</h2>
        <p className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-400">
          {[
            billCount ? `${billCount} bill${billCount === 1 ? "" : "s"}` : null,
            gaveCount ? `${gaveCount} given` : null,
            `${gotCount} payment${gotCount === 1 ? "" : "s"}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>

      <div className="due-card overflow-hidden !p-0">
        <div className="grid grid-cols-[minmax(0,1fr)_84px_84px] border-b border-[#EEF1F5] bg-ink-900/[0.025] text-[10px] font-bold uppercase tracking-[0.08em] text-ink-400 dark:border-[rgb(var(--color-line))] dark:bg-white/[0.03]">
          <span className="px-3 py-2">Entry</span>
          <span className="px-3 py-2 text-right">You gave</span>
          <span className="px-3 py-2 text-right">You got</span>
        </div>
        <ol>
          {newestFirst.map((entry) => (
            <EntryRow
              key={`${entry.kind}-${entry.id}`}
              entry={entry}
              due={data}
              productSummary={productSummary}
              billLink={
                <Link
                  to={`/bills/${entry.billId ?? data.id}`}
                  state={fromState(location)}
                  className="absolute inset-0 z-[1]"
                  aria-label={`Open bill ${entry.invoiceNumber ?? data.invoiceNumber}`}
                />
              }
              onUndo={isAdmin && entry.kind !== "bill" ? () => setUndoing(entry) : undefined}
              onEdit={isAdmin && entry.kind !== "bill" ? () => setEditing(entry) : undefined}
            />
          ))}
        </ol>
      </div>

      {showBar ? (
        <>
          {/* Room so the last rows aren't hidden behind the fixed bar. */}
          <div aria-hidden style={{ height: bar.height + 8 }} />
          {/* On <body> so "fixed" means the screen, not a page wrapper. */}
          {createPortal(
            <div
              ref={barRef}
              className={clsx(
                "fixed z-30 grid grid-cols-2 gap-2",
                // Hidden (not unmounted) under a sheet so its size stays measured.
                (sheet || undoing || editing) && "invisible",
                bar.mobile &&
                  "border-t border-ink-100/80 bg-white/95 px-3 py-2 backdrop-blur dark:bg-surface-elevated/95",
              )}
              style={
                bar.mobile
                  ? { left: 0, right: 0, bottom: bar.bottom }
                  : { left: bar.left, width: bar.width, bottom: 16 }
              }
            >
              <button
                type="button"
                className="h-11 rounded-xl bg-[#D93A3F] text-[14.5px] font-bold tracking-wide text-white shadow-[0_8px_18px_-10px_rgba(217,58,63,0.9)] transition hover:bg-[#C5333A]"
                onClick={() => setSheet("gave")}
              >
                YOU GAVE ₹
              </button>
              <button
                type="button"
                className="h-11 rounded-xl bg-[#0E9E76] text-[14.5px] font-bold tracking-wide text-white shadow-[0_8px_18px_-10px_rgba(14,158,118,0.9)] transition hover:bg-[#0C8C69] disabled:opacity-45 disabled:shadow-none"
                onClick={() => setSheet("got")}
              >
                YOU GOT ₹
              </button>
            </div>,
            document.body,
          )}
        </>
      ) : null}

      <AnimatePresence>
        {sheet === "got" && isAdmin ? (
          <GotSheet
            due={data}
            onClose={() => setSheet(null)}
            onSaved={async () => {
              setSheet(null);
              await load();
            }}
          />
        ) : null}
        {sheet === "gave" && isAdmin ? (
          <GaveSheet
            due={data}
            onClose={() => setSheet(null)}
            onSaved={(updated) => {
              setSheet(null);
              setData(updated);
            }}
          />
        ) : null}
        {editing && isAdmin && editing.kind === "got" ? (
          <GotSheet
            due={data}
            edit={editing}
            onClose={() => setEditing(null)}
            onSaved={async () => {
              setEditing(null);
              await load();
            }}
          />
        ) : null}
        {editing && isAdmin && editing.kind === "gave" ? (
          <GaveSheet
            due={data}
            edit={editing}
            onClose={() => setEditing(null)}
            onSaved={(updated) => {
              setEditing(null);
              setData(updated);
            }}
          />
        ) : null}
        {sheet === "date" && isAdmin ? (
          <DateSheet
            due={data}
            onClose={() => setSheet(null)}
            onSaved={(updated) => {
              setSheet(null);
              setData(updated);
            }}
          />
        ) : null}
        {sheet === "delete" && isAdmin ? (
          <Sheet labelledBy="delete-khata-title" busy={deleting} onClose={() => setSheet(null)}>
            <div className="mb-3 flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400">
                <Trash2 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 id="delete-khata-title" className="font-display text-lg font-bold text-ink-900">
                  Delete {data.customerName}'s khata?
                </h2>
                <p className="mt-0.5 text-sm text-ink-500">
                  All its entries go to the Recycle bin. You can restore it from there.
                </p>
              </div>
            </div>
            <ErrorNote error={error} />
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="btn-secondary !py-2.5"
                onClick={() => setSheet(null)}
                disabled={deleting}
              >
                Keep it
              </button>
              <button
                type="button"
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-rose-700 disabled:opacity-60"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  setError(null);
                  try {
                    await api.deleteBill(data.id, "delete");
                    navigate("/dues", { replace: true });
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Could not delete");
                    setDeleting(false);
                  }
                }}
              >
                <Trash2 className="h-4 w-4" />
                {deleting ? "Deleting…" : "Delete"}
              </button>
            </div>
          </Sheet>
        ) : null}
        {undoing && isAdmin ? (
          <UndoSheet
            due={data}
            entry={undoing}
            onClose={() => setUndoing(null)}
            onUndone={(updated) => {
              setUndoing(null);
              setData(updated);
            }}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/** One ledger row: what it was, and the amount under You gave or You got. */
function EntryRow({
  entry,
  due,
  productSummary,
  billLink,
  onUndo,
  onEdit,
}: {
  entry: Entry;
  due: CustomerDueDetail;
  productSummary: string | null;
  billLink: ReactNode;
  onUndo?: () => void;
  onEdit?: () => void;
}) {
  const isBill = entry.kind === "bill";
  const gave = entry.kind !== "got";
  const late = entry.kind === "got" ? lateText(entry.delayDays) : null;
  const title = isBill
    ? entry.invoiceNumber ?? due.invoiceNumber
    : entry.kind === "gave"
      ? "Given"
      : entry.method === "na" || !entry.methodLabel
        ? "Payment"
        : entry.methodLabel;
  const detail = isBill ? entry.productLabel ?? productSummary : entry.note;

  return (
    <li
      className={clsx(
        "relative grid grid-cols-[minmax(0,1fr)_84px_84px] border-b border-[#EEF1F5] last:border-b-0 dark:border-[rgb(var(--color-line))]",
        isBill && "transition hover:bg-tide-500/[0.04] active:bg-tide-500/[0.07]",
      )}
    >
      {isBill ? billLink : null}
      <div className="min-w-0 px-3 py-2">
        <p className="flex items-center gap-1 text-[12.5px] font-semibold text-ink-900">
          <span className="shrink-0 text-ink-500">{shortDate(entry.date)} ·</span>
          <span
            className={clsx(
              "truncate",
              isBill && "font-mono font-bold text-tide-600 dark:text-tide-400",
            )}
          >
            {title}
          </span>
          {isBill ? (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-tide-600 dark:text-tide-400" strokeWidth={2.6} />
          ) : null}
        </p>
        {detail || entry.photoIds?.length ? (
          <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-ink-500">
            {entry.photoIds?.length ? <PhotoCountButton ids={entry.photoIds} /> : null}
            {detail ? <span className="truncate">{detail}</span> : null}
          </p>
        ) : null}
        <p className="mt-0.5 flex min-h-[28px] flex-wrap items-center gap-x-1.5 text-[10.5px] text-ink-400">
          {isBill ? <span>Bill {formatRupees(entry.billTotal ?? due.billTotal)} ·</span> : null}
          {entry.balanceAfter < -0.005 ? (
            <span>
              You'll give{" "}
              <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatRupees(-entry.balanceAfter)}
              </span>
            </span>
          ) : (
            <span>
              Bal{" "}
              <span className="font-semibold tabular-nums text-ink-500">
                {formatRupees(entry.balanceAfter)}
              </span>
            </span>
          )}
          {late ? <b className="font-bold text-rose-600 dark:text-rose-400">· {late}</b> : null}
          <EntryActions onEdit={onEdit} onDelete={onUndo} />
        </p>
      </div>
      <div
        className={clsx(
          "px-3 py-2 text-right text-[13px] font-bold tabular-nums",
          gave && "bg-rose-500/[0.05] text-rose-600 dark:bg-rose-500/[0.08] dark:text-rose-400",
        )}
      >
        {gave ? formatRupees(entry.amount) : ""}
      </div>
      <div
        className={clsx(
          "px-3 py-2 text-right text-[13px] font-bold tabular-nums",
          !gave &&
            "bg-emerald-500/[0.06] text-emerald-600 dark:bg-emerald-500/[0.08] dark:text-emerald-400",
        )}
      >
        {!gave ? formatRupees(entry.amount) : ""}
      </div>
    </li>
  );
}

/**
 * Bottom sheet shared by the You gave / You got / Date / Undo sheets. On a
 * phone it sits flush on the bottom edge, and while the keyboard is open it
 * follows the visible area so it rests right on top of the keyboard (and
 * scrolls inside if it doesn't fit).
 */
export function Sheet({
  labelledBy,
  busy,
  onClose,
  children,
  place = "bottom",
}: {
  labelledBy: string;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
  /** "top": card under the header, for sheets you type in. The keyboard
   *  then opens below it, so iPhone never has to push the page up (iOS 26
   *  sometimes doesn't put it back, leaving a blank area). */
  place?: "top" | "bottom";
}) {
  const top = place === "top";
  const viewport = useVisualViewportStyle(!top);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const isPresent = useIsPresent();

  // Closing: drop the keyboard first (✕ / Save tapped while typing), so the
  // phone gives the screen back before the sheet goes away.
  useEffect(() => {
    if (isPresent) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && dialogRef.current?.contains(active)) active.blur();
  }, [isPresent]);

  // Keyboard closed while the sheet stays open (e.g. tapping the date box):
  // if iPhone left the page shifted, put it back once nobody is typing.
  useEffect(() => {
    let timer = 0;
    const onFocusOut = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const el = document.activeElement;
        const typing =
          el instanceof HTMLTextAreaElement ||
          (el instanceof HTMLInputElement && !["date", "button", "checkbox", "radio"].includes(el.type));
        if (!typing && (window.scrollX || window.scrollY)) window.scrollTo(0, 0);
      }, 300);
    };
    document.addEventListener("focusout", onFocusOut, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("focusout", onFocusOut, true);
    };
  }, []);

  // After it's gone: iPhone can leave the page shifted / the old keyboard
  // area blank. The page itself never scrolls (only <main> does), so put it
  // back at the top and let fixed bars re-measure.
  useEffect(
    () => () => {
      const reset = () => {
        if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
      };
      reset();
      window.setTimeout(reset, 120);
      window.setTimeout(() => {
        reset();
        window.dispatchEvent(new Event("resize"));
      }, 450);
    },
    [],
  );

  const keyboardOpen =
    typeof viewport?.height === "number" && viewport.height < window.innerHeight - 120;
  return (
    <motion.div
      className={clsx(
        "fixed inset-x-0 top-0 z-50 flex h-[100dvh] justify-center bg-ink-950/45 sm:items-center sm:p-4",
        top
          ? "items-start px-3 pt-[calc(env(safe-area-inset-top)+3.75rem)] sm:pt-[calc(env(safe-area-inset-top)+4.75rem)]"
          : "items-end",
      )}
      style={top ? undefined : viewport}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={() => !busy && onClose()}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        initial={{ opacity: 0, y: top ? -16 : 32, scale: top ? 0.98 : 1 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: top ? -12 : 24, scale: top ? 0.98 : 1 }}
        transition={{ type: "spring", stiffness: 420, damping: 36 }}
        className={clsx(
          "w-full max-w-md overflow-y-auto overflow-x-hidden overscroll-contain border border-white/70 bg-white shadow-lift dark:border-white/10 dark:bg-surface-elevated sm:rounded-3xl sm:border-b sm:px-5 sm:pb-5 sm:pt-5",
          top
            ? "max-h-[calc(100dvh-6rem)] rounded-3xl px-4 pb-4 pt-3.5"
            : "max-h-full rounded-t-[28px] border-b-0 px-4 pt-2",
        )}
        style={
          top
            ? undefined
            : { paddingBottom: keyboardOpen ? 12 : "calc(16px + env(safe-area-inset-bottom))" }
        }
        onClick={(event) => event.stopPropagation()}
      >
        {/* Grab handle (phones, bottom sheet). */}
        {top ? null : (
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-ink-900/15 dark:bg-white/20 sm:hidden" aria-hidden />
        )}
        {children}
      </motion.div>
    </motion.div>
  );
}

function SheetHeader({
  id,
  eyebrow,
  eyebrowClass,
  due,
  busy,
  onClose,
}: {
  id: string;
  eyebrow: string;
  eyebrowClass: string;
  due: CustomerDueDetail;
  busy: boolean;
  onClose: () => void;
}) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className={clsx("text-[10.5px] font-bold uppercase tracking-[0.14em]", eyebrowClass)}>{eyebrow}</p>
        <h2 id={id} className="truncate font-display text-[17px] font-bold leading-tight text-ink-900">
          {due.customerName}
          <span className="ml-1.5 text-[13px] font-semibold text-ink-400">
            · Bal{" "}
            <span className="tabular-nums text-ink-700 dark:text-ink-800">
              {balanceText(signedBalance(due))}
            </span>
          </span>
        </h2>
      </div>
      <button
        type="button"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink-900/[0.05] text-ink-500 transition hover:bg-ink-900/10 dark:bg-white/10"
        onClick={onClose}
        disabled={busy}
        aria-label="Close"
      >
        <X className="h-[18px] w-[18px]" />
      </button>
    </div>
  );
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p className="mt-3 rounded-2xl bg-orange-50 px-4 py-3 text-sm text-ember-500 dark:bg-orange-500/10">
      {error}
    </p>
  );
}

export function AmountField({
  id,
  value,
  onChange,
  tone,
  invalid,
  placeholder,
  trailing,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  tone: "gave" | "got";
  invalid?: boolean;
  placeholder?: string;
  /** Right side of the box (the date icon). */
  trailing?: ReactNode;
}) {
  return (
    // A div (not a label): the date icon inside is its own control.
    <div
      className={clsx(
        "flex items-center gap-1.5 rounded-2xl border-[1.5px] bg-white py-1.5 pl-3.5 pr-1.5 dark:bg-surface",
        invalid
          ? "border-rose-500"
          : tone === "gave"
            ? "border-rose-400/80 focus-within:border-rose-500"
            : "border-emerald-500/80 focus-within:border-emerald-500",
      )}
    >
      <label htmlFor={id} className="font-display text-2xl font-bold text-ink-400">
        ₹
      </label>
      <input
        id={id}
        className="w-full min-w-0 bg-transparent font-display text-2xl font-bold tabular-nums text-ink-900 outline-none placeholder:text-ink-300"
        type="number"
        inputMode="decimal"
        min={0.01}
        step="0.01"
        autoComplete="off"
        enterKeyHint="done"
        value={value}
        autoFocus
        placeholder={placeholder ?? "0"}
        onChange={(event) => onChange(event.target.value)}
      />
      {trailing}
    </div>
  );
}

type PayMethod = "cash" | "online" | "na";

const METHODS: Array<{ value: PayMethod; label: string }> = [
  { value: "cash", label: "Cash" },
  { value: "online", label: "Online" },
  { value: "na", label: "N/A" },
];

/** "You got": amount + Cash / Online / N/A, up to what's pending. */
function GotSheet({
  due,
  edit,
  onClose,
  onSaved,
}: {
  due: CustomerDueDetail;
  /** Set to change an existing "You got" instead of adding one. */
  edit?: Entry;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [amount, setAmount] = useState(edit ? String(edit.amount) : "");
  const [method, setMethod] = useState<PayMethod | null>(
    edit && METHODS.some((m) => m.value === edit.method) ? (edit.method as PayMethod) : null,
  );
  const [note, setNote] = useState(edit?.note ?? "");
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [paidOn, setPaidOn] = useState(edit ? entryDay(edit.date) : todayIST);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = evalAmount(amount);
  // Any amount: over what's owed is kept as advance (you'll give it back).
  const left = value !== null && value > 0 ? round2(signedBalance(due) + (edit?.amount ?? 0) - value) : null;

  async function save() {
    if (value === null || !Number.isFinite(value) || value <= 0) {
      setError("Enter the amount you got");
      return;
    }
    if (!method) {
      setError("Select Cash, Online or N/A");
      return;
    }
    if (photosBusy(photos)) {
      setError("Photos are still uploading. Please wait a moment.");
      return;
    }
    if (photosFailed(photos)) {
      setError("A photo didn't upload. Tap Retry on it, or remove it.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const paid = round2(value);
      if (edit) {
        await api.editDuePayment(due.id, edit.id, {
          amount: paid,
          method,
          paidAt: paidOn,
          note: note.trim() || null,
        });
        await onSaved();
        return;
      }
      await api.settleDue(due.id, {
        mode: "custom",
        method,
        amount: paid,
        paidAt: paidOn,
        note: note.trim() || null,
        photoIds: photoIdsOf(photos),
      });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save payment");
      setSaving(false);
    }
  }

  return (
    <Sheet labelledBy="due-got-title" busy={saving} onClose={onClose} place="top">
      <SheetHeader
        id="due-got-title"
        eyebrow={edit ? "Edit · You got" : "You got"}
        eyebrowClass="text-emerald-600 dark:text-emerald-400"
        due={due}
        busy={saving}
        onClose={onClose}
      />
      <CalcAmount
        id="due-got-amount"
        value={amount}
        tone="got"
        trailing={<EntryDateIcon value={paidOn} onChange={setPaidOn} prefix="Got on" tone="got" />}
        placeholder={due.pending > 0 ? String(round2(due.pending)) : "0"}
        onChange={(next) => {
          setAmount(next);
          setError(null);
        }}
      />
      <p
        className={clsx(
          "mt-1.5 min-h-[18px] text-xs font-medium",
          left !== null && left < -0.005
            ? "text-emerald-600 dark:text-emerald-400"
            : "text-ink-500",
        )}
      >
        {left === null
            ? ""
            : left > 0.005
              ? `${formatINR(left)} will still be pending`
              : left < -0.005
                ? `${formatINR(-left)} extra kept as advance (you'll give)`
                : "Balance will be clear"}
      </p>

      <CalcKeypad
        value={amount}
        tone="got"
        onChange={(next) => {
          setAmount(next);
          setError(null);
        }}
      />

      <div className="mt-1 grid grid-cols-3 gap-2">
        {METHODS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={clsx(
              "rounded-xl border px-3 py-2.5 text-sm font-bold transition",
              method === option.value
                ? "border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                : "border-ink-100 bg-white text-ink-700 hover:border-ink-300 dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated",
            )}
            onClick={() => {
              setMethod(option.value);
              setError(null);
            }}
          >
            {option.label}
          </button>
        ))}
      </div>

      <label className="mt-2 block">
        <span className="mb-1 block text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-400">
          Note
        </span>
        <input
          id="due-got-note"
          className="field sheet-field"
          maxLength={200}
          autoComplete="off"
          value={note}
          placeholder="Cheque, finance payout, part payment…"
          onChange={(event) => setNote(event.target.value)}
        />
      </label>

      {edit ? null : (
        <div className="mt-2">
          <PhotoPicker value={photos} onChange={setPhotos} size="sm" disabled={saving} />
        </div>
      )}

      <ErrorNote error={error} />

      <button
        type="button"
        className="mt-3 h-12 w-full rounded-2xl bg-[#0E9E76] text-[15px] font-bold text-white transition hover:bg-[#0C8C69] disabled:opacity-60"
        disabled={saving}
        onClick={() => void save()}
      >
        {saving ? "Saving…" : value && value > 0 ? `Save ${formatRupees(value)}` : "Save"}
      </button>
    </Sheet>
  );
}

/** "You gave": money given / an amount added without a new bill. */
function GaveSheet({
  due,
  edit,
  onClose,
  onSaved,
}: {
  due: CustomerDueDetail;
  /** Set to change an existing "You gave" instead of adding one. */
  edit?: Entry;
  onClose: () => void;
  onSaved: (updated: CustomerDueDetail) => void;
}) {
  const [amount, setAmount] = useState(edit ? String(edit.amount) : "");
  const [note, setNote] = useState(edit?.note ?? "");
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [dueDate, setDueDate] = useState(inputDate(due.settled ? null : due.dueDate));
  const [givenOn, setGivenOn] = useState(edit ? entryDay(edit.date) : todayIST);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = evalAmount(amount);
  const after = value !== null && value > 0 ? round2(signedBalance(due) - (edit?.amount ?? 0) + value) : null;

  async function save() {
    if (value === null || !Number.isFinite(value) || value <= 0) {
      setError("Enter the amount you gave");
      return;
    }
    if (photosBusy(photos)) {
      setError("Photos are still uploading. Please wait a moment.");
      return;
    }
    if (photosFailed(photos)) {
      setError("A photo didn't upload. Tap Retry on it, or remove it.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { data: updated } = edit
        ? await api.editDueCharge(due.id, edit.id, {
            amount: round2(value),
            note: note.trim() || null,
            dueDate: dueDate || null,
            givenAt: givenOn,
          })
        : await api.addDueCharge(due.id, {
            amount: round2(value),
            note: note.trim() || null,
            dueDate: dueDate || null,
            givenAt: givenOn,
            photoIds: photoIdsOf(photos),
          });
      onSaved(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
      setSaving(false);
    }
  }

  return (
    <Sheet labelledBy="due-gave-title" busy={saving} onClose={onClose} place="top">
      <SheetHeader
        id="due-gave-title"
        eyebrow={edit ? "Edit · You gave" : "You gave"}
        eyebrowClass="text-rose-600 dark:text-rose-400"
        due={due}
        busy={saving}
        onClose={onClose}
      />
      <CalcAmount
        id="due-gave-amount"
        value={amount}
        tone="gave"
        trailing={<EntryDateIcon value={givenOn} onChange={setGivenOn} prefix="Given on" tone="gave" />}
        onChange={(next) => {
          setAmount(next);
          setError(null);
        }}
      />
      <p className="mt-1.5 min-h-[18px] text-xs font-medium text-ink-500">
        {after !== null ? (
          <>
            Balance becomes{" "}
            <b
              className={clsx(
                "tabular-nums",
                after < -0.005
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-600 dark:text-rose-400",
              )}
            >
              {balanceText(after)}
            </b>
          </>
        ) : (
          "Added to what he owes"
        )}
      </p>

      <CalcKeypad
        value={amount}
        tone="gave"
        onChange={(next) => {
          setAmount(next);
          setError(null);
        }}
      />

      <div className="mt-1 grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] gap-2">
        <label className="min-w-0">
          <span className="mb-1 block text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-400">
            Note
          </span>
          <input
            id="due-gave-note"
            className="field sheet-field"
            maxLength={200}
            autoComplete="off"
            value={note}
            placeholder="Cash lent, repair…"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        <label className="min-w-0">
          <span className="mb-1 block text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-400">
            Collect by
          </span>
          <input
            id="due-gave-date"
            className="field sheet-field sheet-date"
            type="date"
            value={dueDate}
            onChange={(event) => setDueDate(event.target.value)}
          />
        </label>
      </div>

      {edit ? null : (
        <div className="mt-2">
          <PhotoPicker value={photos} onChange={setPhotos} size="sm" disabled={saving} />
        </div>
      )}

      <ErrorNote error={error} />

      <button
        type="button"
        className="mt-3 h-12 w-full rounded-2xl bg-[#D93A3F] text-[15px] font-bold text-white transition hover:bg-[#C5333A] disabled:opacity-60"
        disabled={saving}
        onClick={() => void save()}
      >
        {saving ? "Saving…" : value && value > 0 ? `Save ${formatRupees(value)}` : "Save"}
      </button>
    </Sheet>
  );
}

/** Change or clear the collect-by (promised) date. */
function DateSheet({
  due,
  onClose,
  onSaved,
}: {
  due: CustomerDueDetail;
  onClose: () => void;
  onSaved: (updated: CustomerDueDetail) => void;
}) {
  const [value, setValue] = useState(inputDate(due.dueDate));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(next: string | null) {
    setSaving(true);
    setError(null);
    try {
      const { data: updated } = await api.setDueDate(due.id, next);
      onSaved(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the date");
      setSaving(false);
    }
  }

  return (
    <Sheet labelledBy="due-date-title" busy={saving} onClose={onClose} place="top">
      <SheetHeader
        id="due-date-title"
        eyebrow="Collect by"
        eyebrowClass="text-tide-600 dark:text-tide-400"
        due={due}
        busy={saving}
        onClose={onClose}
      />
      <input
        className="field sheet-field sheet-date"
        type="date"
        value={value}
        aria-label="Collect by date"
        onChange={(event) => setValue(event.target.value)}
      />
      <ErrorNote error={error} />
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          className="btn-secondary !py-2.5"
          disabled={saving || !due.dueDate}
          onClick={() => void save(null)}
        >
          Remove date
        </button>
        <button
          type="button"
          className="due-btn-dark h-11 rounded-2xl text-sm font-bold disabled:opacity-60"
          disabled={saving || !value}
          onClick={() => void save(value)}
        >
          {saving ? "Saving…" : "Save date"}
        </button>
      </div>
    </Sheet>
  );
}

/** "Undo this entry?" for the newest You gave / You got. */
function UndoSheet({
  due,
  entry,
  onClose,
  onUndone,
}: {
  due: CustomerDueDetail;
  entry: Entry;
  onClose: () => void;
  onUndone: (updated: CustomerDueDetail) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const got = entry.kind === "got";
  const balanceNow = signedBalance(due);
  const pendingAfter = round2(balanceNow + (got ? entry.amount : -entry.amount));
  const what = got
    ? `${formatRupees(entry.amount)} ${entry.method === "na" || !entry.methodLabel ? "payment" : entry.methodLabel.toLowerCase()} on ${formatDate(entry.date)}`
    : `${formatRupees(entry.amount)} given on ${formatDate(entry.date)}`;

  async function undo() {
    setSaving(true);
    setError(null);
    try {
      const { data: updated } = got
        ? await api.undoDuePayment(due.id, entry.id)
        : await api.undoDueCharge(due.id, entry.id);
      onUndone(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete");
      setSaving(false);
    }
  }

  return (
    <Sheet labelledBy="undo-entry-title" busy={saving} onClose={onClose}>
      <div className="mb-3 flex items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400">
          <Trash2 className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h2 id="undo-entry-title" className="font-display text-lg font-bold text-ink-900">
            {got ? "Delete this payment?" : "Delete this entry?"}
          </h2>
          <p className="mt-0.5 text-sm text-ink-500">
            {what}
            {got ? ` from ${due.customerName}` : ` to ${due.customerName}`}
          </p>
        </div>
      </div>

      <div className="rounded-2xl bg-ink-900/[0.04] px-3.5 py-2.5 text-sm dark:bg-white/5">
        <p className="flex items-center justify-between gap-2">
          <span className="text-ink-500">Balance now</span>
          <span className="font-semibold tabular-nums text-ink-900">{balanceText(balanceNow)}</span>
        </p>
        <p className="mt-1 flex items-center justify-between gap-2">
          <span className="text-ink-500">Balance after delete</span>
          <span
            className={clsx(
              "font-bold tabular-nums",
              got ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400",
            )}
          >
            {balanceText(pendingAfter)}
          </span>
        </p>
      </div>
      {got ? (
        <p className="mt-2 text-xs text-ink-500">
          The payment is removed from the entries and its amount comes off the bill's{" "}
          {entry.method === "na" || !entry.methodLabel ? "payments" : `${entry.methodLabel.toLowerCase()} total`}.
        </p>
      ) : null}

      <ErrorNote error={error} />

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" className="btn-secondary !py-2.5" onClick={onClose} disabled={saving}>
          Keep it
        </button>
        <button
          type="button"
          className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-rose-700 disabled:opacity-60"
          onClick={() => void undo()}
          disabled={saving}
        >
          <Trash2 className="h-4 w-4" />
          {saving ? "Deleting…" : "Delete"}
        </button>
      </div>
    </Sheet>
  );
}
