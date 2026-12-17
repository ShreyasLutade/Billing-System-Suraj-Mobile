import clsx from "clsx";
import { Pencil, Trash2 } from "lucide-react";

/** Edit / Delete for a ledger row: two small glossy round buttons, always pinned to the row's right. */
export function EntryActions({ onEdit, onDelete, className }: { onEdit?: () => void; onDelete?: () => void; className?: string }) {
  if (!onEdit && !onDelete) return null;
  return (
    <span className={clsx("relative z-[2] ml-auto inline-flex shrink-0 items-center gap-1.5", className)}>
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          aria-label="Edit entry"
          title="Edit"
          className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-b from-tide-500/15 to-tide-500/[0.05] text-tide-600 ring-1 ring-tide-500/25 transition active:scale-90 hover:from-tide-500/25 dark:text-tide-400"
        >
          <Pencil className="h-3.5 w-3.5" strokeWidth={2.5} />
        </button>
      ) : null}
      {onDelete ? (
        <button
          type="button"
          onClick={onDelete}
          aria-label="Delete entry"
          title="Delete"
          className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-b from-rose-500/15 to-rose-500/[0.05] text-rose-600 ring-1 ring-rose-500/25 transition active:scale-90 hover:from-rose-500/25 dark:text-rose-400"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={2.5} />
        </button>
      ) : null}
    </span>
  );
}
