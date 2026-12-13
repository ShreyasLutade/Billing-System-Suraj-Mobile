import { useState } from "react";
import { Wrench, X } from "lucide-react";
import { api, round2 } from "../lib/api";
import { formatRupees } from "../lib/dueStatus";
import { ErrorNote, Sheet } from "../pages/DueDetailPage";
import { CalcAmount, CalcKeypad, evalAmount } from "./CalcAmount";

export type RepairTarget = {
  stockItemId: string;
  name: string;
  purchasePrice: number;
  repairCost: number;
  repairNote?: string | null;
};

/**
 * Repairing cost of one phone (total spent on it). It is added to the
 * phone's cost, so the profit on its sale is less by this much.
 */
export function RepairCostSheet({
  target,
  onClose,
  onSaved,
}: {
  target: RepairTarget;
  onClose: () => void;
  onSaved: (saved: { repairCost: number; repairNote: string | null }) => void;
}) {
  const [amount, setAmount] = useState(target.repairCost > 0 ? String(target.repairCost) : "");
  const [note, setNote] = useState(target.repairNote || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = amount.trim() ? evalAmount(amount) : 0;
  const valid = value !== null && Number.isFinite(value) && value >= 0;
  const total = valid ? round2(target.purchasePrice + (value || 0)) : null;

  async function save(clear = false) {
    if (!clear && !valid) {
      setError("Enter the repairing cost");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.setRepairCost(target.stockItemId, {
        repairCost: clear ? 0 : round2(value || 0),
        repairNote: clear ? null : note.trim() || null,
      });
      onSaved({ repairCost: data.repairCost, repairNote: data.repairNote });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
      setSaving(false);
    }
  }

  return (
    <Sheet labelledBy="repair-cost-title" busy={saving} onClose={onClose} place="top">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-md">
            <Wrench className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-orange-600 dark:text-orange-400">
              Repairing cost
            </p>
            <h2 id="repair-cost-title" className="truncate font-display text-[16px] font-bold leading-tight text-ink-900">
              {target.name}
            </h2>
          </div>
        </div>
        <button
          type="button"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink-900/[0.05] text-ink-500 transition hover:bg-ink-900/10 dark:bg-white/10"
          onClick={onClose}
          disabled={saving}
          aria-label="Close"
        >
          <X className="h-[18px] w-[18px]" />
        </button>
      </div>
      <CalcAmount
        id="repair-cost-amount"
        value={amount}
        tone="gave"
        placeholder="0"
        onChange={(next) => {
          setAmount(next);
          setError(null);
        }}
      />
      <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-2xl bg-ink-900/[0.035] px-3 py-2 text-center dark:bg-white/5">
        <span>
          <span className="block text-[10px] font-bold uppercase tracking-wide text-ink-400">Bought</span>
          <span className="block text-[13px] font-bold tabular-nums text-ink-800">{formatRupees(target.purchasePrice)}</span>
        </span>
        <span>
          <span className="block text-[10px] font-bold uppercase tracking-wide text-ink-400">+ Repair</span>
          <span className="block text-[13px] font-bold tabular-nums text-orange-600 dark:text-orange-400">
            {valid ? formatRupees(value || 0) : "—"}
          </span>
        </span>
        <span>
          <span className="block text-[10px] font-bold uppercase tracking-wide text-ink-400">Total cost</span>
          <span className="block text-[13px] font-bold tabular-nums text-ink-900">{total !== null ? formatRupees(total) : "—"}</span>
        </span>
      </div>
      <CalcKeypad
        value={amount}
        tone="gave"
        onChange={(next) => {
          setAmount(next);
          setError(null);
        }}
      />
      <input
        className="field sheet-field mt-1"
        autoComplete="off"
        maxLength={200}
        placeholder="What was repaired? e.g. display, battery"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <p className="mt-1.5 text-[11.5px] text-ink-500">Profit on this phone's sale goes down by the repairing cost.</p>
      <ErrorNote error={error} />
      <div className={target.repairCost > 0 ? "mt-3 grid grid-cols-[auto_1fr] gap-2" : "mt-3"}>
        {target.repairCost > 0 ? (
          <button
            type="button"
            className="h-12 rounded-2xl border border-ink-200 px-4 text-[14px] font-bold text-ink-700 transition hover:bg-ink-900/5 disabled:opacity-60 dark:border-[rgb(var(--color-line))]"
            disabled={saving}
            onClick={() => void save(true)}
          >
            Remove
          </button>
        ) : null}
        <button
          type="button"
          className="h-12 w-full rounded-2xl bg-gradient-to-r from-amber-500 to-orange-600 text-[15px] font-bold text-white shadow-[0_10px_22px_-12px_rgba(234,88,12,0.9)] transition hover:brightness-105 disabled:opacity-60"
          disabled={saving}
          onClick={() => void save()}
        >
          {saving ? "Saving…" : valid && value ? `Save ${formatRupees(value)}` : "Save"}
        </button>
      </div>
    </Sheet>
  );
}
