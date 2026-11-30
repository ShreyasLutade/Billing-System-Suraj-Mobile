import { previousInShop } from "../lib/navHistory";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import clsx from "clsx";
import { ArrowLeft, X } from "lucide-react";
import type { ReactNode } from "react";

export function BackLink({
  to,
  state,
  children,
  className,
  historyBack = false,
}: {
  to: string;
  state?: unknown;
  children: ReactNode;
  className?: string;
  historyBack?: boolean;
}) {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <Link
      to={to}
      state={state}
      className={clsx("back-pill", className)}
      onClick={(event) => {
        if (!historyBack || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const historyIndex = Number(window.history.state?.idx);
        if (location.key === "default" || !Number.isFinite(historyIndex) || historyIndex <= 0) return;
        // Only step back when the last page is in this same shop; otherwise use the link.
        if (!previousInShop(location.pathname)) return;
        event.preventDefault();
        navigate(-1);
      }}
    >
      <ArrowLeft strokeWidth={2} />
      {children}
    </Link>
  );
}

/** Clear (×) control for search fields — show when the query is non-empty. */
export function SearchClearButton({
  visible,
  onClear,
  className,
  label = "Clear search",
}: {
  visible: boolean;
  onClear: () => void;
  className?: string;
  label?: string;
}) {
  if (!visible) return null;
  return (
    <button
      type="button"
      className={clsx("tb-search-clear", className)}
      aria-label={label}
      onMouseDown={(event) => {
        // Keep the search input focused after clearing.
        event.preventDefault();
      }}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClear();
      }}
    >
      <X className="h-3.5 w-3.5" strokeWidth={2.5} />
    </button>
  );
}

export function BackButton({
  onClick,
  children,
  disabled,
  className,
}: {
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={clsx("back-pill", className)}
    >
      <ArrowLeft strokeWidth={2} />
      {children}
    </button>
  );
}

export function PageHeader({
  eyebrow,
  title,
  action,
  titleAction,
}: {
  eyebrow?: string;
  title: string;
  action?: ReactNode;
  /** Shown on the same line as the title (right side), on every screen size. */
  titleAction?: ReactNode;
}) {
  const heading = (
    <h1 className="babu-page-title font-display text-[22px] font-semibold leading-tight tracking-tight text-ink-900 sm:text-[26px]">
      {title}
    </h1>
  );
  return (
    <div className="babu-page-header mb-3 flex flex-col gap-2 sm:mb-4 sm:flex-row sm:items-end sm:justify-between">
      <div className={titleAction ? "w-full min-w-0 flex-1" : undefined}>
        {eyebrow ? (
          <p className="babu-eyebrow mb-1 hidden text-[11px] font-semibold sm:block uppercase tracking-[0.18em] text-tide-600">
            {eyebrow}
          </p>
        ) : null}
        {titleAction ? (
          <div className="flex items-center justify-between gap-3">
            {heading}
            {titleAction}
          </div>
        ) : (
          heading
        )}
      </div>
      {action}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = "default",
  delay = 0,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "tide" | "ember" | "ink";
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.35 }}
        className={clsx(
          "babu-stat-card glass-panel relative overflow-hidden p-5",
        tone === "tide" && "bg-gradient-to-br from-tide-100/80 to-white/80",
        tone === "ember" && "bg-gradient-to-br from-orange-50/90 to-white/80",
        tone === "ink" && "bg-gradient-to-br from-ink-900 to-ink-800 text-white",
      )}
    >
      <p
        className={clsx(
          "text-xs font-semibold uppercase tracking-[0.16em]",
          tone === "ink" ? "text-tide-400" : "text-ink-500",
        )}
      >
        {label}
      </p>
      <p
        className={clsx(
          "mt-3 font-display text-2xl font-semibold tracking-tight sm:text-3xl",
          tone === "ink" ? "text-white" : "text-ink-900",
        )}
      >
        {value}
      </p>
      {hint ? (
        <p
          className={clsx(
            "mt-2 text-xs",
            tone === "ink" ? "text-ink-100/80" : "text-ink-500",
          )}
        >
          {hint}
        </p>
      ) : null}
    </motion.div>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="babu-empty-state glass-panel px-6 py-16 text-center">
      <p className="font-display text-xl font-semibold text-ink-900">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-sm text-ink-500">{description}</p>
    </div>
  );
}

export function LoadingBlock({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="babu-loading-block glass-panel flex items-center justify-center gap-3 px-6 py-16 text-sm text-ink-500">
      <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-tide-500" />
      {label}
    </div>
  );
}
