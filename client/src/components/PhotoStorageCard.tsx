import { useEffect, useState } from "react";
import { Download, Images } from "lucide-react";
import { getAuthToken } from "../lib/api";

const API_BASE = import.meta.env.VITE_API_URL || "/api";
/** Railway Hobby volume (photos share it with the database). */
const VOLUME_BYTES = 5 * 1024 ** 3;

function mb(bytes: number) {
  return bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(2)} GB`
    : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

/** Backup page: how much space photos use, and a zip of all of them. */
export function PhotoStorageCard() {
  const [usage, setUsage] = useState<{ count: number; bytes: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = getAuthToken();

  useEffect(() => {
    fetch(`${API_BASE}/photos/usage`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((body) => setUsage(body.data))
      .catch(() => setUsage({ count: 0, bytes: 0 }));
  }, [token]);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`${API_BASE}/photos/backup`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!response.ok) throw new Error("Could not prepare the photos zip");
      const blob = await response.blob();
      const name =
        /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") || "")?.[1] ||
        "Photos.zip";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed");
    } finally {
      setBusy(false);
    }
  }

  const used = usage?.bytes ?? 0;
  const percent = Math.min(100, (used / VOLUME_BYTES) * 100);
  const avg = usage?.count ? used / usage.count : 170 * 1024;
  const roomFor = Math.max(0, Math.floor((VOLUME_BYTES * 0.9 - used) / avg));

  return (
    <section className="glass-panel p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="rounded-2xl bg-tide-100 p-2.5 text-tide-700 dark:bg-tide-400/15 dark:text-tide-300">
          <Images className="h-5 w-5" />
        </span>
        <div>
          <h2 className="font-display text-xl font-semibold text-ink-900">Photos</h2>
          <p className="mt-1 text-sm text-ink-500">
            Exchange phone and khata photos, compressed and kept on the server next to the database.
          </p>
        </div>
      </div>
      <div className="mt-5 rounded-2xl border border-ink-100 bg-white/60 px-4 py-3 dark:border-white/10 dark:bg-surface-muted/50">
        <div className="flex items-baseline justify-between gap-2 text-sm">
          <span className="font-semibold text-ink-900">
            {usage ? `${usage.count.toLocaleString("en-IN")} photos · ${mb(used)}` : "Loading…"}
          </span>
          <span className="text-xs text-ink-500">of 5 GB</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink-900/[0.06] dark:bg-white/10">
          <div className="h-full rounded-full bg-tide-500" style={{ width: `${Math.max(percent, 0.5)}%` }} />
        </div>
        <p className="mt-2 text-xs text-ink-500">
          Room for about {roomFor.toLocaleString("en-IN")} more photos.
        </p>
      </div>
      <div className="mt-5">
        <button type="button" className="btn-secondary" disabled={busy || !usage?.count} onClick={() => void download()}>
          <Download className="h-4 w-4" />
          {busy ? "Preparing zip…" : "Download all photos (.zip)"}
        </button>
        {error ? <p className="mt-2 text-xs text-rose-600">{error}</p> : null}
      </div>
    </section>
  );
}
