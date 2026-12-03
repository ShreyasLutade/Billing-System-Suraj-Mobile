import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import clsx from "clsx";
import { format } from "date-fns";
import { ChevronRight, Lock, Phone } from "lucide-react";
import { BackButton, LoadingBlock } from "../components/ui";
import { WhatsAppIcon } from "../components/WhatsAppIcon";
import { useAuth } from "../auth/AuthContext";
import { api, round2 } from "../lib/api";
import { dueStatus, formatRupees, initials, URGENCY_TONE } from "../lib/dueStatus";
import { dueReminderLink } from "../lib/dueReminder";
import { phoneKey } from "../lib/duePerson";
import { fromState } from "../lib/navMemory";
import type { DueItem } from "../types";

const URGENCY_RANK = { overdue: 0, today: 1, upcoming: 2, none: 3 } as const;

/** Dues → one person (same mobile number): every bill they still owe on. */
export function DuePersonPage() {
  const { phone = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { isAdmin } = useAuth();
  const [dues, setDues] = useState<DueItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listDues("all")
      .then(({ data }) =>
        setDues(
          data.dues
            .filter((due) => phoneKey(due.customerPhone) === phone)
            .sort(
              (a, b) =>
                URGENCY_RANK[dueStatus(a.dueDate).urgency] -
                  URGENCY_RANK[dueStatus(b.dueDate).urgency] ||
                (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9"),
            ),
        ),
      )
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load dues"));
  }, [phone]);

  if (error) return <p className="text-sm text-rose-600">{error}</p>;
  if (!dues) return <LoadingBlock label="Loading dues…" />;

  const owed = dues.filter((d) => d.dueAmount > 0);
  const total = round2(owed.reduce((sum, d) => sum + d.dueAmount, 0));
  const paid = round2(owed.reduce((sum, d) => sum + (d.paidTotal ?? 0), 0));
  const first = dues[0];
  const reminder =
    first && total > 0
      ? dueReminderLink({
          customerName: first.customerName,
          customerPhone: first.customerPhone,
          dueAmount: total,
          productLabels: owed.flatMap((d) => d.productLabels ?? []),
        })
      : null;

  return (
    <div className="mx-auto max-w-2xl pb-6">
      <BackButton className="mb-3" onClick={() => navigate("/dues")}>Dues</BackButton>
      {!first ? (
        <div className="rounded-[22px] border border-ink-100 bg-white px-6 py-12 text-center text-sm text-ink-500 shadow-soft dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated">
          No pending dues for this number.
        </div>
      ) : (
        <>
          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-3 rounded-[22px] bg-gradient-to-br from-[#1E293B] to-[#0F172A] px-5 py-4 text-white shadow-lift"
          >
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/10 text-[15px] font-bold">
                {initials(first.customerName)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-[18px] font-bold">{first.customerName}</p>
                <a
                  href={`tel:${first.customerPhone}`}
                  className="flex items-center gap-1 text-[12.5px] text-white/70"
                >
                  <Phone className="h-3 w-3" />
                  {first.customerPhone}
                </a>
              </div>
              {reminder ? (
                <a
                  href={reminder}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#25D366] text-white"
                  aria-label="Send WhatsApp reminder for the total"
                >
                  <WhatsAppIcon className="h-5 w-5" />
                </a>
              ) : null}
            </div>
            <div className="mt-4 flex items-end justify-between gap-3">
              <div>
                <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-white/55">
                  Total due · {owed.length} bill{owed.length === 1 ? "" : "s"}
                </p>
                <p className="font-display text-[28px] font-bold leading-tight tabular-nums">
                  {formatRupees(total)}
                </p>
              </div>
              {paid > 0 ? (
                <p className="pb-1 text-[12.5px] font-semibold text-emerald-300 tabular-nums">
                  {formatRupees(paid)} paid
                </p>
              ) : null}
            </div>
          </motion.section>

          <p className="mb-1.5 px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-ink-400">
            Tap a bill to collect or see its history
          </p>
          <ul className="space-y-1.5">
            {dues.map((due, index) => {
              const advance = due.dueAmount < 0;
              const status = dueStatus(due.dueDate);
              const tone = URGENCY_TONE[advance ? "upcoming" : status.urgency];
              const to = `/dues/${due.id}`;
              return (
                <motion.li
                  key={due.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(index, 8) * 0.03 }}
                >
                  <button
                    type="button"
                    onClick={() => navigate(to, { state: fromState(location) })}
                    className="due-card due-card-stripe interactive-card flex w-full items-center gap-2.5 px-3 py-2.5 text-left"
                    style={{ "--due-accent": tone.accent } as React.CSSProperties}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate text-[13.5px] font-bold text-ink-900">
                        {due.noPurchase ? (
                          <span className="text-indigo-600 dark:text-indigo-300">No bill</span>
                        ) : (
                          <span className="font-mono text-tide-600">{due.invoiceNumber}</span>
                        )}
                        {isAdmin && due.duePrivate ? (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-ink-400" strokeWidth={2.4} />
                        ) : null}
                      </p>
                      {due.productLabels?.length ? (
                        <p className="truncate text-xs text-ink-500">{due.productLabels.join(", ")}</p>
                      ) : null}
                      <p className="truncate text-[11px] text-ink-400">
                        Bill {format(new Date(due.billDate), "dd MMM yyyy")}
                        {due.dueDate ? ` · promised ${format(new Date(due.dueDate), "dd MMM")}` : ""}
                        {(due.paidTotal ?? 0) > 0 && !advance
                          ? ` · ${formatRupees(due.paidTotal ?? 0)} paid`
                          : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p
                        className={clsx(
                          "text-[15px] font-bold tabular-nums",
                          advance ? "text-emerald-600 dark:text-emerald-400" : "text-ink-900",
                        )}
                      >
                        {formatRupees(Math.abs(due.dueAmount))}
                      </p>
                      <p
                        className={clsx(
                          "text-[10.5px] font-bold",
                          advance
                            ? "text-emerald-600"
                            : status.urgency === "overdue"
                              ? "text-rose-600"
                              : "text-ink-400",
                        )}
                      >
                        {advance ? "You'll give" : status.label}
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-ink-300" />
                  </button>
                </motion.li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
