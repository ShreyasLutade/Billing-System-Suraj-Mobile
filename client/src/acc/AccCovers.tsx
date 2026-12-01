import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import clsx from "clsx";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useAuth } from "../auth/AuthContext";
import { Boxes, Check, FileDown, Grid3x3, Loader2, Minus, PackageOpen, PencilLine, Plus, Search, Share2, Smartphone, SquarePlus, Trash2, X } from "lucide-react";
import { BackLink } from "../components/ui";
import { previousInShop } from "../lib/navHistory";
import { accApi, type AccBox, type AccProduct } from "./accApi";
import { COMMON_PHONE_BRANDS, Sheet, errorText, patchCatalogProduct, plural, toast, useAccCatalog } from "./shared";

/*
 * Covers: segregate a cover product by phone model (stored as the
 * product's model split), keep track of which box each cover sits in, and
 * find covers for a phone at the counter.
 */

/** Categories split by phone model and kept in boxes: covers and glass. */
export const MODEL_SPLIT = /cover|glass/i;
export const isCover = (p: Pick<AccProduct, "categoryName">) => MODEL_SPLIT.test(p.categoryName);
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/* ---------------- shared data: boxes + phone names ---------------- */

let boxCache: AccBox[] | null = null;
let boxLoading: Promise<void> | null = null;
const boxListeners = new Set<() => void>();
/** Run a PDF download/share and show a toast if it fails. */
async function pdfRun(job: () => Promise<void>) {
  try {
    await job();
  } catch (err) {
    toast(errorText(err), { tone: "error" });
  }
}

function setBoxes(next: AccBox[]) {
  boxCache = next;
  boxListeners.forEach((l) => l());
}
export function refreshBoxes() {
  boxLoading = accApi
    .boxes()
    .then(({ data }) => setBoxes(data))
    .catch(() => undefined)
    .finally(() => {
      boxLoading = null;
    });
  return boxLoading;
}
export function useBoxes() {
  const boxes = useSyncExternalStore(
    (l) => {
      boxListeners.add(l);
      return () => boxListeners.delete(l);
    },
    () => boxCache,
  );
  useEffect(() => {
    if (!boxCache && !boxLoading) void refreshBoxes();
  }, []);
  return boxes;
}

let phoneNames: string[] | null = null;
function usePhoneNames() {
  const [names, setNames] = useState<string[]>(phoneNames ?? []);
  useEffect(() => {
    if (phoneNames) return;
    accApi
      .phoneNames()
      .then(({ data }) => {
        phoneNames = [...new Set(data.map((d) => d.name.trim()).filter(Boolean))];
        setNames(phoneNames);
      })
      .catch(() => undefined);
  }, []);
  return names;
}

/** Where each cover (product + model) sits: "productId|model" → box codes. */
function locationMap(boxes: AccBox[] | null) {
  const map = new Map<string, string[]>();
  for (const b of boxes ?? []) for (const i of b.items) {
    const key = `${i.productId}|${i.model}|${i.lot ?? 0}`;
    map.set(key, [...(map.get(key) ?? []), b.code]);
  }
  return map;
}

/** Cover stock as piles: one per segregated model, plus the not-segregated rest. */
/** One pile = one lot of a model (the same model entered twice = two piles). */
type Pile = { key: string; product: AccProduct; model: string; lot: number; qty: number };
function coverPiles(products: AccProduct[]): Pile[] {
  const piles: Pile[] = [];
  for (const p of products) {
    if (!isCover(p)) continue;
    let sorted = 0;
    const seen = new Map<string, number>();
    for (const m of p.modelLots ?? p.models) {
      sorted += m.qty;
      const lot = seen.get(m.model) ?? 0;
      seen.set(m.model, lot + 1);
      piles.push({ key: `${p.id}|${m.model}|${lot}`, product: p, model: m.model, lot, qty: m.qty });
    }
    const rest = Math.max(p.stockQty, 0) - sorted;
    if (rest > 0 || !p.models.length) piles.push({ key: `${p.id}||0`, product: p, model: "", lot: 0, qty: Math.max(rest, 0) });
  }
  return piles;
}

/* ---------------- Segregate one cover product ---------------- */

/** One lot on the split page; `orig` = its saved name (for renames); `box` = box chosen here (applied on Save; "" = no box). */
type Row = { id: string; orig?: string; model: string; qty: number; box?: string };

export function AccSegregatePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { catalog } = useAccCatalog();
  const product = catalog?.products.find((p) => p.id === id) ?? null;
  const names = usePhoneNames();
  const [rows, setRows] = useState<Row[] | null>(null);
  const boxes = useBoxes();
  const where = useMemo(() => locationMap(boxes), [boxes]);
  /** Row whose box is being picked. */
  const [boxFor, setBoxFor] = useState<Row | null>(null);
  const [draft, setDraft] = useState("");
  const [draftQty, setDraftQty] = useState(1);
  /** Model suggestion list: a tap only puts the cursor in the box (keyboard opens);
   *  the list shows once typing starts. ↑ ↓ pick, Enter adds. */
  const [focus, setFocus] = useState(false);
  const modelInputRef = useRef<HTMLInputElement | null>(null);
  const [hi, setHi] = useState(-1);
  const addBoxRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!focus) return;
    // Close when tapping anywhere outside the input + list (not on blur:
    // phones blur at odd moments and the list used to vanish or not reopen).
    const away = (e: PointerEvent) => {
      if (!addBoxRef.current?.contains(e.target as Node)) setFocus(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [focus]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (product && !rows) setRows((product.modelLots ?? product.models).map((m, i) => ({ id: `${m.model}#${i}`, orig: m.model, model: m.model, qty: m.qty })));
  }, [product, rows]);

  const total = Math.max(product?.stockQty ?? 0, 0);
  const sorted = (rows ?? []).reduce((a, r) => a + r.qty, 0);
  const left = total - sorted;

  const suggestions = useMemo(() => {
    const fromShop = new Set<string>();
    for (const p of catalog?.products ?? []) for (const m of p.models) fromShop.add(m.model);
    const all = [...fromShop, ...names, ...COMMON_PHONE_BRANDS].filter((n, i, a) => a.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i);
    // Models already in the list stay pickable: adding one again makes a separate lot.
    const free = all;
    const q = draft.trim().toLowerCase();
    // A model already picked: show it first, then the rest, so it's easy to switch.
    const exact = free.find((n) => n.toLowerCase() === q);
    if (exact) return [exact, ...free.filter((n) => n !== exact)].slice(0, 8);
    return free.filter((n) => !q || n.toLowerCase().includes(q)).slice(0, 8);
  }, [catalog, names, rows, draft]);

  function add(name = draft) {
    const model = name.trim().replace(/\s+/g, " ");
    if (!model || !rows) return;
    const qty = Math.min(Math.max(draftQty, 1), Math.max(left, 0));
    if (qty < 1) return void toast("All pieces are split", { tone: "error" });
    // Same model again = a separate lot with the same name (e.g. kept in another box).
    const again = rows.some((r) => r.model.toLowerCase() === model.toLowerCase());
    setRows([{ id: `${model}-${Date.now()}`, model, qty }, ...rows]);
    if (again) toast(`${model} added again as a separate lot`);
    setDraft("");
    setDraftQty(1);
  }

  /** Phone bottom-bar height: the Save bar docks right on top of it. */
  const navH = useBottomNavHeight();

  /** A model chosen from the list: fill it in and close the list so the quantity can be set. */
  function pickModel(name: string) {
    setDraft(name);
    setFocus(false);
    setHi(-1);
    const el = document.activeElement as HTMLElement | null;
    if (el && el.tagName === "INPUT") el.blur();
  }

  /** Row being renamed and the name being typed. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState("");

  // Big covers: show 150 rows, then more as the list is scrolled (no button).
  const [shown, setShown] = useState(150);
  const moreRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    const el = moreRef.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && setShown((n) => n + 300), { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [shown, rows?.length]);

  const startRename = useCallback((r: Row) => {
    setRenaming(r.id);
    setNewName(r.model);
  }, []);

  function finishRename() {
    if (!renaming || !rows) return;
    const name = newName.trim().replace(/\s+/g, " ");
    if (name) {
      setRows(rows.map((r) => (r.id === renaming ? { ...r, model: name } : r)));
    }
    setRenaming(null);
  }

  // Stable callbacks so a − / + tap re-renders one row, not thousands.
  const totalRef = useRef(0);
  totalRef.current = total;
  const setQty = useCallback((rid: string, qty: number) => {
    setRows((cur) => {
      const list = cur ?? [];
      const others = list.reduce((a, r) => (r.id === rid ? a : a + r.qty), 0);
      const room = Math.max(totalRef.current - others, 0);
      return list.map((r) => (r.id === rid ? { ...r, qty: Math.max(0, Math.min(qty, room)) } : r));
    });
  }, []);
  const removeRow = useCallback((rid: string) => setRows((cur) => (cur ?? []).filter((x) => x.id !== rid)), []);
  const openBox = useCallback((r: Row) => setBoxFor(r), []);

  /** Order the lots are saved in, and each row's lot number ("first Y30" = 0…). */
  function savedOrder(list: Row[]) {
    const order = [...list.filter((r) => r.orig), ...list.filter((r) => !r.orig)].filter((r) => r.orig || r.qty > 0);
    const seen = new Map<string, number>();
    const lotOf = new Map<string, number>();
    for (const r of order) {
      const n = seen.get(r.model) ?? 0;
      seen.set(r.model, n + 1);
      lotOf.set(r.id, n);
    }
    return { order, lotOf };
  }

  // Each row's lot number, worked out once per change (not once per row).
  const lotMap = useMemo(() => savedOrder(rows ?? []).lotOf, [rows]);
  /** Box codes a row is in now (saved lots only). */
  function boxesOf(r: Row) {
    if (!product || !r.orig || r.orig !== r.model) return [];
    return where.get(`${product.id}|${r.model}|${lotMap.get(r.id) ?? 0}`) ?? [];
  }
  /** What each row's Box button says ("A1", "Box"…). */
  const boxLabels = useMemo(() => {
    const out = new Map<string, string>();
    for (const r of rows ?? []) {
      const chosen = r.box !== undefined ? (r.box ? boxes?.find((b) => b.id === r.box)?.code ?? "Box" : "") : null;
      out.set(r.id, chosen ?? boxesOf(r).join(", "));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, boxes, where, lotMap, product?.id]);

  async function save() {
    if (!product || !rows || busy) return;
    if (left < 0) return void toast(`Only ${total} pieces in stock`, { tone: "error" });
    setBusy(true);
    try {
      // A rename moves its box places only when no other lot keeps the old name.
      const renames = rows
        .filter((r) => r.orig && r.orig !== r.model && !rows.some((x) => x !== r && x.model === r.orig))
        .map((r) => ({ from: r.orig!, to: r.model }));
      const { data } = await accApi.setProductModels(
        product.id,
        // Saved lots first, in their saved order, new lots after: a box keeps pointing
        // at the same lot ("first Y30", "second Y30") when another Y30 is added.
        [...rows.filter((r) => r.orig), ...rows.filter((r) => !r.orig)]
          .filter((r) => r.orig || r.qty > 0)
          .map((r) => ({ model: r.model, qty: r.qty })),
        renames,
      );
      patchCatalogProduct(data);
      // Boxes chosen on this page: the lot goes into that box (out of any other).
      const { lotOf } = savedOrder(rows);
      const moves = rows.filter((r) => r.box !== undefined && r.qty > 0);
      if (moves.length) {
        let current = boxCache ?? (await accApi.boxes()).data;
        for (const r of moves) {
          const lot = lotOf.get(r.id) ?? 0;
          for (const b of current) {
            for (const i of b.items) {
              if (i.productId === product.id && i.model === r.model && (i.lot ?? 0) === lot && b.id !== r.box) {
                current = (await accApi.removeFromBox(i.id)).data;
              }
            }
          }
          if (r.box && !current.find((b) => b.id === r.box)?.items.some((i) => i.productId === product.id && i.model === r.model && (i.lot ?? 0) === lot)) {
            current = (await accApi.placeInBox(r.box, product.id, r.model, lot)).data;
          }
        }
        setBoxes(current);
      }
      toast(`Saved · ${sorted} split, ${left} left as ${product.name}`);
      navigate(previousInShop(`/acc/stock/${product.id}/segregate`) ? -1 : (`/acc/stock/${product.id}` as never));
    } catch (err) {
      toast(errorText(err), { tone: "error" });
      setBusy(false);
    }
  }

  if (!product || !rows) {
    return (
      <div className="acc-page">
        <BackLink to="/acc/stock" historyBack>Back</BackLink>
        <div className="acc-loading">
          <Loader2 className="acc-spin" /> Loading…
        </div>
      </div>
    );
  }

  const pct = total ? Math.min(100, (sorted / total) * 100) : 0;
  return (
    <div className="acc-page acc-seg-page">
      <BackLink to={`/acc/stock/${product.id}`} historyBack>{product.name}</BackLink>

      <section className="acc-seg-hero">
        <div>
          <small>Split by model</small>
          <h1>{product.name}</h1>
        </div>
        <div className="acc-seg-stats">
          <span>
            <b>{total}</b>
            <small>Total</small>
          </span>
          <span className="is-sorted">
            <b>{sorted}</b>
            <small>Split</small>
          </span>
          <span className={clsx("is-left", left < 0 && "is-over")}>
            <b>{left}</b>
            <small>Left</small>
          </span>
        </div>
        <div className="acc-seg-bar">
          <motion.i animate={{ width: `${pct}%` }} transition={{ type: "spring", stiffness: 260, damping: 30 }} />
        </div>
      </section>

      {/* Add a phone model */}
      <section className="acc-seg-add" ref={addBoxRef}>
        <div
          className="acc-seg-input"
          // Tapping anywhere in the box (icon, padding) puts the cursor in the input.
          onClick={() => modelInputRef.current?.focus()}
        >
          <Smartphone aria-hidden />
          <input
            data-keep-case
            className="bg-transparent"
            value={draft}
            ref={modelInputRef}
            onChange={(e) => {
              setDraft(e.target.value);
              setFocus(e.target.value.trim() !== "");
              setHi(-1);
            }}
            onKeyDown={(e) => {
              const count = suggestions.length;
              if (!focus && e.key === "ArrowDown" && count) {
                // Laptop: ↓ opens the list without typing.
                e.preventDefault();
                setFocus(true);
                setHi(0);
              } else if (focus && count && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                e.preventDefault();
                setHi((cur) => (e.key === "ArrowDown" ? (cur + 1) % count : cur <= 0 ? count - 1 : cur - 1));
              } else if (e.key === "Escape" && focus) {
                e.preventDefault();
                setFocus(false);
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (focus && hi >= 0 && suggestions[hi]) pickModel(suggestions[hi]);
                else add();
              }
            }}
            placeholder="Phone model, e.g. iPhone 15 Pro"
            enterKeyHint="done"
            autoComplete="off"
            disabled={left <= 0}
            aria-expanded={focus}
            aria-autocomplete="list"
          />
          {draft ? (
            <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={(e) => { e.stopPropagation(); setDraft(""); setFocus(false); modelInputRef.current?.focus(); }} aria-label="Clear">
              <X />
            </button>
          ) : null}
        </div>
        <AnimatePresence>
          {focus && (draft.trim() || hi >= 0) && (suggestions.length || draft.trim()) ? (
            <motion.ul className="acc-seg-suggest" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
              {suggestions.map((n, i) => (
                <li key={n}>
                  <button
                    type="button"
                    tabIndex={-1}
                    className={clsx(hi === i && "is-active")}
                    // Pick on touch/press itself (before any blur or keyboard closing on phones).
                    onPointerDown={(e) => {
                      e.preventDefault();
                      pickModel(n);
                    }}
                    onClick={() => pickModel(n)}
                  >
                    {n}
                  </button>
                </li>
              ))}
              {draft.trim() && !suggestions.some((n) => n.toLowerCase() === draft.trim().toLowerCase()) ? (
                <li>
                  <button
                    type="button"
                    tabIndex={-1}
                    className="is-new"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      add();
                      setFocus(false);
                    }}
                  >
                    <Plus /> Add “{draft.trim()}” (saved for next time)
                  </button>
                </li>
              ) : null}
            </motion.ul>
          ) : null}
        </AnimatePresence>
        <div className="acc-seg-addrow">
          <Stepper value={draftQty} onChange={setDraftQty} max={Math.max(left, 1)} />
          <div className="acc-seg-quick">
            {[5, 10, 20].filter((n) => n < left).map((n) => (
              <button key={n} type="button" onClick={() => setDraftQty(n)} className={clsx(draftQty === n && "is-on", n === 20 && "is-20")}>
                {n}
              </button>
            ))}
            {left > 0 ? (
              <button type="button" onClick={() => setDraftQty(left)} className={clsx(draftQty === left && "is-on")}>
                All {left}
              </button>
            ) : null}
          </div>
          <button type="button" className="acc-btn is-primary" onClick={() => add()} disabled={!draft.trim() || left <= 0}>
            <Plus /> Add
          </button>
        </div>
      </section>

      <ul className="acc-seg-list is-compact">
        {rows.slice(0, shown).map((r) =>
          renaming === r.id ? (
            <li key={r.id}>
              <span className="acc-seg-rename">
                <input
                  data-keep-case
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      finishRename();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setRenaming(null);
                    }
                  }}
                  aria-label={`New name for ${r.model}`}
                />
                <button type="button" className="acc-seg-ok" onClick={finishRename} aria-label="Save name">
                  <Check />
                </button>
              </span>
            </li>
          ) : (
            <SegRow
              key={r.id}
              row={r}
              canAdd={left > 0}
              boxLabel={boxLabels.get(r.id) ?? ""}
              onQty={setQty}
              onBox={openBox}
              onRename={startRename}
              onRemove={removeRow}
            />
          ),
        )}
        {rows.length > shown ? (
          <li className="acc-seg-more" ref={moreRef}>
            <Loader2 className="acc-spin" /> {rows.length - shown} more models…
          </li>
        ) : null}
        {left > 0 ? (
          <li className="is-rest">
            <span className="acc-seg-model">
              <PackageOpen aria-hidden />
              <strong>Not split</strong>
              <small>stays as {product.name}</small>
            </span>
            <b>{left}</b>
          </li>
        ) : null}
      </ul>

      <Sheet
        open={Boolean(boxFor)}
        onClose={() => setBoxFor(null)}
        title={boxFor ? `Box for ${boxFor.model}` : ""}
        subtitle={boxFor ? `${boxFor.qty} pcs · tap a box, then Save` : ""}
      >
        {boxFor ? (
          <div className="acc-seg-boxpick">
            {[...new Set((boxes ?? []).map((b) => b.grid))].map((grid) => (
              <section key={grid}>
                <p className="acc-fill-label">{grid === "Single" ? "Single boxes" : grid}</p>
                <div className="acc-seg-boxgrid">
                  {(boxes ?? [])
                    .filter((b) => b.grid === grid)
                    .map((b) => {
                      const picked = boxFor.box !== undefined ? boxFor.box === b.id : boxesOf(boxFor).includes(b.code);
                      return (
                        <button
                          key={b.id}
                          type="button"
                          className={clsx(picked && "is-on", b.items.length > 0 && "is-used")}
                          onClick={() => {
                            setRows((cur) => (cur ?? []).map((x) => (x.id === boxFor.id ? { ...x, box: b.id } : x)));
                            setBoxFor(null);
                          }}
                        >
                          <b>{b.code}</b>
                          <small>{b.items.length ? `${b.items.length} in` : "Empty"}</small>
                        </button>
                      );
                    })}
                </div>
              </section>
            ))}
            {boxesOf(boxFor).length || boxFor.box ? (
              <button
                type="button"
                className="acc-btn is-block"
                onClick={() => {
                  setRows((cur) => (cur ?? []).map((x) => (x.id === boxFor.id ? { ...x, box: "" } : x)));
                  setBoxFor(null);
                }}
              >
                <X /> No box
              </button>
            ) : null}
          </div>
        ) : null}
      </Sheet>

      <div className={clsx("acc-seg-save", navH > 0 && "is-docked")} style={navH > 0 ? { bottom: navH } : undefined}>
        <button type="button" className="acc-btn is-primary is-big is-block" onClick={() => void save()} disabled={busy || left < 0}>
          {busy ? <Loader2 className="acc-spin" /> : <Check />} Save · {sorted} split{left > 0 ? `, ${left} left` : ""}
        </button>
      </div>
    </div>
  );
}

/** One lot row on the split page (memoised: only the row that changes re-renders). */
const SegRow = memo(function SegRow({
  row,
  canAdd,
  boxLabel,
  onQty,
  onBox,
  onRename,
  onRemove,
}: {
  row: Row;
  /** Pieces left to split (only flips at 0, so other rows don't re-render). */
  canAdd: boolean;
  boxLabel: string;
  onQty: (id: string, qty: number) => void;
  onBox: (row: Row) => void;
  onRename: (row: Row) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <li>
      <span className="acc-seg-model">
        <strong>{row.model}</strong>
      </span>
      {/* The page clamps to the pieces really left; here only + on/off matters. */}
      <Stepper value={row.qty} onChange={(v) => onQty(row.id, v)} max={canAdd ? row.qty + 1_000_000 : row.qty} min={0} />
      <span className="acc-seg-acts">
        <button
          type="button"
          className={clsx("acc-seg-box", boxLabel && "is-set", row.box !== undefined && "is-changed")}
          onClick={() => onBox(row)}
          aria-label={`Box for ${row.model}`}
          title="Choose the box"
        >
          <Boxes />
          <span>{boxLabel || "Box"}</span>
        </button>
        <button type="button" className="acc-seg-edit" onClick={() => onRename(row)} aria-label={`Rename ${row.model}`}>
          <PencilLine />
        </button>
        <button type="button" className="acc-seg-del" onClick={() => onRemove(row.id)} aria-label={`Remove ${row.model}`}>
          <Trash2 />
        </button>
      </span>
    </li>
  );
});

/** Height of the phone's bottom tab bar (0 when hidden, e.g. laptop or keyboard open). */
function useBottomNavHeight() {
  const [h, setH] = useState(0);
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>(".babu-mobile-nav");
    if (!nav) return;
    // (fixed elements have no offsetParent, so check the style instead)
    const read = () => setH(getComputedStyle(nav).display === "none" ? 0 : Math.round(nav.getBoundingClientRect().height));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(nav);
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("resize", read);
    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", read);
    };
  }, []);
  return h;
}

function Stepper({ value, onChange, max, min = 1 }: { value: number; onChange: (v: number) => void; max: number; min?: number }) {
  const clamp = (v: number) => Math.min(Math.max(Math.floor(v) || 0, min), max);
  return (
    <span className="acc-stepper">
      <button type="button" onClick={() => onChange(clamp(value - 1))} disabled={value <= min} aria-label="Less">
        <Minus />
      </button>
      <input
        className="bg-transparent"
        type="number"
        inputMode="numeric"
        value={value || ""}
        onChange={(e) => onChange(clamp(Number(e.target.value)))}
        onFocus={(e) => e.target.select()}
      />
      <button type="button" onClick={() => onChange(clamp(value + 1))} disabled={value >= max} aria-label="More">
        <Plus />
      </button>
    </span>
  );
}

/* ---------------- Cover boxes (seat-map style) ---------------- */

export function AccCoverBoxesPage() {
  const { catalog } = useAccCatalog();
  const boxes = useBoxes();
  const [q, setQ] = useState("");
  /** "Where is it?": find covers already in boxes. */
  const [findQ, setFindQ] = useState("");
  /** B: the cover whose box picker is open. */
  const [pickerFor, setPickerFor] = useState<Pile | null>(null);
  const [dragging, setDragging] = useState<Pile | null>(null);
  const [openBox, setOpenBox] = useState<AccBox | null>(null);
  const [adding, setAdding] = useState<"grid" | "box" | null>(null);
  const [trayOpen, setTrayOpen] = useState(true);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

  const piles = useMemo(() => coverPiles(catalog?.products ?? []), [catalog]);
  const where = useMemo(() => locationMap(boxes), [boxes]);
  const pileByKey = useMemo(() => new Map(piles.map((p) => [p.key, p])), [piles]);
  const totals = useMemo(() => {
    let all = 0;
    let seg = 0;
    let unplaced = 0;
    for (const p of piles) {
      all += p.qty;
      if (p.model) seg += p.qty;
      if (p.qty > 0 && !where.get(p.key)) unplaced += 1;
    }
    return { all, seg, rest: all - seg, unplaced };
  }, [piles, where]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    // Covers already in a box leave this list (find them with "Where is it?").
    return piles
      .filter((p) => p.qty > 0 && !where.get(p.key))
      .filter((p) => t.every((x) => `${p.model} ${p.product.name}`.toLowerCase().includes(x)))
      .sort((a, b) => collator.compare(a.model || "~", b.model || "~") || collator.compare(a.product.name, b.product.name));
  }, [piles, q, where]);

  const found = useMemo(() => {
    const t = findQ.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!t.length) return [];
    return piles
      .filter((p) => where.get(p.key) && t.every((x) => `${p.model} ${p.product.name}`.toLowerCase().includes(x)))
      .map((p) => ({ pile: p, codes: where.get(p.key)! }));
  }, [piles, findQ, where]);
  const foundBoxes = useMemo(() => new Set(found.flatMap((f) => f.codes)), [found]);

  const grids = useMemo(() => {
    const out = new Map<string, AccBox[]>();
    for (const b of boxes ?? []) out.set(b.grid, [...(out.get(b.grid) ?? []), b]);
    return [...out.entries()];
  }, [boxes]);

  async function place(box: AccBox, pile: Pile) {
    if (box.items.some((i) => i.productId === pile.product.id && i.model === pile.model && (i.lot ?? 0) === pile.lot)) {
      toast(`Already in ${box.code}`);
      return;
    }
    try {
      const { data } = await accApi.placeInBox(box.id, pile.product.id, pile.model, pile.lot);
      setBoxes(data);
      toast(`${pile.model || "Not split"} · ${pile.product.name} → ${box.code}`);
    } catch (err) {
      toast(errorText(err), { tone: "error" });
    }
  }

  function onDragStart(e: DragStartEvent) {
    setDragging(pileByKey.get(String(e.active.id)) ?? null);
  }
  function onDragEnd(e: DragEndEvent) {
    const pile = pileByKey.get(String(e.active.id));
    const box = boxes?.find((b) => b.id === e.over?.id);
    setDragging(null);
    if (pile && box) void place(box, pile);
  }

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
      <div className="acc-page acc-boxes-page">
        <div className="acc-boxes-head">
          <div>
            <h1 className="acc-h1">Cover &amp; glass boxes</h1>
            <p>
              {plural(boxes?.length ?? 0, "box", "boxes")} · {plural(totals.all, "cover")}
            </p>
          </div>
          <div className="acc-boxes-actions">
            <button type="button" onClick={() => void pdfRun(() => accApi.pdf.boxes())} title="Download PDF of all boxes">
              <FileDown /> PDF
            </button>
            <button type="button" onClick={() => setAdding("grid")}>
              <Grid3x3 /> Grid
            </button>
            <button type="button" onClick={() => setAdding("box")}>
              <SquarePlus /> Box
            </button>
          </div>
        </div>

        {/* Where is it? */}
        <div className="acc-where">
          <label className="acc-tray-search">
            <Search aria-hidden />
            <input data-keep-case className="bg-transparent" value={findQ} onChange={(e) => setFindQ(e.target.value)} placeholder="Where is it? Search phone or cover in boxes…" />
            {findQ ? (
              <button type="button" className="acc-where-clear" onClick={() => setFindQ("")} aria-label="Clear">
                <X />
              </button>
            ) : null}
          </label>
          {findQ.trim() ? (
            found.length ? (
              <ul className="acc-where-list">
                {found.map(({ pile, codes }) => (
                  <li key={pile.key}>
                    <span>
                      <strong>{pile.model || "Not split"}</strong>
                      <small>
                        {pile.product.name} · {pile.qty} pcs
                      </small>
                    </span>
                    <span className="acc-finder-boxes">
                      {codes.map((c) => (
                        <em key={c}>{c}</em>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="acc-hint">Not in any box.</p>
            )
          ) : null}
        </div>

        <div className="acc-boxes-layout">
          {/* Cover stock tray */}
          <section className={clsx("acc-tray", !trayOpen && "is-closed")}>
            <button type="button" className="acc-tray-head" onClick={() => setTrayOpen((v) => !v)} aria-expanded={trayOpen}>
              <span>
                <strong>Not in a box · {shown.length}</strong>
                <small>
                  Cover stock {totals.all} pcs · {totals.seg} split · {totals.rest} not
                </small>
              </span>
              <em>{trayOpen ? "Hide" : "Show"}</em>
            </button>
            {trayOpen ? (
              <>
                <label className="acc-tray-search">
                  <Search aria-hidden />
                  <input data-keep-case className="bg-transparent" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search phone or cover…" />
                </label>
                <p className="acc-tray-hint">Tap a cover to choose its box, or tap a box to fill it with many covers.</p>
                <ul className="acc-tray-list">
                  {shown.map((p) => (
                    <TrayPile key={p.key} pile={p} codes={where.get(p.key) ?? []} picked={pickerFor?.key === p.key} onPick={() => setPickerFor(p)} />
                  ))}
                  {!shown.length ? (
                    <li className="acc-tray-empty">{q.trim() ? "Nothing matches." : piles.length ? "Every cover is in a box 🎉" : "No cover stock yet."}</li>
                  ) : null}
                </ul>
              </>
            ) : null}
          </section>

          {/* Grids */}
          <section className="acc-grids">
            {!boxes ? (
              <div className="acc-loading">
                <Loader2 className="acc-spin" /> Loading…
              </div>
            ) : (
              grids.map(([name, list]) => {
                const cols = name === "Single" ? 4 : Math.max(...list.map((b) => b.col)) + 1;
                return (
                  <div key={name} className="acc-grid-block">
                    <h2>
                      <Boxes /> {name === "Single" ? "Single boxes" : name}
                      <small>{plural(list.length, "box", "boxes")}</small>
                    </h2>
                    <div className="acc-seatmap" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                      {list.map((b) => (
                        <BoxTile
                          key={b.id}
                          box={b}
                          pileByKey={pileByKey}
                          armed={Boolean(dragging)}
                          found={foundBoxes.has(b.code)}
                          onTap={() => setOpenBox(b)}
                        />
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </section>
        </div>

      </div>

      <DragOverlay dropAnimation={{ duration: 180 }}>
        {dragging ? (
          <div className="acc-drag-ghost">
            <strong>{dragging.model || "Not split"}</strong>
            <small>
              {dragging.product.name} · {dragging.qty}
            </small>
          </div>
        ) : null}
      </DragOverlay>

      <FillBoxSheet
        box={openBox ? boxes?.find((b) => b.id === openBox.id) ?? null : null}
        piles={piles}
        where={where}
        pileByKey={pileByKey}
        onClose={() => setOpenBox(null)}
      />
      <BoxPickerSheet pile={pickerFor} boxes={boxes ?? []} where={where} onClose={() => setPickerFor(null)} />
      <AddBoxesSheet mode={adding} onClose={() => setAdding(null)} />
    </DndContext>
  );
}

function TrayPile({ pile, codes, picked, onPick }: { pile: Pile; codes: string[]; picked: boolean; onPick: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: pile.key });
  return (
    <li>
      <button
        ref={setNodeRef}
        type="button"
        className={clsx("acc-pile", picked && "is-picked", isDragging && "is-dragging", !pile.model && "is-rest")}
        onClick={onPick}
        {...listeners}
        {...attributes}
      >
        <span className="acc-pile-text">
          <strong>{pile.model || "Not split"}</strong>
          <small>{pile.product.name}</small>
        </span>
        <span className="acc-pile-side">
          <b>{pile.qty}</b>
          {codes.length ? <em>{codes.join(" · ")}</em> : <em className="is-none">No box</em>}
        </span>
      </button>
    </li>
  );
}

function BoxTile({
  box,
  pileByKey,
  armed,
  found,
  onTap,
}: {
  box: AccBox;
  pileByKey: Map<string, Pile>;
  armed: boolean;
  found: boolean;
  onTap: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: box.id });
  const items = box.items.map((i) => ({ item: i, pile: pileByKey.get(`${i.productId}|${i.model}|${i.lot ?? 0}`) }));
  const pcs = items.reduce((a, x) => a + (x.pile?.qty ?? 0), 0);
  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onTap}
      className={clsx("acc-box", !items.length && "is-empty", armed && "is-armed", isOver && "is-over", found && "is-found")}
    >
      <span className="acc-box-code">{box.code}</span>
      {items.length ? (
        <>
          <span className="acc-box-items">
            {items.slice(0, 2).map(({ item, pile }) => (
              <i key={item.id}>
                {pile ? <b className="acc-box-qty">{pile.qty}</b> : null}
                {item.model || pile?.product.name || "Cover"}
              </i>
            ))}
            {items.length > 2 ? <i className="is-more">+{items.length - 2} more</i> : null}
          </span>
          <span className="acc-box-pcs">{pcs} pcs</span>
        </>
      ) : (
        <span className="acc-box-free">Empty</span>
      )}
    </button>
  );
}

/** A: open a box: what's in it, and tick many covers to put in at once. */
function FillBoxSheet({
  box,
  piles,
  where,
  pileByKey,
  onClose,
}: {
  box: AccBox | null;
  piles: Pile[];
  where: Map<string, string[]>;
  pileByKey: Map<string, Pile>;
  onClose: () => void;
}) {
  const { isAdmin } = useAuth();
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [ticked, setTicked] = useState<string[]>([]);
  useEffect(() => {
    setTicked([]);
    setQ("");
  }, [box?.id]);

  const inBox = new Set(box?.items.map((i) => `${i.productId}|${i.model}|${i.lot ?? 0}`) ?? []);
  const t = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const choices = piles
    .filter((p) => p.qty > 0 && !inBox.has(p.key))
    .filter((p) => t.every((x) => `${p.model} ${p.product.name}`.toLowerCase().includes(x)))
    .sort((a, b) => Number(Boolean(where.get(a.key))) - Number(Boolean(where.get(b.key))) || collator.compare(a.model || "~", b.model || "~"));

  async function run(work: () => Promise<{ data: AccBox[] }>, done?: string) {
    setBusy(true);
    try {
      const { data } = await work();
      setBoxes(data);
      if (done) toast(done);
      return true;
    } catch (err) {
      toast(errorText(err), { tone: "error" });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function fill() {
    if (!box || !ticked.length) return;
    const items = ticked.map((k) => pileByKey.get(k)).filter(Boolean).map((p) => ({ productId: p!.product.id, model: p!.model, lot: p!.lot }));
    if (await run(() => accApi.fillBox(box.id, items), `${plural(items.length, "cover")} put in ${box.code}`)) setTicked([]);
  }

  return (
    <Sheet
      open={Boolean(box)}
      onClose={onClose}
      title={box ? `Box ${box.code}` : ""}
      subtitle={box ? `${box.grid === "Single" ? "Single box" : box.grid} · ${plural(box.items.length, "cover")} inside` : ""}
      footer={
        ticked.length ? (
          <button type="button" className="acc-btn is-primary is-big is-block" disabled={busy} onClick={() => void fill()}>
            {busy ? <Loader2 className="acc-spin" /> : <Check />} Put {plural(ticked.length, "cover")} in {box?.code}
          </button>
        ) : undefined
      }
    >
      {box ? (
        <div className="acc-fill">
          {box.items.length ? (
            <>
              <div className="acc-fill-labelrow">
                <p className="acc-fill-label">In this box</p>
                <span className="acc-box-pdf">
                  <button type="button" onClick={() => void pdfRun(() => accApi.pdf.boxes(box.id))} title={`Download PDF of box ${box.code}`}>
                    <FileDown /> PDF
                  </button>
                  <button type="button" onClick={() => void pdfRun(() => accApi.sharePdf.boxes(box.id))} aria-label={`Share PDF of box ${box.code}`}>
                    <Share2 />
                  </button>
                </span>
              </div>
              <ul className="acc-fill-in">
                {box.items.map((i) => {
                  const pile = pileByKey.get(`${i.productId}|${i.model}|${i.lot ?? 0}`);
                  return (
                    <li key={i.id}>
                      <span>
                        <strong>{i.model || "Not split"}</strong>
                        <small>{pile?.product.name ?? "Removed product"}</small>
                      </span>
                      <b>{pile?.qty ?? 0}</b>
                      <button type="button" disabled={busy} onClick={() => void run(() => accApi.removeFromBox(i.id), `Taken out of ${box.code}`)} aria-label="Take out of box">
                        <X />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}

          <p className="acc-fill-label">Add covers{ticked.length ? ` · ${ticked.length} ticked` : ""}</p>
          <label className="acc-tray-search">
            <Search aria-hidden />
            <input data-keep-case className="bg-transparent" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search phone or cover…" />
          </label>
          <ul className="acc-fill-list">
            {choices.map((p) => {
              const on = ticked.includes(p.key);
              const codes = where.get(p.key) ?? [];
              return (
                <li key={p.key}>
                  <button type="button" className={clsx("acc-fill-row", on && "is-on")} onClick={() => setTicked(on ? ticked.filter((k) => k !== p.key) : [...ticked, p.key])}>
                    <i className="acc-tick">{on ? <Check /> : null}</i>
                    <span className="acc-pile-text">
                      <strong>{p.model || "Not split"}</strong>
                      <small>{p.product.name}</small>
                    </span>
                    <span className="acc-pile-side">
                      <b>{p.qty}</b>
                      {codes.length ? <em>{codes.join(" · ")}</em> : <em className="is-none">No box</em>}
                    </span>
                  </button>
                </li>
              );
            })}
            {!choices.length ? <li className="acc-tray-empty">{t.length ? "Nothing matches." : "Every cover is already here."}</li> : null}
          </ul>
          {isAdmin && !box.items.length && !ticked.length ? (
              <button type="button" className="acc-link-btn is-red" disabled={busy} onClick={() => void run(() => accApi.deleteBox(box.id), `Box ${box.code} removed`).then((ok) => ok && onClose())}>
                <Trash2 /> Remove this box
              </button>
          ) : null}
        </div>
      ) : null}
    </Sheet>
  );
}

/** B: tap a cover → small seat map; tap a box to put it in (tap again to take it out). */
function BoxPickerSheet({ pile, boxes, where, onClose }: { pile: Pile | null; boxes: AccBox[]; where: Map<string, string[]>; onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const codes = pile ? where.get(pile.key) ?? [] : [];
  const grids = useMemo(() => {
    const out = new Map<string, AccBox[]>();
    for (const b of boxes) out.set(b.grid, [...(out.get(b.grid) ?? []), b]);
    return [...out.entries()];
  }, [boxes]);

  async function toggle(b: AccBox) {
    if (!pile || busy) return;
    setBusy(b.id);
    try {
      const existing = b.items.find((i) => i.productId === pile.product.id && i.model === pile.model && (i.lot ?? 0) === pile.lot);
      const { data } = existing ? await accApi.removeFromBox(existing.id) : await accApi.placeInBox(b.id, pile.product.id, pile.model, pile.lot);
      setBoxes(data);
      toast(existing ? `Taken out of ${b.code}` : `${pile.model || "Not split"} → ${b.code}`);
    } catch (err) {
      toast(errorText(err), { tone: "error" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Sheet
      open={Boolean(pile)}
      onClose={onClose}
      title={pile ? pile.model || "Not split" : ""}
      subtitle={pile ? `${pile.product.name} · ${pile.qty} pcs · ${codes.length ? `in ${codes.join(", ")}` : "not in a box"}` : ""}
      footer={
        <button type="button" className="acc-btn is-big is-block" onClick={onClose}>
          Done
        </button>
      }
    >
      <p className="acc-tray-hint">Tap a box to put it there · tap a blue box to take it out.</p>
      {grids.map(([name, list]) => {
        const cols = name === "Single" ? 5 : Math.max(...list.map((b) => b.col)) + 1;
        return (
          <div key={name} className="acc-mini-grid-block">
            {grids.length > 1 ? <p className="acc-fill-label">{name === "Single" ? "Single boxes" : name}</p> : null}
            <div className="acc-mini-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
              {list.map((b) => {
                const here = codes.includes(b.code);
                return (
                  <button key={b.id} type="button" className={clsx("acc-mini-box", here && "is-here", b.items.length && "has-items")} onClick={() => void toggle(b)} disabled={Boolean(busy)}>
                    {busy === b.id ? <Loader2 className="acc-spin" /> : b.code}
                    {b.items.length && !here ? <i>{b.items.length}</i> : null}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </Sheet>
  );
}

function AddBoxesSheet({ mode, onClose }: { mode: "grid" | "box" | null; onClose: () => void }) {
  const [rows, setRows] = useState(7);
  const [cols, setCols] = useState(4);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const { data } = mode === "grid" ? await accApi.addBoxGrid(rows, cols) : await accApi.addSingleBox(code.trim() || undefined);
      setBoxes(data);
      toast(mode === "grid" ? `${rows * cols} boxes added` : "Box added");
      setCode("");
      onClose();
    } catch (err) {
      toast(errorText(err), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet
      open={Boolean(mode)}
      onClose={onClose}
      title={mode === "grid" ? "Add a grid" : "Add a single box"}
      subtitle={mode === "grid" ? "Rows get the next letters (H, I…), columns 1, 2, 3…" : "Leave empty for S1, S2…"}
      footer={
        <button type="button" className="acc-btn is-primary is-big is-block" disabled={busy} onClick={() => void save()}>
          {busy ? <Loader2 className="acc-spin" /> : <Plus />} {mode === "grid" ? `Add ${rows * cols} boxes` : "Add box"}
        </button>
      }
    >
      {mode === "grid" ? (
        <div className="acc-form-grid">
          <label className="acc-field">
            <span>Rows</span>
            <Stepper value={rows} onChange={setRows} max={12} />
          </label>
          <label className="acc-field">
            <span>Columns</span>
            <Stepper value={cols} onChange={setCols} max={8} />
          </label>
        </div>
      ) : (
        <label className="acc-field">
          <span>Box name (optional)</span>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. TABLE-1" maxLength={12} />
        </label>
      )}
    </Sheet>
  );
}

/* ---------------- Counter: find covers for a phone ---------------- */

export function CoverFinder({
  products,
  query,
  onQuery,
  onSell,
}: {
  products: AccProduct[];
  /** The counter's own search text (one search bar). */
  query: string;
  onQuery: (q: string) => void;
  /** model: the phone model that was searched and tapped (its count goes down on sale). */
  onSell: (p: AccProduct, model?: string) => void;
}) {
  const boxes = useBoxes();
  const q = query;
  const where = useMemo(() => locationMap(boxes), [boxes]);
  const models = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) if (isCover(p)) for (const m of p.models) if (m.qty > 0) set.add(m.model);
    return [...set].sort(collator.compare);
  }, [products]);
  const term = q.trim().toLowerCase();
  const hits = useMemo(() => {
    if (!term) return [];
    const out: Array<{ product: AccProduct; model: string; lot: number; qty: number; codes: string[] }> = [];
    for (const p of products) {
      if (!isCover(p)) continue;
      // One line per lot: "Y30 · 3 pcs → I3" and "Y30 · 32 pcs → No box", never added together.
      const seen = new Map<string, number>();
      for (const m of p.modelLots ?? p.models) {
        const lot = seen.get(m.model) ?? 0;
        seen.set(m.model, lot + 1);
        if (m.qty > 0 && m.model.toLowerCase().includes(term)) {
          out.push({ product: p, model: m.model, lot, qty: m.qty, codes: where.get(`${p.id}|${m.model}|${lot}`) ?? [] });
        }
      }
    }
    return out.sort((a, b) => collator.compare(a.model, b.model) || collator.compare(a.product.name, b.product.name));
  }, [products, term, where]);
  const quick = models.filter((m) => !term || m.toLowerCase().includes(term)).slice(0, 10);

  return (
    <section className="acc-finder">
      {!hits.length || !term ? (
        term ? null : (
          <div className="acc-finder-chips">
            {quick.map((m) => (
              <button key={m} type="button" onClick={() => onQuery(m)}>
                <Smartphone /> {m}
              </button>
            ))}
          </div>
        )
      ) : (
        <ul className="acc-finder-list">
          {hits.map((h) => (
            <li key={`${h.product.id}|${h.model}|${h.lot}`}>
              <button type="button" onClick={() => onSell(h.product, h.model)}>
                <span>
                  <strong>{h.product.name}</strong>
                  <small>
                    {h.model} · {h.qty} pcs
                  </small>
                </span>
                <span className="acc-finder-boxes">
                  {h.codes.length ? h.codes.map((c) => <em key={c}>{c}</em>) : <em className="is-none">No box</em>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "Segregate covers" link for cover products (product page, purchases). */
export function SegregateLink({ product, className }: { product: Pick<AccProduct, "id" | "categoryName">; className?: string }) {
  if (!isCover(product)) return null;
  return (
    <Link to={`/acc/stock/${product.id}/segregate`} className={clsx("acc-btn is-small", className)}>
      <Smartphone /> Split by model
    </Link>
  );
}
