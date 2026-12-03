import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ChevronRight, CircleSlash, KeyRound } from "lucide-react";
import { api } from "../lib/api";

/** Analytics: due money taken as N/A (count + total); opens the list. */
export function NaCard() {
  const [info, setInfo] = useState<{ count: number; total: number } | null>(null);
  useEffect(() => {
    api
      .naPayments()
      .then(({ data }) => setInfo({ count: data.payments.length, total: data.total }))
      .catch(() => setInfo({ count: 0, total: 0 }));
  }, []);
  return (
    <motion.div whileTap={{ scale: 0.98 }} className="mb-4">
      <Link
        to="/analytics/na-payments"
        className="flex items-center gap-3 rounded-[20px] bg-gradient-to-br from-[#334155] to-[#0F172A] px-4 py-3.5 text-white shadow-lift"
      >
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/15">
          <CircleSlash className="h-5 w-5" strokeWidth={2.3} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[16px] font-bold">N/A received</span>
          <span className="block text-[12.5px] text-white/75">
            {info === null
              ? "Loading…"
              : info.count
                ? `${info.count} payment${info.count === 1 ? "" : "s"} · ₹${info.total.toLocaleString("en-IN")}`
                : "Due money marked N/A shows here"}
          </span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-white/80" />
      </Link>
    </motion.div>
  );
}

/** Analytics: how many mobiles are out on lease; opens the list. */
export function LeaseCard() {
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    api
      .listLeases("ACTIVE")
      .then(({ data }) => setActive(data.active))
      .catch(() => setActive(0));
  }, []);
  return (
    <motion.div whileTap={{ scale: 0.98 }} className="mb-4">
      <Link
        to="/analytics/leases"
        className="lease-banner flex items-center gap-3 rounded-[20px] px-4 py-3.5 text-white"
      >
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/20">
          <KeyRound className="h-5 w-5" strokeWidth={2.3} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[16px] font-bold">Leased mobiles</span>
          <span className="block text-[12.5px] text-white/85">
            {active === null ? "Loading…" : active ? `${active} on lease right now` : "None on lease right now"}
          </span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-white/90" />
      </Link>
    </motion.div>
  );
}
