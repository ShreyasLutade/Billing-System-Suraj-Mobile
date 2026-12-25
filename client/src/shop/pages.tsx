import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Link, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { ArrowUpRight, ChevronDown, MapPin, Phone as PhoneIcon, Search, Share2, X } from "lucide-react";
import { ProductArt } from "../acc/productArt";
import { matchesElasticFields } from "../lib/elasticSearch";
import { startGlassPhone } from "./glassPhone";
import { BackLink } from "./Layout";
import { PhoneArt } from "./PhoneArt";
import {
  CategoryTile,
  Chips,
  Empty,
  Enquire,
  Grid,
  ItemCard,
  PhoneCard,
  Rail,
} from "./parts";
import { toneOf } from "./tone";
import { useGlass } from "./useGlass";
import {
  GROUPS,
  artHue,
  fetchPhone,
  gb,
  look,
  mapsUrl,
  phoneSpecs,
  photoUrl,
  readMyBrand,
  rupees,
  saveMyBrand,
  tally,
  type Catalog,
  type Item,
  type Phone,
} from "./data";

/** Null only while the first load is running. */
const useShop = () => useOutletContext<Catalog | null>();

function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · Babu Mobile NX` : "Babu Mobile NX · Mobiles and accessories, Balaghat";
  }, [title]);
}

/** Read and change one filter in the address, so Back and shared links work. */
function useFilters() {
  const [params, setParams] = useSearchParams();
  return {
    get: (key: string) => params.get(key) ?? "",
    set: (key: string, value: string) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set(key, value);
          else next.delete(key);
          return next;
        },
        { replace: true, preventScrollReset: true },
      ),
  };
}

const phoneFields = (p: Phone) => [p.name, p.brand, p.color, p.storage, p.ram, p.condition === "new" ? "new" : "old second hand used"];
const Ghosts = ({ n = 6 }: { n?: number }) => (
  <div className="grid" aria-label="Loading" role="status">
    {Array.from({ length: n }, (_, i) => (
      <span key={i} className="ghost" />
    ))}
  </div>
);

function SearchBox({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; placeholder: string; autoFocus?: boolean }) {
  return (
    <label className="find">
      <Search />
      <input
        type="search"
        enterKeyHint="search"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      {value ? (
        <button type="button" onClick={() => onChange("")} aria-label="Clear search">
          <X />
        </button>
      ) : null}
    </label>
  );
}

function Sort({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: Array<[string, string]> }) {
  return (
    <label className="sort">
      <span className="sr">Sort by</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
      <ChevronDown />
    </label>
  );
}

/* ------------------------------------------------------------------ Home */

function Door({ to, title, text, wide }: { to: string; title: string; text: string; wide?: boolean }) {
  const glass = useGlass<HTMLAnchorElement>(20, 3);
  return (
    <Link to={to} viewTransition ref={glass} className={wide ? "door is-wide" : "door"}>
      <strong>{title}</strong>
      <small>{text}</small>
      <ArrowUpRight />
    </Link>
  );
}

function Hero() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!canvas.current) return;
    return startGlassPhone(canvas.current, () => setReady(true)) ?? undefined;
  }, []);
  return (
    <section className="hero">
      <canvas ref={canvas} className={ready ? "is-ready" : ""} aria-hidden />
      <div className="wrap">
        <h1>
          Balaghat’s phone shop, <span>in your hand.</span>
        </h1>
        <div className="doors">
          <Door to="/mobiles?type=new" title="New mobiles" text="Brand new" />
          <Door to="/mobiles?type=old" title="Old mobiles" text="Second hand" />
          <Door to="/accessories" title="Accessories" text="Covers, chargers, earbuds and more" wide />
        </div>
      </div>
    </section>
  );
}

export function HomePage() {
  useTitle("");
  const data = useShop();
  const brands = useMemo(() => (data ? tally(data.phones, (p) => p.brand).filter(([b]) => b !== "Other").slice(0, 8) : []), [data]);
  if (!data) return <Hero />;
  const fresh = data.phones.filter((p) => p.condition === "new").slice(0, 10);
  const old = data.phones.filter((p) => p.condition === "old").slice(0, 10);
  return (
    <>
      <Hero />
      {fresh.length ? (
        <Rail title="New phones" to="/mobiles?type=new">
          {fresh.map((p) => (
            <PhoneCard key={p.id} phone={p} />
          ))}
        </Rail>
      ) : null}
      {old.length ? (
        <Rail title="Old phones" to="/mobiles?type=old">
          {old.map((p) => (
            <PhoneCard key={p.id} phone={p} />
          ))}
        </Rail>
      ) : null}
      {brands.length > 1 ? (
        <section className="block wrap">
          <h2>Pick your brand</h2>
          <ul className="brands">
            {brands.map(([brand, count]) => {
              const sample = data.phones.find((p) => p.brand === brand)!;
              return (
                <li key={brand}>
                  <Link to={`/mobiles?brand=${encodeURIComponent(brand)}`} viewTransition>
                    <span>{brand}</span>
                    <small>
                      {count} {count === 1 ? "phone" : "phones"}
                    </small>
                    <PhoneArt color={sample.color} brand={brand} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {data.categories.length ? (
        <section className="deep">
          <div className="wrap">
            <h2>Accessories</h2>
            <p>Every cover, cable and earbud in the shop, sorted so you find it in two taps.</p>
            <div className="cats">
              {data.categories.map((c) => (
                <CategoryTile key={c.id} category={c} items={data.items} />
              ))}
            </div>
          </div>
        </section>
      ) : null}
      <section className="block wrap how">
        <h2>How to buy</h2>
        <ol>
          <li>
            <strong>Pick what you like</strong>
            <p>Everything here is in the shop right now.</p>
          </li>
          <li>
            <strong>Tap Send enquiry</strong>
            <p>WhatsApp opens with the item already filled in. Just press send.</p>
          </li>
          <li>
            <strong>We call you</strong>
            <p>You get the price and details, then collect it from the shop.</p>
          </li>
        </ol>
      </section>
      <section className="wrap">
        <div className="visit">
          <h2>See it live at the shop</h2>
          <p>{data.shop.address}</p>
          <div>
            <a className="btn is-light" href={mapsUrl(data.shop)} target="_blank" rel="noreferrer">
              <MapPin /> Directions
            </a>
            <a className="btn is-line" href={`tel:+91${data.shop.phone}`}>
              <PhoneIcon /> Call
            </a>
          </div>
        </div>
      </section>
    </>
  );
}

/* --------------------------------------------------------------- Mobiles */

export function MobilesPage() {
  const data = useShop();
  const f = useFilters();
  const type = f.get("type");
  const brand = f.get("brand");
  const sort = f.get("sort");
  const [q, setQ] = useState("");
  const query = useDeferredValue(q);
  const title = [type === "new" ? "New" : type === "old" ? "Old" : "", brand && brand !== "Other" ? brand : "", brand && brand !== "Other" ? "phones" : "mobiles"].filter(Boolean).join(" ");
  useTitle(title[0].toUpperCase() + title.slice(1));

  const ofType = useMemo(() => (data?.phones ?? []).filter((p) => !type || p.condition === type), [data, type]);
  const rows = useMemo(() => {
    const list = ofType.filter((p) => (!brand || p.brand === brand) && matchesElasticFields(phoneFields(p), query));
    if (sort === "name") return [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (sort === "photo") return [...list].sort((a, b) => Number(b.photos.length > 0) - Number(a.photos.length > 0));
    return list;
  }, [ofType, brand, query, sort]);

  return (
    <div className="page wrap">
      <h1>{title[0].toUpperCase() + title.slice(1)}</h1>
      <div className="switch" role="group" aria-label="Phone type" data-on={type || "all"}>
        {[
          ["", "All"],
          ["new", "New"],
          ["old", "Old"],
        ].map(([key, label]) => (
          <button key={key} type="button" aria-pressed={type === key} onClick={() => f.set("type", key)}>
            {label}
          </button>
        ))}
      </div>
      <SearchBox value={q} onChange={setQ} placeholder="Search model, colour or storage" />
      <Chips label="Brand" options={tally(ofType, (p) => p.brand)} value={brand} onChange={(v) => f.set("brand", v)} all="All brands" className="is-wide-only" />
      {!data ? (
        <Ghosts />
      ) : (
        <>
          <div className="count">
            <span aria-live="polite">
              {rows.length} {rows.length === 1 ? "phone" : "phones"}
            </span>
            <Sort
              value={sort}
              onChange={(v) => f.set("sort", v)}
              options={[
                ["", "Newest first"],
                ["name", "Name A to Z"],
                ["photo", "With photos first"],
              ]}
            />
          </div>
          {rows.length ? (
            <Grid rows={rows} resetKey={`${type}|${brand}|${query}|${sort}`} render={(p) => <PhoneCard key={p.id} phone={p} tag={!type} />} />
          ) : (
            <Empty title="Not in the shop right now" text="Tell us the phone you want and we'll check for you.">
              <Enquire shop={data.shop}>Ask on WhatsApp</Enquire>
            </Empty>
          )}
        </>
      )}
    </div>
  );
}

/* ----------------------------------------------------------- Accessories */

/** "Which phone do you have?" for covers and glass, remembered on this phone. */
function MyPhone({ items, value, onChange }: { items: Item[]; value: string; onChange: (v: string) => void }) {
  const brands = tally(items, (i) => i.fitBrands);
  if (!brands.length) return null;
  return (
    <div className="myphone">
      <strong>Which phone do you have?</strong>
      <Chips label="Your phone's brand" options={brands} value={value} onChange={onChange} all="Any phone" />
    </div>
  );
}

function useMyBrand() {
  const [brand, setBrand] = useState(readMyBrand);
  return [
    brand,
    (next: string) => {
      setBrand(next);
      saveMyBrand(next);
    },
  ] as const;
}

export function AccessoriesPage() {
  useTitle("Accessories");
  const data = useShop();
  const [q, setQ] = useState("");
  const query = useDeferredValue(q);
  const [mine, setMine] = useMyBrand();
  const found = useMemo(() => (data && query.trim() ? searchItems(data, query) : null), [data, query]);
  if (!data)
    return (
      <div className="page wrap">
        <h1>Accessories</h1>
        <Ghosts />
      </div>
    );
  const cat = (id: string) => data.categories.find((c) => c.id === id);
  const fitted = mine ? data.items.filter((i) => i.fitBrands.includes(mine)) : [];
  return (
    <>
      <div className="page wrap">
        <h1>Accessories</h1>
        <SearchBox value={q} onChange={setQ} placeholder="Search cover, charger, earbuds" />
        {found ? (
          found.length ? (
            <Grid rows={found} resetKey={query} render={(i) => <ItemCard key={i.id} item={i} category={cat(i.categoryId)} />} />
          ) : (
            <Empty title={`Nothing for “${query.trim()}”`} text="Ask us, it may be on the way.">
              <Enquire shop={data.shop}>Ask on WhatsApp</Enquire>
            </Empty>
          )
        ) : (
          GROUPS.map((g) => {
            const list = data.categories.filter((c) => look(c).group === g.key);
            return list.length ? (
              <section key={g.key} className="group">
                <h2>{g.title}</h2>
                <p>{g.text}</p>
                {g.key === "protect" ? <MyPhone items={data.items} value={mine} onChange={setMine} /> : null}
                <div className="cats">
                  {list.map((c) => (
                    <CategoryTile key={c.id} category={c} items={data.items} />
                  ))}
                </div>
              </section>
            ) : null;
          })
        )}
      </div>
      {!found ? (
        <>
          {fitted.length ? (
            <Rail title={`Fits your ${mine}`}>
              {fitted.slice(0, 12).map((i) => (
                <ItemCard key={i.id} item={i} category={cat(i.categoryId)} />
              ))}
            </Rail>
          ) : null}
          {data.categories.map((c) => (
            <Rail key={c.id} title={look(c).label} to={`/accessories/${c.id}`}>
              {data.items
                .filter((i) => i.categoryId === c.id)
                .slice(0, 10)
                .map((i) => (
                  <ItemCard key={i.id} item={i} category={c} />
                ))}
            </Rail>
          ))}
        </>
      ) : null}
    </>
  );
}

export function CategoryPage() {
  const data = useShop();
  const { id } = useParams();
  const f = useFilters();
  const type = f.get("type");
  const brand = f.get("brand");
  const sort = f.get("sort");
  const [q, setQ] = useState("");
  const query = useDeferredValue(q);
  const [mine, setMine] = useMyBrand();
  const category = data?.categories.find((c) => c.id === id);
  const l = category ? look(category) : null;
  useTitle(l?.label ?? "Accessories");
  useEffect(() => setQ(""), [id]);

  const all = useMemo(() => (data?.items ?? []).filter((i) => i.categoryId === id), [data, id]);
  const forPhones = all.some((i) => i.fitBrands.length);
  const rows = useMemo(() => {
    const list = all.filter(
      (i) => (!type || i.type === type) && (!brand || i.brand === brand) && matchesElasticFields([i.name, i.type, i.brand, i.color, ...i.fits], query),
    );
    if (sort === "low") return [...list].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
    if (sort === "high") return [...list].sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
    if (sort === "new") return [...list].sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    return list;
  }, [all, type, brand, query, sort]);

  if (!data) return <div className="page wrap"><Ghosts /></div>;
  if (!category || !l)
    return (
      <Empty title="Nothing here right now" text="This category is empty. See the rest of the accessories.">
        <Link to="/accessories" className="btn">
          All accessories
        </Link>
      </Empty>
    );

  const fitting = forPhones && mine ? rows.filter((i) => i.fitBrands.includes(mine)) : rows;
  const unsure = forPhones && mine ? rows.filter((i) => !i.fitBrands.length) : [];
  const card = (i: Item) => <ItemCard key={i.id} item={i} category={category} />;
  const key = `${id}|${type}|${brand}|${query}|${sort}|${mine}`;
  return (
    <div className="page wrap">
      <BackLink to="/accessories">All accessories</BackLink>
      <header className="cathead" style={{ "--tone": l.tint } as React.CSSProperties}>
        <div>
          <h1>{l.label}</h1>
          <p>{l.hint || `${all.length} to choose from`}</p>
        </div>
        <ProductArt kind={l.icon} />
      </header>
      {forPhones ? <MyPhone items={all} value={mine} onChange={setMine} /> : null}
      <SearchBox value={q} onChange={setQ} placeholder={`Search ${l.label.toLowerCase()}`} />
      <Chips label="Brand" options={tally(all, (i) => i.brand)} value={brand} onChange={(v) => f.set("brand", v)} all="All brands" />
      <Chips label="Type" options={tally(all, (i) => i.type)} value={type} onChange={(v) => f.set("type", v)} all="All types" />
      <div className="count">
        <span aria-live="polite">
          {fitting.length} {forPhones && mine ? `for ${mine}` : fitting.length === 1 ? "item" : "items"}
        </span>
        <Sort
          value={sort}
          onChange={(v) => f.set("sort", v)}
          options={[
            ["", "Name A to Z"],
            ["new", "Newest first"],
            ["low", "Price: low to high"],
            ["high", "Price: high to low"],
          ]}
        />
      </div>
      {fitting.length ? <Grid rows={fitting} resetKey={key} render={card} /> : null}
      {unsure.length ? (
        <section className="group">
          <h2>Ask if it fits your {mine}</h2>
          <Grid rows={unsure} resetKey={key} render={card} />
        </section>
      ) : null}
      {!fitting.length && !unsure.length ? (
        <Empty title="No match in the shop" text="Tell us what you need and we'll check for you.">
          <Enquire shop={data.shop}>Ask on WhatsApp</Enquire>
        </Empty>
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------- Search */

function searchItems(data: Catalog, q: string) {
  const names = new Map(data.categories.map((c) => [c.id, `${c.name} ${look(c).label}`]));
  return data.items.filter((i) => matchesElasticFields([i.name, i.type, i.brand, i.color, names.get(i.categoryId), ...i.fits], q));
}

export function SearchPage() {
  useTitle("Search");
  const data = useShop();
  const f = useFilters();
  const [q, setQ] = useState(f.get("q"));
  const query = useDeferredValue(q).trim();
  const change = (v: string) => {
    setQ(v);
    f.set("q", v.trim());
  };
  const phones = useMemo(() => (data && query ? data.phones.filter((p) => matchesElasticFields(phoneFields(p), query)) : []), [data, query]);
  const items = useMemo(() => (data && query ? searchItems(data, query) : []), [data, query]);
  const groups: Array<[string, Phone[], string]> = [
    ["New mobiles", phones.filter((p) => p.condition === "new"), "new"],
    ["Old mobiles", phones.filter((p) => p.condition === "old"), "old"],
  ];
  return (
    <div className="page wrap">
      <h1>Search</h1>
      <SearchBox value={q} onChange={change} placeholder="iPhone 13, Vivo cover, charger" autoFocus />
      {!data ? <Ghosts /> : null}
      {data && !query ? (
        <>
          <section className="group">
            <h2>Brands</h2>
            <div className="links">
              {tally(data.phones, (p) => p.brand)
                .filter(([b]) => b !== "Other")
                .map(([b]) => (
                  <Link key={b} to={`/mobiles?brand=${encodeURIComponent(b)}`} viewTransition>
                    {b}
                  </Link>
                ))}
            </div>
          </section>
          <section className="group">
            <h2>Accessories</h2>
            <div className="links">
              {data.categories.map((c) => (
                <Link key={c.id} to={`/accessories/${c.id}`} viewTransition>
                  {look(c).label}
                </Link>
              ))}
            </div>
          </section>
        </>
      ) : null}
      {data && query ? (
        phones.length || items.length ? (
          <>
            {groups.map(([title, list, key]) =>
              list.length ? (
                <section key={key} className="group">
                  <h2>
                    {title} <i>{list.length}</i>
                  </h2>
                  <Grid rows={list} resetKey={query} render={(p) => <PhoneCard key={p.id} phone={p} />} />
                </section>
              ) : null,
            )}
            {items.length ? (
              <section className="group">
                <h2>
                  Accessories <i>{items.length}</i>
                </h2>
                <Grid
                  rows={items}
                  resetKey={query}
                  render={(i) => <ItemCard key={i.id} item={i} category={data.categories.find((c) => c.id === i.categoryId)} />}
                />
              </section>
            ) : null}
          </>
        ) : (
          <Empty title={`Nothing for “${query}”`} text="Check the spelling, or ask us and we'll look for it.">
            <Enquire shop={data.shop}>Ask on WhatsApp</Enquire>
          </Empty>
        )
      ) : null}
    </div>
  );
}

/* --------------------------------------------------------- Product pages */

function Gallery({ photos, alt, tone, hue, children }: { photos: string[]; alt: string; tone: string; hue?: string; children: React.ReactNode }) {
  const [at, setAt] = useState(0);
  const [zoom, setZoom] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const style = { "--tone": tone, filter: hue, viewTransitionName: "stage" } as React.CSSProperties;
  if (!photos.length)
    return (
      <div className="gallery is-empty" style={style}>
        {children}
      </div>
    );
  return (
    <div className="gallery" style={style}>
      <div className="strip" ref={strip} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {photos.map((id, i) => (
          <button key={id} type="button" onClick={() => dialog.current?.showModal()} aria-label={`Open photo ${i + 1} full screen`}>
            <img className="fill" src={photoUrl(id, "thumb")} alt="" aria-hidden />
            <img src={photoUrl(id, "full")} alt={`${alt}, photo ${i + 1}`} decoding="async" />
          </button>
        ))}
      </div>
      {photos.length > 1 ? (
        <div className="dots">
          {photos.map((id, i) => (
            <button
              key={id}
              type="button"
              aria-label={`Photo ${i + 1}`}
              aria-current={at === i ? "true" : undefined}
              onClick={() => strip.current?.scrollTo({ left: i * strip.current.clientWidth, behavior: "smooth" })}
            />
          ))}
        </div>
      ) : null}
      <dialog ref={dialog} className="zoom" onClose={() => setZoom(false)}>
        <button type="button" className="round" aria-label="Close" onClick={() => dialog.current?.close()}>
          <X />
        </button>
        <div className={zoom ? "is-in" : ""}>
          <img src={photoUrl(photos[at] ?? photos[0], "full")} alt={alt} onClick={() => setZoom((z) => !z)} />
        </div>
      </dialog>
    </div>
  );
}

function ShareButton({ title }: { title: string }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title, url: location.href });
      else {
        await navigator.clipboard.writeText(location.href);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      /* closed the share sheet */
    }
  }
  return (
    <button type="button" className="round" onClick={() => void share()} aria-label={copied ? "Link copied" : "Share"}>
      <Share2 />
      {copied ? <em role="status">Copied</em> : null}
    </button>
  );
}

function BuyBar({ data, phone, item, soldOut }: { data: Catalog; phone?: Phone; item?: Item; soldOut?: boolean }) {
  const glass = useGlass<HTMLDivElement>(16, 5);
  return (
    <div className="buy" ref={glass}>
      <a className="round" href={`tel:+91${data.shop.phone}`} aria-label="Call the shop">
        <PhoneIcon />
      </a>
      <Enquire shop={data.shop} phone={phone} item={item}>
        {soldOut ? "Ask for one like this" : "Send enquiry"}
      </Enquire>
    </div>
  );
}

export function PhonePage() {
  const data = useShop();
  const { id = "" } = useParams();
  const live = data?.phones.find((p) => p.id === id);
  const [found, setFound] = useState<{ id: string; phone: Phone | null; soldOut: boolean } | null>(null);
  useEffect(() => {
    if (!data || live) return;
    let on = true;
    fetchPhone(id)
      .catch(() => null)
      .then((r) => on && setFound({ id, phone: r?.phone ?? null, soldOut: r?.soldOut ?? true }));
    return () => {
      on = false;
    };
  }, [data, live, id]);
  const phone = live ?? (found?.id === id ? found.phone : null);
  const soldOut = !live && Boolean(found?.soldOut);
  useTitle(phone?.name ?? "Mobile");

  if (!data || (!phone && found?.id !== id)) return <div className="page wrap"><Ghosts n={2} /></div>;
  if (!phone)
    return (
      <Empty title="This phone isn't here any more" text="It may have been sold. See what's in the shop now.">
        <Link to="/mobiles" className="btn">
          All mobiles
        </Link>
      </Empty>
    );
  const same = data.phones.filter((p) => p.name === phone.name && p.id !== phone.id);
  const alike = [
    ...same,
    ...data.phones.filter((p) => p.brand === phone.brand && p.condition === phone.condition && p.name !== phone.name),
    ...data.phones.filter((p) => p.brand !== phone.brand && p.condition === phone.condition),
  ].slice(0, 10);
  const extras = data.items.filter((i) => i.fitBrands.includes(phone.brand)).slice(0, 10);
  const isNew = phone.condition === "new";
  const facts = [
    ["Condition", isNew ? "New" : "Old (second hand)"],
    ["Brand", phone.brand === "Other" ? "" : phone.brand],
    ["RAM", phone.ram && gb(phone.ram)],
    ["Storage", phone.storage && gb(phone.storage)],
    ["Colour", phone.color],
  ].filter(([, v]) => v);
  return (
    <>
      <div className="page wrap product">
        <BackLink to={`/mobiles?type=${phone.condition}`}>{isNew ? "New mobiles" : "Old mobiles"}</BackLink>
        <Gallery photos={phone.photos} alt={phone.name} tone={toneOf(phone.color)}>
          <PhoneArt color={phone.color} brand={phone.brand} />
          <div className="shy">
            <strong>Photo coming soon</strong>
            <p>Visit the shop to see it live and hold it in your hand.</p>
          </div>
        </Gallery>
        <div className="info">
          <div className="title">
            <h1>{phone.name}</h1>
            <ShareButton title={phone.name} />
          </div>
          <p className="spec">{phoneSpecs(phone).join(" · ")}</p>
          <p className={soldOut ? "stock is-out" : "stock"}>
            {soldOut ? "Sold" : isNew ? (phone.lastOne ? "In the shop now, last one" : "In the shop now") : "In the shop now, only this one"}
          </p>
          <p className="ask">
            {soldOut ? "This one is gone. Ask us for one like it." : "Send an enquiry and we’ll call you with today’s price."}
          </p>
          {!phone.photos.length && !soldOut ? (
            <Enquire shop={data.shop} phone={phone} photos className="textlink">
              Ask for photos on WhatsApp
            </Enquire>
          ) : null}
          <BuyBar data={data} phone={phone} soldOut={soldOut} />
          <dl>
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      {alike.length ? (
        <Rail title={same.length ? "More like this" : "You may also like"} to={`/mobiles?type=${phone.condition}`}>
          {alike.map((p) => (
            <PhoneCard key={p.id} phone={p} tag />
          ))}
        </Rail>
      ) : null}
      {extras.length ? (
        <Rail title={`For your ${phone.brand}`} to="/accessories" more="All accessories">
          {extras.map((i) => (
            <ItemCard key={i.id} item={i} category={data.categories.find((c) => c.id === i.categoryId)} />
          ))}
        </Rail>
      ) : null}
    </>
  );
}

export function ItemPage() {
  const data = useShop();
  const { id = "" } = useParams();
  const item = data?.items.find((i) => i.id === id);
  useTitle(item?.name ?? "Accessory");
  if (!data) return <div className="page wrap"><Ghosts n={2} /></div>;
  if (!item)
    return (
      <Empty title="This item is sold out" text="More accessories are in the shop right now.">
        <Link to="/accessories" className="btn">
          All accessories
        </Link>
      </Empty>
    );
  const category = data.categories.find((c) => c.id === item.categoryId);
  const l = category ? look(category) : null;
  const alike = data.items.filter((i) => i.categoryId === item.categoryId && i.id !== item.id).slice(0, 10);
  const facts = [
    ["Category", l?.label ?? ""],
    ["Brand", item.brand],
    ["Type", item.type],
    ["Colour", item.color],
  ].filter(([, v]) => v);
  return (
    <>
      <div className="page wrap product">
        <BackLink to={`/accessories/${item.categoryId}`}>{l?.label ?? "Accessories"}</BackLink>
        <Gallery photos={item.photos} alt={item.name} tone={l?.tint ?? "#d9e4e2"} hue={artHue(item, l?.icon)}>
          <ProductArt kind={l?.icon ?? "package"} />
          <div className="shy">
            <strong>Photo coming soon</strong>
            <p>Visit the shop to see it live.</p>
          </div>
        </Gallery>
        <div className="info">
          <div className="title">
            <h1>{item.name}</h1>
            <ShareButton title={item.name} />
          </div>
          <p className="big-price">{item.price ? rupees(item.price) : "Ask for price"}</p>
          <p className="stock">In the shop now</p>
          {item.fits.length ? (
            <div className="fits">
              <strong>Fits</strong>
              {item.fits.map((m) => (
                <span key={m}>{m}</span>
              ))}
            </div>
          ) : null}
          <BuyBar data={data} item={item} />
          <dl>
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      {alike.length ? (
        <Rail title={`More ${l?.label.toLowerCase() ?? "like this"}`} to={`/accessories/${item.categoryId}`}>
          {alike.map((i) => (
            <ItemCard key={i.id} item={i} category={category} />
          ))}
        </Rail>
      ) : null}
    </>
  );
}
