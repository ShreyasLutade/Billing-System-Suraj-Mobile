import clsx from "clsx";
import { Headphones } from "lucide-react";

/** Beside the Lease switch on New bill: turns the page into the accessory sale form. */
export function AccessoryToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label="Sell accessories"
      onClick={() => onChange(!on)}
      className={clsx(
        "flex h-10 items-center gap-1.5 rounded-full px-3 text-[13.5px] font-bold transition-[background-color,color,box-shadow] duration-300",
        on
          ? "text-[#2A1A00] shadow-[0_10px_22px_-10px_rgba(255,176,32,0.95)]"
          : "border border-ink-100 bg-white/90 text-ink-700 shadow-soft dark:border-[rgb(var(--color-line))] dark:bg-surface-elevated dark:text-ink-900",
      )}
      style={on ? { background: "linear-gradient(135deg,#FFE27A 0%,#FFB020 55%,#E8870C 100%)" } : undefined}
    >
      <Headphones className="h-4 w-4" strokeWidth={2.4} />
      Accessories
    </button>
  );
}
