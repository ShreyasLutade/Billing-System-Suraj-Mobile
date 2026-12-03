import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { format } from "date-fns";
import { CircleSlash, MessageSquareText } from "lucide-react";
import { BackButton, LoadingBlock, PageHeader } from "../components/ui";
import { api } from "../lib/api";
import { formatRupees } from "../lib/dueStatus";

type Data = Awaited<ReturnType<typeof api.naPayments>>["data"];

/** Analytics → N/A received: due money taken as N/A, with its note. */
export function NaPaymentsPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .naPayments()
      .then(({ data: next }) => setData(next))
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load"));
  }, []);

  return (
    <div className="mx-auto max-w-2xl pb-6">
      <BackButton className="mb-3" onClick={() => navigate("/analytics")}>Analytics</BackButton>
      <PageHeader icon={CircleSlash} title="N/A received" />
      {error ? <p className="text-sm text-rose-600">{error}</p> : null}
      {!data ? (
        <LoadingBlock label="Loading…" />
      ) : (
        <>
          <div className="mb-3 rounded-[20px] bg-gradient-to-br from-[#334155] to-[#0F172A] px-5 py-4 text-white shadow-lift">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/70">
              Since {format(new Date(`${data.from}T12:00:00`), "dd MMM yyyy")}
            </p>
            <p className="mt-1 font-display text-[28px] font-bold tabular-nums">{formatRupees(data.total)}</p>
            <p className="text-[12.5px] text-white/75">
              {data.payments.length} payment{data.payments.length === 1 ? "" : "s"} marked N/A (not cash or online)
            </p>
          </div>
          {data.payments.length === 0 ? (
            <div className="rounded-[20px] border border-ink-100 bg-white px-6 py-10 text-center text-sm text-ink-500 shadow-soft dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated">
              Nothing marked N/A yet.
            </div>
          ) : (
            <ul className="overflow-hidden rounded-[20px] border border-ink-100 bg-white shadow-soft dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated">
              {data.payments.map((p, index) => (
                <motion.li
                  key={p.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(index, 10) * 0.03 }}
                  className="border-b border-ink-100/70 last:border-b-0 dark:border-[rgb(var(--color-line))]"
                >
                  <Link to={`/dues/${p.dueId}`} className="flex items-start gap-3 px-4 py-3 transition hover:bg-ink-900/[0.02]">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-bold text-ink-900">{p.customerName}</span>
                      <span className="block truncate text-[11.5px] text-ink-400">
                        {format(new Date(p.date), "dd MMM yyyy, h:mm a")}
                        {p.invoiceNumber ? ` · ${p.invoiceNumber}` : " · No bill"}
                      </span>
                      {p.note ? (
                        <span className="mt-1 flex items-start gap-1 text-[12.5px] text-ink-600">
                          <MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" />
                          <span className="min-w-0">{p.note}</span>
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 font-display text-[15px] font-bold tabular-nums text-ink-900">
                      {formatRupees(p.amount)}
                    </span>
                  </Link>
                </motion.li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
