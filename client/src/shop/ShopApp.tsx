import { useEffect, useMemo, useRef, useState } from "react";
import { MotionConfig, motion } from "framer-motion";
import { Phone, Search, X } from "lucide-react";
import "./shop.css";
import { askLink, matchesSearch, useShopfront, type ShopPhone } from "./data";
import { Hero } from "./Hero";
import { MARKS } from "./marks";
import { Mark, ShopMark } from "./parts";
import { NewestCard, PhoneCard } from "./PhoneCard";
import { PhoneDetail } from "./PhoneDetail";
import { useOpenPhone } from "./route";
import { HowItWorks, Visit } from "./Visit";

type Kind = "ALL" | "NEW" | "USED";
const KINDS: Array<[Kind, string]> = [
  ["ALL", "All"],
  ["NEW", "New"],
  ["USED", "Second hand"],
];
const PAGE = 24;

/** These marks are the brand's name already; the others get it written below. */
const WORDMARKS = new Set(["Samsung", "vivo", "OPPO", "Nokia"]);

export default function ShopApp() {
  const { data, failed, reload } = useShopfront();
  const { openId, open, close } = useOpenPhone();
  const [kind, setKind] = useState<Kind>("ALL");
  const [brand, setBrand] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  /** The sky behind the header has turned light. */
  const [daylight, setDaylight] = useState(false);
  const [pastHero, setPastHero] = useState(false);
  const [searchAway, setSearchAway] = useState(false);
  const stock = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const more = useRef<HTMLDivElement>(null);

  const phones = useMemo(() => data?.phones ?? [], [data]);
  const ofKind = useMemo(
    () => phones.filter((phone) => kind === "ALL" || phone.condition === kind),
    [phones, kind],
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
  const browsing = kind === "ALL" && !activeBrand && !query.trim();
  const newest = useMemo(() => (browsing && phones.length > 8 ? phones.slice(0, 7) : []), [browsing, phones]);
  const results = useMemo(() => {
    const found = ofKind.filter(
      (phone) => (!activeBrand || phone.brand === activeBrand) && (!query.trim() || matchesSearch(phone, query)),
    );
    // Real photos first, newest first within each.
    // The ones already shown in "Just came in" go to the end.
    const rank = (phone: ShopPhone) => (newest.includes(phone) ? 2 : 0) + (phone.photos.length ? 0 : 1);
    return [...found].sort((a, b) => rank(a) - rank(b));
  }, [ofKind, activeBrand, query, newest]);

  useEffect(() => {
    document.documentElement.classList.add("sx-page");
    return () => document.documentElement.classList.remove("sx-page");
  }, []);

  useEffect(() => setShown(PAGE), [kind, activeBrand, query]);

  useEffect(() => {
    if (!more.current) return;
    const seen = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setShown((n) => n + PAGE),
      { rootMargin: "900px" },
    );
    seen.observe(more.current);
    return () => seen.disconnect();
  }, [results.length, shown]);

  useEffect(() => {
    if (!stock.current || !field.current) return;
    const onScroll = () => {
      const top = stock.current?.getBoundingClientRect().top ?? 1;
      setDaylight(window.scrollY > window.innerHeight * 0.3);
      setPastHero(top < 60);
      setSearchAway((field.current?.getBoundingClientRect().bottom ?? 1) < 70);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const toStock = () => stock.current?.scrollIntoView({ behavior: "smooth" });
  const toSearch = () => {
    field.current?.focus({ preventScroll: true });
    toStock();
  };
  const reset = () => {
    setKind("ALL");
    setBrand(null);
    setQuery("");
  };

  const wanted = [query.trim(), activeBrand, kind === "ALL" ? "" : kind === "NEW" ? "New" : "Second hand"]
    .filter(Boolean)
    .join(", ");

  return (
    <MotionConfig reducedMotion="user">
      <div className="sx" {...(openId ? { inert: "" } : {})}>
        <header className="sx-head sx-glass" data-day={daylight || undefined} data-away={pastHero || undefined}>
          <a href="/shop" aria-label="Suraj Mobile">
            <ShopMark />
            <span>Suraj Mobile</span>
          </a>
          {data ? (
            <a className="sx-call" href={`tel:+91${data.shop.phone}`} aria-label="Call the shop">
              <Phone size={18} />
            </a>
          ) : null}
        </header>

        <Hero phones={phones} onOpen={(id) => open(id)} onSearch={toSearch} onBrowse={toStock} />

        <main ref={stock} className="sx-stock" id="phones">
          {newest.length ? (
            <section className="sx-newest-row">
              <h2>Just came in</h2>
              <ul>
                {newest.map((phone) => (
                  <NewestCard key={phone.id} phone={phone} onOpen={open} />
                ))}
              </ul>
            </section>
          ) : null}

          <section className="sx-all">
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

            <div className="sx-bar">
              <div className="sx-seg sx-glass" role="group" aria-label="New or second hand">
                {KINDS.map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)}>
                    {kind === value ? (
                      <motion.span layoutId="kind" className="sx-seg-on" transition={{ type: "spring", stiffness: 420, damping: 34 }} />
                    ) : null}
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="sx-round sx-glass sx-bar-search"
                data-on={searchAway || undefined}
                tabIndex={searchAway ? 0 : -1}
                onClick={() => {
                  field.current?.focus({ preventScroll: true });
                  field.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                }}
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
              <ul className="sx-grid">
                {results.slice(0, shown).map((phone, i) => (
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
            {results.length > shown ? <div ref={more} aria-hidden /> : null}
          </section>

          <HowItWorks />
        </main>
        {data ? <Visit shop={data.shop} /> : null}
      </div>

      {openId && data ? (
        <PhoneDetail id={openId} phones={phones} shop={data.shop} onOpen={open} onClose={close} />
      ) : null}
    </MotionConfig>
  );
}

function BrandRail({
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
}
