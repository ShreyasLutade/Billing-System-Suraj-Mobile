import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import { format } from "date-fns";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  BookOpenText,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileText,
  HandCoins,
  KeyRound,
  Landmark,
  MonitorSmartphone,
  PackagePlus,
  Receipt,
  Smartphone,
  TriangleAlert,
  UserRound,
  X,
} from "lucide-react";
import { BackButton, LoadingBlock } from "../components/ui";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { HeroSparkles } from "../components/AnalyticsBackdrop";
import { api } from "../lib/api";
import { formatRupees, initials } from "../lib/dueStatus";
import { fromState } from "../lib/navMemory";
import type { DayBook } from "../types";

const IST_TODAY = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

function shiftDay(day: string, by: number) {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + by);
  return format(d, "yyyy-MM-dd");
}

const time = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(
    new Date(iso),
  );

/** Same name → same colour, so a person is easy to spot everywhere. */
const HOLDER_GRADIENTS = [
  "from-[#10B981] to-[#047857]",
  "from-[#3B82F6] to-[#1D4ED8]",
  "from-[#F59E0B] to-[#B45309]",
  "from-[#8B5CF6] to-[#6D28D9]",
  "from-[#EC4899] to-[#BE185D]",
  "from-[#14B8A6] to-[#0F766E]",
];
function gradientFor(name: string) {
  let hash = 0;
  for (const ch of name.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return HOLDER_GRADIENTS[hash % HOLDER_GRADIENTS.length];
}

const rise = {
  hidden: { opacity: 0, y: 14 },
  show: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { type: "spring" as const, stiffness: 260, damping: 26, delay: Math.min(i, 12) * 0.05 },
  }),
};

/**
 * Analytics → Day book: one day of the shop for the owner to check from
 * anywhere — money in by mode, what happened to cash, who has the cash,
 * every mobile sold, and what each person did, minute by minute.
 */
export function DayBookPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [day, setDay] = useState(IST_TODAY);
  const [data, setData] = useState<DayBook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pickerRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(
    (quiet = false) => {
      if (!quiet) setData(null);
      api
        .dayBook(day)
        .then(({ data: next }) => {
          setData(next);
          setError(null);
        })
        .catch((err) => setError(err instanceof Error ? err.message : "Could not load the day"));
    },
    [day],
  );
  useEffect(() => load(), [load]);

  // Today stays live: refresh every minute while the page is open.
  useEffect(() => {
    if (day !== IST_TODAY()) return;
    const timer = window.setInterval(() => load(true), 60_000);
    return () => window.clearInterval(timer);
  }, [day, load]);

  const today = IST_TODAY();
  const dayLabel =
    day === today
      ? `Today · ${format(new Date(`${day}T12:00:00`), "d MMM")}`
      : day === shiftDay(today, -1)
        ? `Yesterday · ${format(new Date(`${day}T12:00:00`), "d MMM")}`
        : format(new Date(`${day}T12:00:00`), "EEE, d MMM yyyy");

  return (
    <div className="mx-auto max-w-2xl pb-8">
      <BackButton className="mb-3" onClick={() => navigate("/analytics")}>
        Analytics
      </BackButton>

      {/* Title + day switcher */}
      <div className="mb-3 flex items-center gap-2.5">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#FBBF24] to-[#F59E0B] text-white shadow-[0_10px_22px_-12px_rgba(245,158,11,0.9)]">
          <BookOpenText className="h-5 w-5" strokeWidth={2.3} />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-[22px] font-bold leading-tight tracking-tight text-ink-900">Day book</h1>
          <p className="flex items-center gap-1.5 text-[12px] text-ink-500">
            {data?.isToday ? (
              <>
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                Live · updates every minute
              </>
            ) : (
              "Everything done in the shop that day"
            )}
          </p>
        </div>
      </div>

      <div className="mb-4 flex items-center gap-1.5 rounded-2xl border border-ink-100 bg-white/85 p-1 shadow-soft backdrop-blur dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated/85">
        <button
          type="button"
          className="grid h-10 w-10 place-items-center rounded-xl text-ink-700 transition hover:bg-ink-900/5"
          aria-label="Day before"
          onClick={() => setDay((d) => shiftDay(d, -1))}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button
          type="button"
          className="relative flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl text-[14px] font-bold text-ink-900 transition hover:bg-ink-900/5"
          onClick={() => {
            const input = pickerRef.current;
            if (!input) return;
            try {
              input.showPicker();
            } catch {
              input.focus();
            }
          }}
        >
          <CalendarDays className="h-4 w-4 text-amber-500" />
          {dayLabel}
          <input
            ref={pickerRef}
            type="date"
            max={today}
            value={day}
            onChange={(e) => e.target.value && setDay(e.target.value)}
            className="pointer-events-none absolute inset-0 opacity-0"
            tabIndex={-1}
            aria-hidden
          />
        </button>
        <button
          type="button"
          className="grid h-10 w-10 place-items-center rounded-xl text-ink-700 transition hover:bg-ink-900/5 disabled:opacity-30"
          aria-label="Next day"
          disabled={day >= today}
          onClick={() => setDay((d) => shiftDay(d, 1))}
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {error ? <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
      {!data ? (
        <LoadingBlock label="Loading the day…" />
      ) : (
        <AnimatePresence mode="wait">
          <motion.div key={data.date} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Hero data={data} />
            <Holders data={data} fromHere={fromState(location)} />
            <Sales data={data} fromHere={fromState(location)} />
            <People data={data} />
            <Timeline data={data} fromHere={fromState(location)} />
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  );
}

function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-2 mt-6 flex items-baseline justify-between gap-3 px-1">
      <h2 className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-400">{title}</h2>
      {hint ? <span className="text-[11.5px] text-ink-400">{hint}</span> : null}
    </div>
  );
}

/* ---------- Hero: the day's business ---------- */
function Hero({ data }: { data: DayBook }) {
  const t = data.totals;
  const tiles = [
    { key: "cash", label: "Cash", value: t.cash, icon: Banknote, tone: "text-[#5CE0AE]", glow: "bg-[#10B981]" },
    { key: "online", label: "Online", value: t.online, icon: MonitorSmartphone, tone: "text-[#8AB4FF]", glow: "bg-[#3B82F6]" },
    { key: "card", label: "Card", value: t.card, icon: CreditCard, tone: "text-[#C4B5FD]", glow: "bg-[#8B5CF6]" },
  ];
  return (
    <motion.section
      variants={rise}
      initial="hidden"
      animate="show"
      custom={0}
      className="fx-sheen relative overflow-hidden rounded-[1.4rem] bg-[radial-gradient(120%_140%_at_0%_0%,#1B2740_0%,#0E1626_55%)] p-5 text-white shadow-lift"
    >
      <HeroSparkles />
      <div className="relative text-center">
        <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-[#8EA0BC]">
          {data.isToday ? "Today's business" : "Business that day"}
        </p>
        <p className="mt-2 font-display text-[clamp(2.2rem,10vw,3.1rem)] font-bold leading-none tracking-tight tabular-nums">
          <AnimatedNumber value={t.total} format={formatRupees} duration={1.2} fit className="w-full text-center" />
        </p>
        <p className="mt-2 text-[13px] text-[#C4CEDD]">
          {t.bills} bill{t.bills === 1 ? "" : "s"} · {t.mobiles} mobile{t.mobiles === 1 ? "" : "s"} sold
          {t.gstInvoices ? ` · ${t.gstInvoices} GST invoice${t.gstInvoices === 1 ? "" : "s"}` : ""}
        </p>
        <div className="mt-4 grid grid-cols-3 gap-2">
          {tiles.map((tile, i) => {
            const Icon = tile.icon;
            return (
              <motion.div
                key={tile.key}
                initial={{ opacity: 0, y: 12, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ delay: 0.25 + i * 0.08, type: "spring", stiffness: 300, damping: 22 }}
                className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/[0.06] px-2 py-3 backdrop-blur"
              >
                <span className={clsx("absolute -right-4 -top-4 h-12 w-12 rounded-full opacity-30 blur-xl", tile.glow)} />
                <Icon className={clsx("mx-auto h-4 w-4", tile.tone)} strokeWidth={2.3} />
                <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#8EA0BC]">{tile.label}</p>
                <p className="mt-0.5 text-[15px] font-bold tabular-nums">
                  <AnimatedNumber value={tile.value} format={formatRupees} fit className="w-full text-center" />
                </p>
              </motion.div>
            );
          })}
        </div>
        {t.finance > 0 || t.due > 0 ? (
          <div className="mt-2.5 flex flex-wrap justify-center gap-1.5 text-[11.5px] font-semibold">
            {t.finance > 0 ? (
              <span className="rounded-full bg-white/10 px-2.5 py-1 text-[#C4B5FD]">Finance {formatRupees(t.finance)}</span>
            ) : null}
            {t.due > 0 ? (
              <span className="rounded-full bg-orange-300/15 px-2.5 py-1 text-orange-300">Due given {formatRupees(t.due)}</span>
            ) : null}
          </div>
        ) : null}
      </div>
    </motion.section>
  );
}

/* ---------- What happened to cash ---------- */
/* ---------- Who has the cash ---------- */
function Holders({ data, fromHere }: { data: DayBook; fromHere: unknown }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!data.holders.length) return null;
  const total = data.holders.reduce((s, h) => s + h.amount, 0) || 1;
  return (
    <>
      <SectionTitle title="Who has the cash" hint="Tap a name to see the mobiles" />
      <div className="grid grid-cols-2 gap-2.5">
        {data.holders.map((h, i) => {
          const missing = h.name === "Not written";
          return (
            <motion.button
              type="button"
              key={h.name}
              variants={rise}
              initial="hidden"
              animate="show"
              custom={i + 2}
              whileTap={{ scale: 0.97 }}
              onClick={() => setOpen(h.name)}
              className={clsx(
                "relative overflow-hidden rounded-[20px] border p-3.5 text-left shadow-soft",
                missing
                  ? "border-amber-300 bg-amber-50 dark:border-amber-400/40 dark:bg-amber-500/10"
                  : "border-ink-100 bg-white dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated",
              )}
            >
              {!missing ? (
                <span
                  className={clsx(
                    "pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-gradient-to-br opacity-20 blur-2xl",
                    gradientFor(h.name),
                  )}
                />
              ) : null}
              <div className="relative flex items-center gap-2">
                <span
                  className={clsx(
                    "grid h-9 w-9 shrink-0 place-items-center rounded-full text-[13px] font-bold text-white shadow-md",
                    missing ? "bg-amber-500" : clsx("bg-gradient-to-br", gradientFor(h.name)),
                  )}
                >
                  {missing ? <TriangleAlert className="h-4 w-4" /> : initials(h.name)}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-bold text-ink-900">{h.name}</span>
                  <span className="block text-[11px] text-ink-500">
                    {h.bills} bill{h.bills === 1 ? "" : "s"}
                  </span>
                </span>
              </div>
              <p className="relative mt-2.5 font-display text-[20px] font-bold tabular-nums text-ink-900">
                <AnimatedNumber value={h.amount} format={formatRupees} />
              </p>
              <span className="relative mt-1.5 block h-1.5 overflow-hidden rounded-full bg-ink-900/[0.06] dark:bg-white/10">
                <motion.span
                  className={clsx("block h-full rounded-full bg-gradient-to-r", missing ? "from-amber-400 to-amber-500" : gradientFor(h.name))}
                  style={{ originX: 0 }}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: h.amount / total }}
                  transition={{ type: "spring", stiffness: 110, damping: 20, delay: 0.4 + i * 0.06 }}
                />
              </span>
            </motion.button>
          );
        })}
      </div>
      <AnimatePresence>
        {open ? <HolderSheet key="sheet" name={open} data={data} fromHere={fromHere} onClose={() => setOpen(null)} /> : null}
      </AnimatePresence>
    </>
  );
}

/* ---------- Popup: the mobiles behind one person's cash ---------- */
function HolderSheet({
  name,
  data,
  fromHere,
  onClose,
}: {
  name: string;
  data: DayBook;
  fromHere: unknown;
  onClose: () => void;
}) {
  const missing = name === "Not written";
  const rows = data.sales.filter((s) => s.cash > 0 && s.cashHolder === name);
  const total = rows.reduce((sum, s) => sum + s.cash, 0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return createPortal(
    <motion.div
      className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <button type="button" aria-label="Close" className="absolute inset-0 bg-[#0B1220]/55 backdrop-blur-[3px]" onClick={onClose} />
      <motion.div
        role="dialog"
        aria-label={`Cash with ${name}`}
        className="relative flex max-h-[82vh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl dark:bg-surface-elevated sm:rounded-[28px]"
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: "spring", stiffness: 260, damping: 30 }}
        drag="y"
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.6 }}
        onDragEnd={(_, info) => {
          if (info.offset.y > 110 || info.velocity.y > 600) onClose();
        }}
      >
        <div
          className={clsx(
            "relative overflow-hidden px-5 pb-5 pt-3 text-white",
            missing ? "bg-gradient-to-br from-amber-500 to-orange-600" : clsx("bg-gradient-to-br", gradientFor(name)),
          )}
        >
          <span className="fx-sheen pointer-events-none absolute inset-0" />
          <span className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/20 blur-3xl" />
          <span className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-white/50" />
          <div className="relative flex items-center gap-3">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/25 text-[16px] font-bold ring-2 ring-white/40 backdrop-blur">
              {missing ? <TriangleAlert className="h-5 w-5" /> : initials(name)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-bold uppercase tracking-[0.16em] text-white/80">Cash with</span>
              <span className="block truncate text-[19px] font-bold leading-tight">{name}</span>
            </span>
            <button type="button" aria-label="Close" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-white/20 transition active:scale-90">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="relative mt-4 flex items-end justify-between">
            <span className="font-display text-[32px] font-bold leading-none tabular-nums">
              <AnimatedNumber value={total} format={formatRupees} />
            </span>
            <span className="rounded-full bg-white/20 px-2.5 py-1 text-[12px] font-bold">
              {rows.length} mobile{rows.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>
        <ul className="flex-1 space-y-2 overflow-y-auto overscroll-contain p-3 pb-[max(env(safe-area-inset-bottom),12px)]">
          {rows.map((s, i) => (
            <motion.li
              key={s.id}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.12 + i * 0.05, type: "spring", stiffness: 260, damping: 24 }}
            >
              <Link
                to={`/bills/${s.id}`}
                state={fromHere}
                className="flex items-center gap-3 rounded-2xl border border-ink-100 bg-white p-3 transition active:scale-[0.98] dark:border-[rgb(var(--color-line))] dark:bg-surface"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#1E293B] to-[#0F172A] text-white">
                  <Smartphone className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-bold text-ink-900">
                    {s.items.map((it) => it.label).join(", ")}
                  </span>
                  <span className="block truncate text-[11.5px] text-ink-500">
                    {s.customerName} · {time(s.at)}
                    {s.total > s.cash ? ` · bill ${formatRupees(s.total)}` : ""}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[13px] font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                  {formatRupees(s.cash)}
                </span>
              </Link>
            </motion.li>
          ))}
          {rows.length === 0 ? <li className="py-6 text-center text-sm text-ink-500">No mobiles found.</li> : null}
        </ul>
      </motion.div>
    </motion.div>,
    document.body,
  );
}

/* ---------- Every mobile sold ---------- */
function Sales({ data, fromHere }: { data: DayBook; fromHere: unknown }) {
  return (
    <>
      <SectionTitle title="Mobiles sold" hint={`${data.sales.length} bill${data.sales.length === 1 ? "" : "s"}`} />
      {data.sales.length === 0 ? (
        <Empty text="No bills this day." />
      ) : (
        <div className="space-y-2.5">
          {data.sales.map((s, i) => (
            <motion.div key={s.id} variants={rise} initial="hidden" animate="show" custom={i + 3}>
              <Link
                to={`/bills/${s.id}`}
                state={fromHere}
                className="block overflow-hidden rounded-[20px] border border-ink-100 bg-white shadow-soft transition active:scale-[0.99] dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated"
              >
                <div className="flex items-start gap-3 px-3.5 pb-2.5 pt-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#1E293B] to-[#0F172A] text-white">
                    {s.withGst ? <FileText className="h-[18px] w-[18px]" /> : <Smartphone className="h-[18px] w-[18px]" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    {s.items.map((item, k) => (
                      <p key={k} className="truncate text-[14px] font-bold leading-snug text-ink-900">
                        {item.label}
                        {item.id ? <span className="ml-1.5 font-mono text-[11px] font-medium text-ink-400">{item.id}</span> : null}
                      </p>
                    ))}
                    <p className="mt-0.5 truncate text-[12px] text-ink-500">
                      {s.customerName} · <span className="font-mono text-tide-600">{s.invoiceNumber}</span>
                    </p>
                  </div>
                  <span className="shrink-0 text-right">
                    <span className="block text-[15px] font-bold tabular-nums text-ink-900">{formatRupees(s.total)}</span>
                    <span className="block text-[11px] font-semibold text-ink-400">{time(s.at)}</span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 border-t border-[#EEF1F5] bg-ink-900/[0.015] px-3.5 py-2 dark:border-[rgb(var(--color-line))]">
                  {s.withGst ? <Chip tone="slate">GST invoice</Chip> : null}
                  {s.cash > 0 ? (
                    <span className="inline-flex items-center overflow-hidden rounded-full text-[11.5px] font-bold">
                      <span className="bg-emerald-600 px-2 py-0.5 text-white">Cash {formatRupees(s.cash)}</span>
                      <span
                        className={clsx(
                          "px-2 py-0.5",
                          s.cashHolder === "Not written"
                            ? "bg-amber-400/25 text-amber-800 dark:text-amber-300"
                            : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
                        )}
                      >
                        with {s.cashHolder}
                      </span>
                    </span>
                  ) : null}
                  {s.online > 0 ? <Chip tone="blue">Online {formatRupees(s.online)}</Chip> : null}
                  {s.card > 0 ? <Chip tone="violet">Card {formatRupees(s.card)}</Chip> : null}
                  {s.finance > 0 ? (
                    <Chip tone="violet">
                      Finance {formatRupees(s.finance)}
                      {s.financeCompany ? ` · ${s.financeCompany}` : ""}
                    </Chip>
                  ) : null}
                  {s.due > 0 ? <Chip tone="rose">Due {formatRupees(s.due)}</Chip> : null}
                  {s.exchange ? <Chip tone="amber">Exchange · {s.exchange}</Chip> : null}
                  {s.exchangeCash > 0 ? <Chip tone="rose">Cash paid {formatRupees(s.exchangeCash)}</Chip> : null}
                  <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-ink-400">
                    <UserRound className="h-3 w-3" />
                    {s.createdByName || "—"}
                  </span>
                </div>
              </Link>
            </motion.div>
          ))}
        </div>
      )}
    </>
  );
}

function Chip({ tone, children }: { tone: "blue" | "violet" | "rose" | "amber" | "slate"; children: React.ReactNode }) {
  return (
    <span
      className={clsx(
        "rounded-full px-2 py-0.5 text-[11.5px] font-bold",
        tone === "blue" && "bg-blue-500/10 text-blue-700 dark:text-blue-300",
        tone === "violet" && "bg-violet-500/10 text-violet-700 dark:text-violet-300",
        tone === "rose" && "bg-rose-500/10 text-rose-700 dark:text-rose-300",
        tone === "amber" && "bg-amber-400/20 text-amber-800 dark:text-amber-300",
        tone === "slate" && "bg-slate-500/10 text-slate-700 dark:text-slate-300",
      )}
    >
      {children}
    </span>
  );
}

/* ---------- Each person's day ---------- */
function People({ data }: { data: DayBook }) {
  if (!data.people.length) return null;
  return (
    <>
      <SectionTitle title="Staff today" />
      <div className="-mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {data.people.map((p, i) => (
          <motion.div
            key={p.name}
            variants={rise}
            initial="hidden"
            animate="show"
            custom={i + 2}
            className="w-[168px] shrink-0 snap-start rounded-[20px] border border-ink-100 bg-white p-3.5 shadow-soft dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated"
          >
            <div className="flex items-center gap-2">
              <span className={clsx("grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br text-[12px] font-bold text-white", gradientFor(p.name))}>
                {initials(p.name)}
              </span>
              <span className="truncate text-[13.5px] font-bold text-ink-900">{p.name}</span>
            </div>
            <p className="mt-2 font-display text-[18px] font-bold tabular-nums text-ink-900">{formatRupees(p.sold)}</p>
            <p className="text-[11px] text-ink-500">sold · {formatRupees(p.cash)} cash</p>
            <div className="mt-2 flex flex-wrap gap-1 text-[10.5px] font-bold">
              <span className="rounded-full bg-ink-900/[0.05] px-1.5 py-0.5 text-ink-600 dark:bg-white/10">{p.bills} bills</span>
              {p.stock ? <span className="rounded-full bg-sky-500/10 px-1.5 py-0.5 text-sky-700">{p.stock} stock</span> : null}
              {p.leases ? <span className="rounded-full bg-orange-500/10 px-1.5 py-0.5 text-orange-700">{p.leases} lease</span> : null}
            </div>
          </motion.div>
        ))}
      </div>
    </>
  );
}

/* ---------- Minute-by-minute ---------- */
const EVENT_STYLE: Record<string, { icon: typeof Receipt; dot: string }> = {
  bill: { icon: Receipt, dot: "from-emerald-400 to-emerald-600" },
  gst: { icon: FileText, dot: "from-slate-400 to-slate-600" },
  due: { icon: HandCoins, dot: "from-teal-400 to-teal-600" },
  stock: { icon: PackagePlus, dot: "from-sky-400 to-sky-600" },
  lease: { icon: KeyRound, dot: "from-orange-400 to-orange-600" },
  expense: { icon: Landmark, dot: "from-rose-400 to-rose-600" },
  "cash-out": { icon: ArrowUpRight, dot: "from-rose-400 to-rose-600" },
  "cash-in": { icon: ArrowDownLeft, dot: "from-emerald-400 to-emerald-600" },
};

function Timeline({ data, fromHere }: { data: DayBook; fromHere: unknown }) {
  return (
    <>
      <SectionTitle title="Everything that happened" hint={`${data.events.length} entr${data.events.length === 1 ? "y" : "ies"}`} />
      {data.events.length === 0 ? (
        <Empty text="Nothing recorded this day." />
      ) : (
        <ol className="relative ml-[18px] border-l-2 border-dashed border-ink-200 pl-5 dark:border-white/15">
          {data.events.map((e, i) => {
            const style = EVENT_STYLE[e.type] ?? EVENT_STYLE.bill;
            const Icon = style.icon;
            const body = (
              <>
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[13px] font-bold text-ink-900">{e.title}</span>
                  {e.amount !== null ? (
                    <span className="shrink-0 text-[13px] font-bold tabular-nums text-ink-800">{formatRupees(e.amount)}</span>
                  ) : null}
                </span>
                {e.detail ? <span className="block truncate text-[12px] text-ink-500">{e.detail}</span> : null}
                <span className="mt-0.5 block text-[11px] font-semibold text-ink-400">
                  {time(e.at)}
                  {e.who ? ` · ${e.who}` : ""}
                </span>
              </>
            );
            return (
              <motion.li
                key={e.id}
                initial={{ opacity: 0, x: -10 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, amount: 0.4 }}
                transition={{ delay: Math.min(i, 6) * 0.03 }}
                className="relative pb-3 last:pb-0"
              >
                <span
                  className={clsx(
                    "absolute -left-[37px] top-1 grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br text-white shadow-md ring-4 ring-[#FBF6EA] dark:ring-surface",
                    style.dot,
                  )}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={2.4} />
                </span>
                {e.link ? (
                  <Link
                    to={e.link}
                    state={fromHere}
                    className="block rounded-2xl border border-ink-100 bg-white px-3 py-2 shadow-sm transition active:scale-[0.99] dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated"
                  >
                    {body}
                  </Link>
                ) : (
                  <div className="rounded-2xl border border-ink-100 bg-white px-3 py-2 shadow-sm dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated">
                    {body}
                  </div>
                )}
              </motion.li>
            );
          })}
        </ol>
      )}
    </>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-[20px] border border-dashed border-ink-200 bg-white/60 px-6 py-8 text-center text-sm text-ink-500 dark:border-white/15 dark:bg-surface-elevated/60">
      {text}
    </div>
  );
}
