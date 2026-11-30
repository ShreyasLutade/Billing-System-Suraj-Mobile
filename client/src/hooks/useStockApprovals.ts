import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import type { StockApprovalCount } from "../types";

/** Fired after approve / reject / add so every badge refreshes at once. */
export const APPROVALS_CHANGED = "stock-approvals-changed";

export function notifyApprovalsChanged() {
  window.dispatchEvent(new Event(APPROVALS_CHANGED));
}

/**
 * What's waiting for approval (admin: everything; staff: what they added).
 * Refreshes on open, when the app comes back to the screen, every minute
 * and right after any approve / reject.
 */
export function useStockApprovalCount(enabled = true) {
  const [count, setCount] = useState<StockApprovalCount | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    try {
      const { data } = await api.stockApprovalCount();
      setCount(data);
    } catch {
      // Offline / signed out: keep the last count.
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(() => void refresh(), 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener(APPROVALS_CHANGED, refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener(APPROVALS_CHANGED, refresh);
    };
  }, [enabled, refresh]);

  return { count, refresh };
}
