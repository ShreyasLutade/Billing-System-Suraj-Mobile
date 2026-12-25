import { useEffect, useState } from "react";
import { Download, HardDrive } from "lucide-react";
import { getAuthToken } from "../lib/api";

const API_BASE = import.meta.env.VITE_API_URL || "/api";
/** Railway Hobby volume, when the server can't tell the real size. */
const VOLUME_BYTES = 5 * 1024 ** 3;
/** One new photo with its thumbnail. */
const PHOTO_BYTES = 115 * 1024;

type Usage = {
  count: number;
  bytes: number;
  databaseBytes?: number;
  disk?: { total: number; free: number } | null;
};

function mb(bytes: number) {
  return bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(2)} GB`
    : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

/** Backup page: what fills the shop's storage, and a zip of all the photos. */
export function PhotoStorageCard() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = getAuthToken();

  useEffect(() => {
    fetch(`${API_BASE}/photos/usage`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((body) => setUsage(body.data))
      .catch(() => setError("Could not load the storage"));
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

  const photos = usage?.bytes ?? 0;
  const database = usage?.databaseBytes ?? 0;
  const total = usage?.disk?.total ?? VOLUME_BYTES;
  const free = usage?.disk?.free ?? Math.max(0, total - photos - database);
  // A tenth stays free, so the database never runs out of space.
  const roomFor = Math.floor(Math.max(0, free - total * 0.1) / PHOTO_BYTES / 100) * 100;
  const rows = [
    { label: "Photos", value: usage ? `${usage.count.toLocaleString("en-IN")} · ${mb(photos)}` : "", bytes: photos, color: "bg-tide-500" },
    { label: "Shop data", value: mb(database), bytes: database, color: "bg-ink-900 dark:bg-white" },
    { label: "Free", value: `${mb(free)} of ${mb(total)}`, bytes: 0, color: "bg-ink-900/[0.12] dark:bg-white/20" },
  ];

  return (
    <section className="glass-panel p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="rounded-2xl bg-tide-100 p-2.5 text-tide-700 dark:bg-tide-400/15 dark:text-tide-300">
          <HardDrive className="h-5 w-5" />
        </span>
        <div>
          <h2 className="font-display text-xl font-semibold text-ink-900">Storage</h2>
        </div>
      </div>
      <div className="mt-5 rounded-2xl border border-ink-100 bg-white/60 px-4 py-3 dark:border-white/10 dark:bg-surface-muted/50">
        {usage ? (
          <>
            <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-ink-900/[0.06] dark:bg-white/10">
              {rows.map((row) =>
                row.bytes ? (
                  <div
                    key={row.label}
                    className={`h-full min-w-[5px] rounded-full ${row.color}`}
                    style={{ width: `${(row.bytes / total) * 100}%` }}
                  />
                ) : null,
              )}
            </div>
            <dl className="mt-3 space-y-1.5 text-sm">
              {rows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3">
                  <dt className="flex items-center gap-2 text-ink-500">
                    <span className={`h-2 w-2 rounded-full ${row.color}`} />
                    {row.label}
                  </dt>
                  <dd className="font-semibold tabular-nums text-ink-900">{row.value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 border-t border-ink-100 pt-3 text-sm font-semibold text-ink-900 dark:border-white/10">
              Room for about {roomFor.toLocaleString("en-IN")} more photos
            </p>
          </>
        ) : (
          <p className="text-sm text-ink-500">{error ? "Not available right now" : "Loading…"}</p>
        )}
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
