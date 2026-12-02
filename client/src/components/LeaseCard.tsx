import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ChevronRight, KeyRound } from "lucide-react";
import { api } from "../lib/api";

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
