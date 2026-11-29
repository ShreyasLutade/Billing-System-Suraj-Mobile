import clsx from "clsx";
import { format } from "date-fns";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Info } from "lucide-react";
import {
  EXCHANGE_ACCESSORIES,
  accessoryLabel,
  parseIncludedAccessories,
  serializeIncludedAccessories,
} from "../lib/exchangeAccessories";
import type { ExchangeAccessoryKey, ExchangeIntake } from "../types";

/** One line: what the shop got with this phone when it was taken on exchange. */
export function ReceivedWithPhoneNote({ intake }: { intake: ExchangeIntake }) {
  const date = new Date(intake.billDate);
  const source = [
    intake.customerName,
    intake.invoiceNumber,
    Number.isNaN(date.getTime()) ? "" : format(date, "dd MMM yyyy"),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      className="flex items-center gap-2 overflow-hidden whitespace-nowrap rounded-lg border border-sky-200 bg-sky-50/80 px-2.5 py-1.5 text-[12px] text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-100"
      title={`${intake.source === "PURCHASE" ? "From purchase" : "From exchange"}: ${source}`}
    >
      <Info className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
      <span className="shrink-0 font-semibold">
        {intake.accessories.length ? "Received:" : "Nothing received with this phone"}
      </span>
      {intake.accessories.length ? (
        <span className="min-w-0 truncate">
          {intake.accessories.map((acc, index) => (
            <span key={acc.key}>
              {index > 0 ? <span className="text-sky-400"> · </span> : null}
              <span
                className={
                  acc.status === "PENDING"
                    ? "font-medium text-amber-700 dark:text-amber-300"
                    : undefined
                }
              >
                {accessoryLabel(acc.key)}
                {acc.status === "PENDING" ? " (pending)" : ""}
              </span>
            </span>
          ))}
        </span>
      ) : null}
    </div>
  );
}

type Tone = "received" | "given";

const TONES: Record<
  Tone,
  { tile: string; iconOn: string; badge: string; ring: string }
> = {
  received: {
    tile: "border-amber-300 bg-gradient-to-b from-amber-50 to-white dark:border-amber-400/40 dark:from-amber-400/15 dark:to-transparent",
    iconOn: "bg-gradient-to-br from-[#FFD24D] to-[#F5A300] text-[#3B2600] shadow-[0_6px_14px_-6px_rgba(245,163,0,.9)]",
    badge: "bg-amber-500",
    ring: "ring-amber-400/40",
  },
  given: {
    tile: "border-emerald-300 bg-gradient-to-b from-emerald-50 to-white dark:border-emerald-400/40 dark:from-emerald-400/15 dark:to-transparent",
    iconOn: "bg-gradient-to-br from-[#34D399] to-[#059669] text-white shadow-[0_6px_14px_-6px_rgba(5,150,105,.9)]",
    badge: "bg-emerald-500",
    ring: "ring-emerald-400/40",
  },
};

/** Box / Charger / Cable / Bill as four tap tiles with a popping tick. */
function AccessoryTiles({
  selected,
  onToggle,
  tone,
  disabled,
}: {
  selected: ExchangeAccessoryKey[];
  onToggle: (key: ExchangeAccessoryKey) => void;
  tone: Tone;
  disabled?: boolean;
}) {
  const t = TONES[tone];
  return (
    <div className="grid grid-cols-4 gap-2">
      {EXCHANGE_ACCESSORIES.map(({ key, label, icon: Icon }) => {
        const on = selected.includes(key);
        return (
          <motion.button
            key={key}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            whileTap={{ scale: 0.92 }}
            onClick={() => onToggle(key)}
            className={clsx(
              "relative flex flex-col items-center gap-1.5 rounded-2xl border px-1 pb-2.5 pt-3 transition-colors focus-visible:outline-none focus-visible:ring-4 disabled:opacity-60",
              t.ring,
              on
                ? t.tile
                : "border-ink-100 bg-white hover:border-ink-200 dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated",
            )}
          >
            <span
              className={clsx(
                "grid h-10 w-10 place-items-center rounded-xl transition-all duration-200",
                on ? t.iconOn : "bg-ink-900/[0.05] text-ink-400 dark:bg-white/[0.07]",
              )}
            >
              <Icon className="h-[19px] w-[19px]" strokeWidth={2.1} />
            </span>
            <span
              className={clsx(
                "text-[12.5px] font-bold leading-none",
                on ? "text-ink-900" : "text-ink-500",
              )}
            >
              {label}
            </span>
            <AnimatePresence>
              {on ? (
                <motion.span
                  key="tick"
                  initial={{ scale: 0, rotate: -40 }}
                  animate={{ scale: 1, rotate: 0 }}
                  exit={{ scale: 0, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 520, damping: 22 }}
                  className={clsx(
                    "absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full text-white shadow-sm ring-2 ring-white dark:ring-surface-elevated",
                    t.badge,
                  )}
                >
                  <Check className="h-3 w-3" strokeWidth={3.4} />
                </motion.span>
              ) : null}
            </AnimatePresence>
          </motion.button>
        );
      })}
    </div>
  );
}

function toggleKey(selected: ExchangeAccessoryKey[], key: ExchangeAccessoryKey) {
  return serializeIncludedAccessories(
    selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key],
  );
}

const ALL_KEYS = EXCHANGE_ACCESSORIES.map((a) => a.key);

/**
 * Adding second-hand stock: what the seller handed over with the phone.
 * Shown again on New Bill when this phone is sold.
 */
export function ReceivedWithStockPicker({
  value,
  onChange,
  disabled,
}: {
  value?: string | null;
  onChange: (next: string | null) => void;
  disabled?: boolean;
}) {
  const selected = parseIncludedAccessories(value);
  const all = selected.length === ALL_KEYS.length;
  return (
    <div className="rounded-2xl border border-amber-200/70 bg-amber-50/40 p-3 dark:border-amber-400/20 dark:bg-amber-400/[0.06]">
      <div className="mb-2.5 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13.5px] font-bold text-ink-900">Came with the phone</p>
          <p className="text-[11.5px] text-ink-500">
            {selected.length
              ? `${selected.length} of 4 · shown when you sell it`
              : "Tick what the seller gave you"}
          </p>
        </div>
        <button
          type="button"
          disabled={disabled}
          className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11.5px] font-bold text-amber-700 shadow-sm ring-1 ring-amber-200 transition hover:bg-amber-50 dark:bg-surface-elevated dark:text-amber-300 dark:ring-amber-400/30"
          onClick={() => onChange(all ? null : serializeIncludedAccessories(ALL_KEYS))}
        >
          {all ? "Clear" : "All 4"}
        </button>
      </div>
      <AccessoryTiles
        selected={selected}
        tone="received"
        disabled={disabled}
        onToggle={(key) => onChange(toggleKey(selected, key))}
      />
    </div>
  );
}

type PickerProps = {
  /** "BOX,CHARGER" */
  value?: string | null;
  onChange: (next: string | null) => void;
  /** Items actually in hand (exchange or second-hand purchase) — a one-tap fill. */
  receivedKeys?: ExchangeAccessoryKey[];
};

/** Tick what goes to the buyer with this second-hand phone; printed on the bill PDF. */
export function GivenWithPhonePicker({ value, onChange, receivedKeys }: PickerProps) {
  const selected = parseIncludedAccessories(value);
  const canCopy =
    Boolean(receivedKeys?.length) &&
    serializeIncludedAccessories(receivedKeys!) !==
      serializeIncludedAccessories(selected);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="label mb-0">Given with this phone</span>
          <p className="text-[11.5px] text-ink-400">Printed on the bill</p>
        </div>
        {canCopy ? (
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            className="shrink-0 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11.5px] font-bold text-emerald-700 ring-1 ring-emerald-500/25 transition hover:bg-emerald-500/15 dark:text-emerald-300"
            onClick={() => onChange(serializeIncludedAccessories(receivedKeys!))}
          >
            Same as received
          </motion.button>
        ) : null}
      </div>
      <AccessoryTiles
        selected={selected}
        tone="given"
        onToggle={(key) => onChange(toggleKey(selected, key))}
      />
    </div>
  );
}
