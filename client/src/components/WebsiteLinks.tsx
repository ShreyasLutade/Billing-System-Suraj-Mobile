import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Copy, Share2 } from "lucide-react";
import { getWholesaleLink, resetWholesaleLink, type WholesaleLink } from "../lib/shopPhotos";

/** The two website links staff send: retail prices, and wholesale prices behind a secret code. */
export function WebsiteLinks() {
  const [wholesale, setWholesale] = useState<WholesaleLink | null>(null);
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    getWholesaleLink().then(setWholesale, (e: Error) => setError(e.message));
  }, []);

  async function copy(name: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(name);
      setTimeout(() => setCopied(""), 1800);
    } catch {
      window.prompt("Copy this link", url);
    }
  }
  async function reset() {
    if (!window.confirm("Make a new wholesale link? The old link will stop working for everyone who has it.")) return;
    setError("");
    try {
      setWholesale(await resetWholesaleLink());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change the link");
    }
  }

  const links = [
    { name: "Retail link", note: "For all customers. Shows retail prices.", url: `${location.origin}/shop` },
    {
      name: "Wholesale link",
      note: "Only for shopkeepers. Shows wholesale price per piece.",
      url: wholesale ? `${location.origin}/shop/w/${wholesale.code}` : "",
    },
  ];
  const button = "grid h-11 w-11 shrink-0 place-items-center rounded-full border border-ink-100 text-ink-700 disabled:opacity-40";
  return (
    <section aria-label="Website links" className="mb-3 rounded-2xl border border-ink-100 bg-white dark:bg-surface px-3.5">
      {links.map(({ name, note, url }) => (
        <div key={name} className="flex items-center gap-1.5 border-b border-ink-100 py-2.5 last:border-b-0">
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-ink-900">{name}</p>
            <p className="text-[12.5px] leading-snug text-ink-500">{note}</p>
            {name === "Wholesale link" && wholesale?.canReset ? (
              <button type="button" onClick={() => void reset()} className="py-1.5 text-[12.5px] font-semibold text-tide-700">
                Make a new link
              </button>
            ) : null}
          </div>
          <button type="button" disabled={!url} className={button} aria-label={`Copy ${name.toLowerCase()}`} onClick={() => void copy(name, url)}>
            {copied === name ? <Check className="h-4 w-4 text-tide-600" /> : <Copy className="h-4 w-4" />}
          </button>
          <a
            className={button}
            aria-label={`Send ${name.toLowerCase()} on WhatsApp`}
            href={url ? `https://wa.me/?text=${encodeURIComponent(url)}` : undefined}
            target="_blank"
            rel="noreferrer"
          >
            <Share2 className="h-4 w-4" />
          </a>
          <a className={button} aria-label={`Open ${name.toLowerCase()}`} href={url || undefined} target="_blank" rel="noreferrer">
            <ArrowUpRight className="h-4 w-4" />
          </a>
        </div>
      ))}
      {error ? <p className="pb-2.5 text-[12.5px] text-red-600">{error}</p> : null}
    </section>
  );
}
