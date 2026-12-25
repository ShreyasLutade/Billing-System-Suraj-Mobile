import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { ArrowUpRight, Camera, Check, Search } from "lucide-react";
import { ImeiScanFieldButton } from "../components/BarcodeImeiScanner";
import { PhotoPair } from "../components/PhotoPair";
import { BackButton, EmptyState, LoadingBlock, SearchClearButton } from "../components/ui";
import { LoadMoreSentinel } from "../components/LoadMoreSentinel";
import { useInfiniteReveal } from "../hooks/useInfiniteReveal";
import { useNavigate } from "react-router-dom";
import { accApi } from "../acc/accApi";
import { api, formatStockUnitId } from "../lib/api";
import { matchesElasticFields } from "../lib/elasticSearch";
import {
  listShopPhotos,
  removeShopPhoto,
  shopPhotoUrl,
  uploadShopPhoto,
  type ShopPhoto,
  type ShopPhotoKind,
  type ShopPhotoSlot,
} from "../lib/shopPhotos";

type Row = { id: string; title: string; detail: string; code: string; tag: string; fields: string[] };

async function loadRows(kind: ShopPhotoKind): Promise<Row[]> {
  if (kind === "ACC") {
    const { data } = await accApi.catalog();
    return data.products
      .filter((p) => p.active)
      .map((p) => ({
        id: p.id,
        title: p.name,
        detail: [p.type, p.brand, p.color].filter(Boolean).join(" · "),
        code: p.barcode || "",
        tag: p.categoryName,
        fields: [p.name, p.type, p.brand, p.model, p.color, p.barcode || "", p.categoryName],
      }));
  }
  const { data } = await api.listStock(undefined, undefined, "ALL");
  return data.map((s) => ({
    id: s.id,
    title: s.mobileName,
    detail: [s.color, s.storage, s.ram].filter(Boolean).join(" · "),
    code: formatStockUnitId(s),
    tag: s.kind === "ACCESSORY" ? "Accessory" : s.condition === "USED" ? "Old" : "New",
    fields: [s.mobileName, s.color, s.storage, s.ram, s.imei || "", s.serialNumber || ""],
  }));
}

/** Website photos: find an item (search or IMEI scan), then add up to two. */
export function ShopPhotosPage({ kind }: { kind: ShopPhotoKind }) {
  const navigate = useNavigate();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [photos, setPhotos] = useState<ShopPhoto[]>([]);
  const [q, setQ] = useState("");
  const [missingOnly, setMissingOnly] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState<ShopPhotoSlot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([loadRows(kind), listShopPhotos(kind)])
      .then(([nextRows, nextPhotos]) => {
        if (!live) return;
        setRows(nextRows);
        setPhotos(nextPhotos);
      })
      .catch((err) => live && setError(err instanceof Error ? err.message : "Couldn't load stock"));
    return () => {
      live = false;
    };
  }, [kind]);

  const photoOf = (refId: string, slot: number) => photos.find((p) => p.refId === refId && p.slot === slot);
  const done = useMemo(() => new Set(photos.map((p) => p.refId)), [photos]);
  const doneCount = rows?.filter((r) => done.has(r.id)).length ?? 0;
  const list = useMemo(
    () =>
      (rows ?? []).filter((r) =>
        // A search looks at everything; the open item stays put after its first photo.
        q.trim() ? matchesElasticFields(r.fields, q) : !missingOnly || !done.has(r.id) || r.id === openId,
      ),
    [rows, q, missingOnly, done, openId],
  );
  const reveal = useInfiniteReveal(list, `${kind}|${q}|${missingOnly}`);

  function onScan(imei: string) {
    setQ(imei);
    setError(null);
    const hit = rows?.find((r) => r.code === imei || r.fields.includes(imei));
    if (hit) setOpenId(hit.id);
    else setError(`IMEI ${imei} is not in stock.`);
  }

  async function change(refId: string, slot: ShopPhotoSlot, file: File | null) {
    setBusy(slot);
    setError(null);
    try {
      if (file) {
        const saved = await uploadShopPhoto(kind, refId, slot, file);
        setPhotos((cur) => [...cur.filter((p) => !(p.refId === refId && p.slot === slot)), saved]);
      } else {
        const old = photoOf(refId, slot);
        if (old) await removeShopPhoto(old.id);
        setPhotos((cur) => cur.filter((p) => p !== old));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the photo");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[720px] pb-10">
      <BackButton className="mb-3" onClick={() => navigate(kind === "ACC" ? "/acc/stock" : "/stock")}>
        Stock
      </BackButton>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-[22px] font-semibold tracking-tight text-ink-900">Website photos</h1>
          <p className="text-[13px] text-ink-500">
            {rows ? `${doneCount} of ${rows.length} have photos` : "Loading stock…"}
          </p>
        </div>
        <a
          href="/shop"
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-10 items-center gap-1 rounded-full border border-ink-100 bg-white dark:bg-surface px-3.5 text-[13px] font-semibold text-ink-700"
        >
          Open website <ArrowUpRight className="h-4 w-4" />
        </a>
      </div>

      <div className="mb-2.5 flex items-center gap-2">
        <div className="flex min-h-[48px] min-w-0 flex-1 items-center gap-2 rounded-2xl border border-ink-100 bg-white dark:bg-surface pl-3.5 pr-1.5 focus-within:border-tide-500">
          <Search className="h-[18px] w-[18px] shrink-0 text-ink-300" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={kind === "ACC" ? "Search accessory…" : "Search mobile or IMEI…"}
            aria-label="Search stock"
            className="min-w-0 flex-1 bg-transparent py-2.5 text-base text-ink-900 outline-none placeholder:text-ink-300"
          />
          <SearchClearButton visible={Boolean(q)} onClear={() => setQ("")} />
          {kind === "MOBILE" ? <ImeiScanFieldButton onScan={onScan} disabled={!rows} /> : null}
        </div>
      </div>
      <div className="mb-3 flex gap-2">
        {([true, false] as const).map((value) => (
          <button
            key={String(value)}
            type="button"
            onClick={() => setMissingOnly(value)}
            aria-pressed={missingOnly === value}
            className={clsx(
              "min-h-[40px] rounded-full border px-4 text-[13px] font-semibold",
              missingOnly === value ? "border-ink-900 bg-ink-900 text-white dark:text-ink-50" : "border-ink-100 bg-white text-ink-500",
            )}
          >
            {value ? "Needs photo" : "All stock"}
          </button>
        ))}
      </div>

      {error ? (
        <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700" role="alert">
          {error}
        </p>
      ) : null}

      {!rows ? (
        error ? null : <LoadingBlock label="Loading stock…" />
      ) : !list.length ? (
        <EmptyState
          title={q.trim() ? "Nothing matches" : "Every item has a photo"}
          description={q.trim() ? "Try another name or scan the IMEI." : "New stock without a photo will show here."}
        />
      ) : (
        <ul className="space-y-2">
          {reveal.visibleItems.map((r) => {
            const open = r.id === openId;
            const first = photoOf(r.id, 1) ?? photoOf(r.id, 2);
            return (
              <li key={r.id} className="overflow-hidden rounded-2xl border border-ink-100 bg-white dark:bg-surface">
                <button
                  type="button"
                  className="flex w-full items-center gap-3 p-2.5 text-left"
                  aria-expanded={open}
                  onClick={() => setOpenId(open ? null : r.id)}
                >
                  <span className="grid h-14 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-ink-50 text-ink-300">
                    {first ? (
                      <img src={shopPhotoUrl(first.id, "thumb")} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <Camera className="h-5 w-5" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-ink-900">{r.title}</span>
                    <span className="block truncate text-[13px] text-ink-500">{r.detail}</span>
                    {r.code ? <span className="block truncate font-mono text-[12px] text-ink-500">{r.code}</span> : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-[12px] font-semibold text-ink-500">
                    {done.has(r.id) ? <Check className="h-4 w-4 text-emerald-600" aria-label="Has photo" /> : null}
                    {r.tag}
                  </span>
                </button>
                {open ? (
                  <div className="border-t border-ink-100 p-3">
                    <PhotoPair
                      urls={[1, 2].map((slot) => {
                        const p = photoOf(r.id, slot);
                        return p ? shopPhotoUrl(p.id, "thumb") : null;
                      })}
                      busy={busy}
                      onPick={(slot, file) => void change(r.id, slot, file)}
                      onRemove={(slot) => void change(r.id, slot, null)}
                    />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <LoadMoreSentinel {...reveal} />
    </div>
  );
}
