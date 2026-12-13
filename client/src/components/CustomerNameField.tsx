import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { MapPin, Phone, UserRound } from "lucide-react";
import { api } from "../lib/api";

export type CustomerMatch = {
  customerName: string;
  customerPhone: string;
  customerAddress: string | null;
};

/**
 * New Bill → Name: type a name (or part of a number) to pick an earlier
 * customer; picking fills the number and address too.
 */
export function CustomerNameField({
  value,
  onChange,
  onPick,
  currentPhone,
}: {
  value: string;
  onChange: (next: string) => void;
  onPick: (customer: CustomerMatch) => void;
  /** Number already on the bill: hides that customer from the list. */
  currentPhone: string;
}) {
  const [focused, setFocused] = useState(false);
  const [typed, setTyped] = useState(false);
  const [matches, setMatches] = useState<CustomerMatch[]>([]);
  const [active, setActive] = useState(-1);
  const blurTimer = useRef<number | undefined>(undefined);

  const query = value.trim();
  useEffect(() => {
    if (!typed || query.length < 2) {
      setMatches([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api
        .searchCustomers(query, { signal: controller.signal })
        .then(({ data }) => {
          if (!controller.signal.aborted) {
            setMatches(data);
            setActive(-1);
          }
        })
        .catch(() => undefined);
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, typed]);

  const shown = matches.filter((m) => m.customerPhone !== currentPhone);
  const open = focused && typed && query.length >= 2 && shown.length > 0;

  function pick(customer: CustomerMatch) {
    onPick(customer);
    setTyped(false);
    setMatches([]);
  }

  return (
    <div className="relative">
      <input
        id="customerName"
        className="field"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setTyped(true);
        }}
        onFocus={() => {
          window.clearTimeout(blurTimer.current);
          setFocused(true);
        }}
        onBlur={() => {
          blurTimer.current = window.setTimeout(() => setFocused(false), 150);
        }}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, shown.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(shown[active]);
          } else if (e.key === "Escape") {
            setTyped(false);
          }
        }}
        placeholder="Customer full name"
        required
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls="customer-name-matches"
        aria-autocomplete="list"
      />
      <AnimatePresence>
        {open ? (
          <motion.ul
            id="customer-name-matches"
            role="listbox"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-72 overflow-y-auto overscroll-contain rounded-2xl border border-ink-100 bg-white p-1.5 shadow-[0_18px_40px_-16px_rgba(15,23,42,0.35)] dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated"
          >
            <li className="px-2.5 pb-1 pt-0.5 text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-400">
              Earlier customers
            </li>
            {shown.map((m, i) => (
              <li key={m.customerPhone} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(m)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                    i === active ? "bg-tide-500/10" : "hover:bg-ink-900/[0.04] dark:hover:bg-white/5"
                  }`}
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-tide-500/12 text-tide-600 dark:text-tide-400">
                    <UserRound className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-semibold text-ink-900">
                      {m.customerName}
                    </span>
                    <span className="flex items-center gap-2 truncate text-[11.5px] text-ink-500">
                      <span className="inline-flex shrink-0 items-center gap-0.5 tabular-nums">
                        <Phone className="h-3 w-3" />
                        {m.customerPhone}
                      </span>
                      {m.customerAddress ? (
                        <span className="inline-flex min-w-0 items-center gap-0.5 truncate">
                          <MapPin className="h-3 w-3 shrink-0" />
                          <span className="truncate">{m.customerAddress}</span>
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </motion.ul>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
