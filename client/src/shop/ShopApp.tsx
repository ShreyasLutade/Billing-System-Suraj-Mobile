import {
  memo, startTransition, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from "react";
import { stockPhoto } from "./stock";
import { MotionConfig } from "framer-motion";
import { ChevronDown, Phone, Search, X } from "lucide-react";
import "./shop.css";
import { Floats, KindSwitch, type Kind } from "./Controls";
import { askLink, matchesSearch, useShopfront, type ShopPhone } from "./data";
import { SavedButton } from "./Heart";
import { Hero } from "./Hero";
import { MARKS } from "./marks";
import { Mark, Wordmark } from "./parts";
import { NewestCard, PhoneCard } from "./PhoneCard";
import { PhoneDetail } from "./PhoneDetail";
import { SAVED, useOpenPhone } from "./route";
import { SavedPage } from "./SavedPage";
import { HowItWorks, Visit } from "./Visit";

/** Phones shown at first, and added by each "See more". */
const FIRST = 12;
const MORE = 24;
/** The opening has the page to itself this long, so nothing can make it stutter. */
const OPENING = 2300;

/** These marks are the brand's name already; the others get it written below. */
const WORDMARKS = new Set(["Samsung", "vivo", "OPPO", "Nokia"]);

export default function ShopApp() {
  const { data: loaded, failed, reload } = useShopfront();
  const { openId, open, close } = useOpenPhone();
  const [kind, setKind] = useState<Kind>("ALL");
  const [brand, setBrand] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(FIRST);
  /** The opening can play, and has played. */
  const [lit, setLit] = useState(openId !== null);
  const [settled, setSettled] = useState(openId !== null);
  /** The sky behind the header has turned light. */
  const [daylight, setDaylight] = useState(false);
  const [pastHero, setPastHero] = useState(false);
  const [searchAway, setSearchAway] = useState(false);
  const [atFoot, setAtFoot] = useState(false);
  /** Our shopfront is on the screen: nothing floats over it or the card below. */
  const [atShop, setAtShop] = useState(false);
  const stock = useRef<HTMLElement>(null);
  const finder = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  const data = settled ? loaded : null;
  const phones = useMemo(() => data?.phones ?? [], [data]);
  /** With no new phones listed there is nothing to switch between. */
  const usedOnly = phones.every((phone) => phone.condition === "USED");
  // The switch and the search box answer at once; the list follows.
  const listKind = useDeferredValue(kind);
  const listQuery = useDeferredValue(query).trim();
  const ofKind = useMemo(
    () => phones.filter((phone) => listKind === "ALL" || phone.condition === listKind),
    [phones, listKind],
  );
  const brands = useMemo(() => {
    const count = new Map<string, number>();
    for (const phone of ofKind) count.set(phone.brand, (count.get(phone.brand) ?? 0) + 1);
    return [...count.keys()].sort(
      (a, b) => Number(a === "Other") - Number(b === "Other") || count.get(b)! - count.get(a)!,
    );
  }, [ofKind]);
  // A brand with nothing in this tab would show an empty page.
  const activeBrand = brand && brands.includes(brand) ? brand : null;
  const browsing = listKind === "ALL" && !activeBrand && !listQuery;
  const newest = useMemo(() => (phones.length > 8 ? phones.slice(0, 7) : []), [phones]);
  const results = useMemo(() => {
    const found = ofKind.filter(
      (phone) => (!activeBrand || phone.brand === activeBrand) && (!listQuery || matchesSearch(phone, listQuery)),
    );
    // Real photos first, newest first within each.
    // The ones already shown in "New arrivals" go to the end.
    const rank = (phone: ShopPhone) =>
      (browsing && newest.includes(phone) ? 2 : 0) + (phone.photos.length || stockPhoto(phone) ? 0 : 1);
    return [...found].sort((a, b) => rank(a) - rank(b));
  }, [ofKind, activeBrand, listQuery, browsing, newest]);

  useEffect(() => {
    const page = document.documentElement;
    page.classList.add("sx-page");
    return () => page.classList.remove("sx-page");
  }, []);

  const onReady = useCallback(() => setLit(true), []);
  useEffect(() => {
    if (!lit) return;
    document.documentElement.classList.add("sx-lit");
    if (settled) return;
    const settle = () => startTransition(() => setSettled(true));
    const timer = window.setTimeout(settle, OPENING);
    // Someone in a hurry gets the phones right away.
    window.addEventListener("scroll", settle, { once: true, passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", settle);
    };
  }, [lit, settled]);

  // A new choice starts from its first phones, right under the switch.
  const choice = `${listKind}|${activeBrand}`;
  const lastChoice = useRef(choice);
  useEffect(() => setShown(FIRST), [choice, listQuery]);
  useLayoutEffect(() => {
    if (lastChoice.current === choice) return;
    lastChoice.current = choice;
    const list = bar.current?.nextElementSibling;
    if (!bar.current || !list) return;
    const hidden = bar.current.getBoundingClientRect().bottom - list.getBoundingClientRect().top;
    if (hidden > 0) window.scrollBy({ top: -hidden - 18, behavior: "instant" });
  }, [choice]);

  useEffect(() => {
    const onScroll = () => {
      setDaylight(window.scrollY > window.innerHeight * 0.3);
      setPastHero((stock.current?.getBoundingClientRect().top ?? 1) < 60);
      setAtShop((document.getElementById("our-shop")?.getBoundingClientRect().top ?? Infinity) < window.innerHeight * 0.6);
      setAtFoot((stock.current?.getBoundingClientRect().bottom ?? Infinity) < window.innerHeight - 70);
      setSearchAway((field.current?.getBoundingClientRect().bottom ?? 1) < 70);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const toStock = useCallback(() => stock.current?.scrollIntoView({ behavior: "smooth" }), []);
  const toSearch = useCallback(() => {
    field.current?.focus({ preventScroll: true });
    finder.current?.scrollIntoView({ behavior: "smooth" });
  }, []);
  const toSaved = useCallback(() => open(SAVED), [open]);
  const reset = () => {
    setKind("ALL");
    setBrand(null);
    setQuery("");
  };

  const wanted = [query.trim(), activeBrand, kind === "ALL" ? "" : kind === "NEW" ? "New" : "Second hand"]
    .filter(Boolean)
    .join(", ");
  const visible = Math.min(shown, results.length);

  return (
    <MotionConfig reducedMotion="user">
      <div className="sx" {...(openId ? { inert: "" } : {})}>
        <header className="sx-head" data-day={daylight || undefined} data-away={pastHero || undefined}>
          <a href="/shop" aria-label="Suraj Mobile">
            <Wordmark />
          </a>
          <div className="sx-tools sx-glass">
            <SavedButton className="sx-tool" onOpen={toSaved} />
            {loaded ? (
              <a className="sx-tool" href={`tel:+91${loaded.shop.phone}`} aria-label="Call the shop">
                <Phone size={21} strokeWidth={1.9} />
              </a>
            ) : null}
          </div>
        </header>

        <Hero lit={lit} onReady={onReady} onSearch={toSearch} onBrowse={toStock} />

        <main ref={stock} className="sx-stock" id="phones">
          {newest.length ? (
            <section className="sx-newest-row">
              <h2>New arrivals</h2>
              <ul>
                {newest.map((phone) => (
                  <NewestCard key={phone.id} phone={phone} onOpen={open} />
                ))}
              </ul>
            </section>
          ) : data || failed ? null : (
            <section className="sx-newest-row" aria-hidden>
              <h2>New arrivals</h2>
              <ul>
                <li className="sx-ghost" />
                <li className="sx-ghost" />
              </ul>
            </section>
          )}

          <section ref={finder} className="sx-all">
            <h2>Find your phone</h2>
            <label className="sx-search">
              <Search size={20} strokeWidth={2.2} />
              <input
                ref={field}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="iPhone 13, vivo, 256 GB…"
                aria-label="Search phones"
                enterKeyHint="search"
                onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
              />
              {query ? (
                <button type="button" onClick={() => setQuery("")} aria-label="Clear search">
                  <X size={18} />
                </button>
              ) : null}
            </label>

            {brands.length > 1 ? (
              <BrandRail brands={brands} active={activeBrand} onPick={setBrand} />
            ) : null}

            <div ref={bar} className="sx-bar" data-only={usedOnly || undefined}>
              {usedOnly ? <p className="sx-only">Second hand phones</p> : <KindSwitch kind={kind} onPick={setKind} />}
              <button
                type="button"
                className="sx-round sx-glass sx-bar-search"
                data-on={searchAway || undefined}
                tabIndex={searchAway ? 0 : -1}
                onClick={toSearch}
                aria-label="Search"
              >
                <Search size={19} />
              </button>
            </div>

            {failed ? (
              <div className="sx-none">
                <h3>The phones did not load.</h3>
                <button type="button" className="sx-cta" onClick={() => void reload()}>
                  Try again
                </button>
              </div>
            ) : !data ? (
              <ul className="sx-grid" aria-label="Loading phones">
                {Array.from({ length: 6 }, (_, i) => (
                  <li key={i} className="sx-ghost" />
                ))}
              </ul>
            ) : results.length ? (
              <ul key={choice} className="sx-grid">
                {results.slice(0, visible).map((phone, i) => (
                  <PhoneCard key={phone.id} phone={phone} shop={data.shop} order={i} onOpen={open} />
                ))}
              </ul>
            ) : (
              <div className="sx-none">
                <h3>Not in the shop right now.</h3>
                <p>Tell us what you want and we will check for you.</p>
                <a className="sx-cta" href={askLink(data.shop, wanted)} target="_blank" rel="noreferrer">
                  <Mark name="WhatsApp" size={19} /> Ask on WhatsApp
                </a>
                {browsing ? null : (
                  <button type="button" className="sx-link" onClick={reset}>
                    See all phones
                  </button>
                )}
              </div>
            )}
            {results.length > visible ? (
              <div className="sx-more">
                <span className="sx-more-bar" aria-hidden>
                  <span style={{ transform: `scaleX(${visible / results.length})` }} />
                </span>
                <p>
                  {visible} of {results.length} phones
                </p>
                <button type="button" onClick={() => startTransition(() => setShown(visible + MORE))}>
                  See more <ChevronDown size={20} strokeWidth={2.4} />
                </button>
              </div>
            ) : null}
          </section>

          <HowItWorks />
        </main>
        {data ? <Visit shop={data.shop} /> : null}
        <Floats on={pastHero && !atShop} night={atFoot} list={finder} onSaved={toSaved} />
      </div>

      {openId && loaded ? (
        openId === SAVED ? (
          <SavedPage phones={loaded.phones} shop={loaded.shop} onOpen={open} onClose={close} />
        ) : (
          <PhoneDetail id={openId} phones={loaded.phones} shop={loaded.shop} onOpen={open} onClose={close} />
        )
      ) : null}
    </MotionConfig>
  );
}

const BrandRail = memo(function BrandRail({
  brands,
  active,
  onPick,
}: {
  brands: string[];
  active: string | null;
  onPick: (brand: string | null) => void;
}) {
  return (
    <div className="sx-brands" role="group" aria-label="Brand">
      {brands.map((name) => (
        <button
          key={name}
          type="button"
          aria-pressed={active === name}
          aria-label={name}
          onClick={() => onPick(active === name ? null : name)}
        >
          {MARKS[name] ? <Mark name={name} size={WORDMARKS.has(name) ? 50 : 25} /> : null}
          {WORDMARKS.has(name) ? null : <span data-alone={!MARKS[name] || undefined}>{name}</span>}
        </button>
      ))}
    </div>
  );
});
