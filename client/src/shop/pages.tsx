import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { ChevronDown, MapPin, Phone as PhoneIcon, Search, Share2, X } from "lucide-react";
import { ProductArt } from "../acc/productArt";
import { matchesElasticFields } from "../lib/elasticSearch";
import heroPhoto from "./photos/hero.webp";
import newPhones from "./photos/phones-new.webp";
import oldPhones from "./photos/phones-old.webp";
import { entryOf, same, useBag, type Product } from "./cart";
import { CartButton, SaveButton } from "./cartParts";
import { BackLink } from "./Layout";
import { PhoneArt } from "./PhoneArt";
import {
  CategoryPhoto,
  CategoryTile,
  Chips,
  Empty,
  Enquire,
  Grid,
  ItemCard,
  PhoneCard,
  Price,
  Rail,
  WhatsApp,
} from "./parts";
import { fitOf, loadModelNames, parseModel, readMyModel, saveMyModel, suggestModels, type Fit } from "./models";
import { toneOf } from "./tone";
import { useGlass } from "./useGlass";
import {
  WHOLESALE,
  artHue,
  enquiryUrl,
  fetchPhone,
  gb,
  look,
  mapsUrl,
  phoneSpecs,
  photoUrl,
  publicUrl,
  shelfOf,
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

/** Accessories by what they do, so a customer starts from the need. */
const NEEDS: Array<[string, string[]]> = [
  ["Protect your phone", ["smartphone", "shield"]],
  ["Listen", ["headphones", "neckband", "ear", "speaker"]],
  ["Charge", ["plug", "cable", "battery"]],
  ["Wear and more", []],
];

export function HomePage() {
  useTitle("");
  const data = useShop();
  const navigate = useNavigate();
  const needs = useMemo(() => {
    const named = new Set(NEEDS.flatMap(([, icons]) => icons));
    return NEEDS.map(([title, icons]) => {
      const list = (data?.categories ?? []).filter((c) => (icons.length ? icons.includes(look(c).icon) : !named.has(look(c).icon)));
      return [title, list.sort((a, b) => icons.indexOf(look(a).icon) - icons.indexOf(look(b).icon))] as const;
    }).filter(([, list]) => list.length);
  }, [data]);
  const fitted = data?.categories.filter((c) => needsModel(look(c).icon)) ?? [];
  const withPhoto = <T extends { photos: string[] }>(list: T[]) => list.filter((x) => x.photos.length).slice(0, 10);
  const items = withPhoto(data?.items ?? []);
  const phones = withPhoto(data?.phones ?? []);
  const inShop = (condition: Phone["condition"]) => data?.phones.filter((p) => p.condition === condition).length ?? 0;
  return (
    <>
      <section className="hero">
        <img src={heroPhoto} alt="" />
        <div className="wrap">
          <h1>{WHOLESALE ? "Stock your shop here" : "Everything your phone needs"}</h1>
          <p>
            {WHOLESALE
              ? "Covers, glass, chargers and sound at wholesale price per piece."
              : "Covers, glass, chargers and sound, in the shop now in Balaghat."}
          </p>
        </div>
      </section>
      <div className="wrap start">
        <ModelFinder
          items={data?.items.filter((i) => fitted.some((c) => c.id === i.categoryId)) ?? []}
          value=""
          onChange={(v) => {
            saveMyModel(v);
            if (v && fitted[0]) navigate(`/accessories/${fitted[0].id}`, { viewTransition: true });
          }}
        />
      </div>
      {!data ? (
        <div className="page wrap">
          <Ghosts />
        </div>
      ) : null}
      {needs.map(([title, list]) => (
        <section key={title} className="need wrap">
          <h2>{title}</h2>
          <div className="pair">
            {list.map((c, i) => (
              <CategoryTile key={c.id} category={c} items={data!.items} lead={i === 0 && list.length % 2 === 1} />
            ))}
          </div>
        </section>
      ))}
      {items.length > 1 ? (
        <Rail title="See them up close" to="/accessories" more="All accessories">
          {items.map((i) => (
            <ItemCard key={i.id} item={i} category={data!.categories.find((c) => c.id === i.categoryId)} />
          ))}
        </Rail>
      ) : null}
      {data?.phones.length ? (
        <section className="phones">
          <div className="wrap">
            <h2>Mobiles too</h2>
            <p>New and second hand, ready to see at the shop.</p>
            <div className="pair">
              {(
                [
                  ["new", "New mobiles", newPhones],
                  ["old", "Old mobiles", oldPhones],
                ] as const
              ).map(([type, title, photo]) =>
                inShop(type) ? (
                  <Link key={type} to={`/mobiles?type=${type}`} viewTransition className="card cat">
                    <span className="stage is-item">
                      <img src={photo} alt="" loading="lazy" decoding="async" />
                    </span>
                    <span className="card-body">
                      <strong>{title}</strong>
                      <small>
                        {inShop(type)} {inShop(type) === 1 ? "phone" : "phones"}
                      </small>
                    </span>
                  </Link>
                ) : null,
              )}
            </div>
          </div>
        </section>
      ) : null}
      {phones.length > 1 ? (
        <Rail title="In the shop today" to="/mobiles?sort=photo">
          {phones.map((p) => (
            <PhoneCard key={p.id} phone={p} tag />
          ))}
        </Rail>
      ) : null}
      {data ? <HowAndVisit data={data} /> : null}
    </>
  );
}

function HowAndVisit({ data }: { data: Catalog }) {
  return (
    <>
      <section className="block wrap how">
        <h2>How to buy</h2>
        <ol>
          <li>
            <strong>Pick what you like</strong>
            <p>Everything here is in the shop right now.</p>
          </li>
          <li>
            <strong>Tap Buy now</strong>
            <p>Give your name, number and address. You pay nothing on the website.</p>
          </li>
          <li>
            <strong>We call you</strong>
            <p>The shop calls to confirm your order.</p>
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
  const os = f.get("os");
  const sort = f.get("sort");
  const [q, setQ] = useState("");
  const query = useDeferredValue(q);
  const title = [type === "new" ? "New" : type === "old" ? "Old" : "", brand && brand !== "Other" ? brand : "", brand && brand !== "Other" ? "phones" : "mobiles"].filter(Boolean).join(" ");
  useTitle(title[0].toUpperCase() + title.slice(1));

  const ofType = useMemo(() => (data?.phones ?? []).filter((p) => !type || p.condition === type), [data, type]);
  const rows = useMemo(() => {
    const list = ofType.filter((p) => (!brand || p.brand === brand) && (!os || (p.brand === "Apple") === (os === "ios")) && matchesElasticFields(phoneFields(p), query));
    if (sort === "name") return [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (sort === "photo") return [...list].sort((a, b) => Number(b.photos.length > 0) - Number(a.photos.length > 0));
    return list;
  }, [ofType, brand, os, query, sort]);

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
      {brand ? (
        <button type="button" className="picked" onClick={() => f.set("brand", "")} aria-label={`Stop showing only ${brand}`}>
          Only {brand} <X />
        </button>
      ) : (
        <div className="os" role="group" aria-label="Android or iPhone">
          {[
            ["android", "Android"],
            ["ios", "iPhone (iOS)"],
          ].map(([key, label]) => (
            <button key={key} type="button" aria-pressed={os === key} onClick={() => f.set("os", os === key ? "" : key)}>
              {label}
            </button>
          ))}
        </div>
      )}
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
            <Grid rows={rows} resetKey={`${type}|${brand}|${os}|${query}|${sort}`} render={(p) => <PhoneCard key={p.id} phone={p} tag={!type} />} />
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

const needsModel = (icon?: string) => icon === "smartphone" || icon === "shield";

/** Covers and glass start here: the customer's own mobile, remembered on their phone. */
function ModelFinder({ title, icon, items, value, onChange }: { title?: string; icon?: string; items: Item[]; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  const [names, setNames] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const what = icon === "shield" ? "glass" : "covers";
  useEffect(() => {
    let on = true;
    void loadModelNames().then((n) => on && setNames(n));
    return () => {
      on = false;
    };
  }, []);
  const inShop = useMemo(() => new Set(items.flatMap((i) => i.fits)), [items]);
  const known = useMemo(() => [...new Set([...inShop, ...names])], [inShop, names]);
  const options = useMemo(() => (text.trim() && text !== value ? suggestModels(known, text, inShop) : []), [known, inShop, text, value]);
  const pick = (v: string) => {
    setText(v);
    onChange(v);
    input.current?.blur();
  };
  return (
    <section className="finder">
      {title && icon ? (
        <header>
          <h1>{title}</h1>
          <CategoryPhoto icon={icon} />
        </header>
      ) : null}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) pick(text.trim());
        }}
      >
        <label htmlFor="my-model">Which mobile do you have?</label>
        <p>{icon ? `Type your model to see all ${what} for it.` : "See every cover and glass that fits."}</p>
        <div className="find">
          <Search />
          <input
            id="my-model"
            ref={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Like Vivo Y29"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
          />
          {text && text === value ? (
            <button
              type="button"
              aria-label="Clear mobile model"
              onClick={() => {
                setText("");
                onChange("");
                input.current?.focus();
              }}
            >
              <X />
            </button>
          ) : (
            <button type="submit" className="go" disabled={!text.trim()}>
              Show
            </button>
          )}
        </div>
        {options.length ? (
          <ul aria-label="Matching mobiles">
            {options.map((name) => {
              const n = items.filter((i) => fitOf(i, parseModel(name)) === "model").length;
              return (
                <li key={name}>
                  <button type="button" onClick={() => pick(name)}>
                    {name}
                    {n ? <small>{n} {icon === "shield" ? "glass" : icon ? (n === 1 ? "cover" : "covers") : n === 1 ? "item" : "items"}</small> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </form>
    </section>
  );
}

export function AccessoriesPage() {
  useTitle("Accessories");
  const data = useShop();
  const [q, setQ] = useState("");
  const query = useDeferredValue(q);
  const found = useMemo(() => (data && query.trim() ? searchItems(data, query) : null), [data, query]);
  if (!data)
    return (
      <div className="page wrap">
        <h1>Accessories</h1>
        <Ghosts />
      </div>
    );
  const cat = (id: string) => data.categories.find((c) => c.id === id);
  return (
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
          <div className="cats">
            {data.categories.map((c) => (
              <CategoryTile key={c.id} category={c} items={data.items} />
            ))}
          </div>
        )}
      </div>
  );
}

/** Items shown per type before "See all". */
const SHELF = 4;

export function CategoryPage() {
  const data = useShop();
  const { id } = useParams();
  const f = useFilters();
  const type = f.get("type");
  const brand = f.get("brand");
  const sort = f.get("sort");
  const [q, setQ] = useState("");
  const query = useDeferredValue(q);
  const [model, setModel] = useState(readMyModel);
  const category = data?.categories.find((c) => c.id === id);
  const l = category ? look(category) : null;
  useTitle(l?.label ?? "Accessories");
  useEffect(() => setQ(""), [id]);

  const all = useMemo(() => (data?.items ?? []).filter((i) => i.categoryId === id), [data, id]);
  const forPhones = needsModel(l?.icon);
  const rows = useMemo(() => {
    const list = all.filter(
      (i) => (!type || shelfOf(i, category) === type) && (!brand || i.brand === brand) && matchesElasticFields([i.name, i.type, i.brand, i.color, ...i.fits], query),
    );
    if (sort === "low") return [...list].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
    if (sort === "high") return [...list].sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
    if (sort === "new") return [...list].sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    return list;
  }, [all, category, type, brand, query, sort]);

  if (!data) return <div className="page wrap"><Ghosts /></div>;
  if (!category || !l)
    return (
      <Empty title="Nothing here right now" text="This category is empty. See the rest of the accessories.">
        <Link to="/accessories" className="btn">
          All accessories
        </Link>
      </Empty>
    );

  const mine = forPhones && model ? parseModel(model) : null;
  const of = (kind: Fit) => rows.filter((i) => fitOf(i, mine!) === kind);
  const matches: Array<[string, string, Item[]]> = mine
    ? [
        [`For your ${model}`, "", of("model")],
        [mine.brand ? `For ${mine.brand} phones` : "", mine.key ? `Send an enquiry and we'll confirm it fits ${model}.` : "", of("brand")],
        ["Ask if these fit", `Send an enquiry and we'll check for ${model}.`, of("ask")],
      ]
    : [];
  const shown = mine ? matches[0][2].length + matches[1][2].length : rows.length;
  const card = (i: Item) => (
    <ItemCard key={i.id} item={i} category={category} note={mine?.key && fitOf(i, mine) === "model" ? `Fits ${model}` : undefined} />
  );
  // Grouped by type until the customer searches or picks one.
  const shelves = type || query.trim() || sort ? [] : tally(rows, (i) => shelfOf(i, category));
  const key = `${id}|${type}|${brand}|${query}|${sort}|${model}`;
  return (
    <div className="page wrap">
      <BackLink to="/accessories">All accessories</BackLink>
      {forPhones ? (
        <ModelFinder
          key={id}
          title={l.label}
          icon={l.icon}
          items={all}
          value={model}
          onChange={(v) => {
            setModel(v);
            saveMyModel(v);
            f.set("type", "");
          }}
        />
      ) : (
        <>
          <header className="cathead" style={{ "--tone": l.tint } as React.CSSProperties}>
            <div>
              <h1>{l.label}</h1>
              <p>{l.hint || `${all.length} to choose from`}</p>
            </div>
            <CategoryPhoto icon={l.icon} />
          </header>
          <SearchBox value={q} onChange={setQ} placeholder={`Search ${l.label.toLowerCase()}`} />
          <Chips label="Brand" options={tally(all, (i) => i.brand)} value={brand} onChange={(v) => f.set("brand", v)} all="All brands" />
          <Chips label="Type" options={tally(all, (i) => shelfOf(i, category))} value={type} onChange={(v) => f.set("type", v)} all="All types" />
        </>
      )}
      <div className="count">
        <span aria-live="polite">
          {shown ? `${shown} ${shown === 1 ? "item" : "items"}` : ""}
        </span>
        {forPhones && type ? (
          <button type="button" className="picked" onClick={() => f.set("type", "")} aria-label={`Stop showing only ${type}`}>
            {type} <X />
          </button>
        ) : null}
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
      {mine ? (
        <>
          {!shown ? (
            <div className="nofit">
              <strong>No {l.label.toLowerCase()} saved for {model}</strong>
              <p>Ask us. We may have it in the shop.</p>
              <Enquire shop={data.shop} need={`${l.label.toLowerCase()} for ${model}`}>
                Ask on WhatsApp
              </Enquire>
            </div>
          ) : null}
          {matches.map(([title, note, list]) =>
            list.length ? (
              <section key={title} className="group shelf">
                <h2>{title}</h2>
                {note ? <p className="note">{note}</p> : null}
                <Grid rows={list} resetKey={key} render={card} />
              </section>
            ) : null,
          )}
        </>
      ) : shelves.length > 1 ? (
        shelves.map(([name, count]) => (
          <section key={name} className="group shelf">
            <header className="block-head">
              <h2>{name}</h2>
              {count > SHELF ? (
                <button type="button" className="more" onClick={() => f.set("type", name)}>
                  See all {count}
                </button>
              ) : null}
            </header>
            <div className="grid">
              {rows
                .filter((i) => shelfOf(i, category) === name)
                .slice(0, SHELF)
                .map(card)}
            </div>
          </section>
        ))
      ) : rows.length ? (
        <Grid rows={rows} resetKey={key} render={card} />
      ) : (
        <Empty title="No match in the shop" text="Tell us what you need and we'll check for you.">
          <Enquire shop={data.shop}>Ask on WhatsApp</Enquire>
        </Empty>
      )}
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
  // Always the retail page, so a wholesale link is not passed on by mistake.
  const url = publicUrl(useLocation().pathname);
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title, url });
      else {
        await navigator.clipboard.writeText(url);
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
  const category = item && data.categories.find((c) => c.id === item.categoryId);
  const model = category && needsModel(look(category).icon) ? readMyModel() : "";
  const product: Product = phone ? { kind: "m", phone } : { kind: "a", item: item! };
  const entry = entryOf(product);
  const qty = useBag().cart.find((e) => same(e, entry))?.qty ?? 1;
  if (soldOut)
    return (
      <div className="buy" ref={glass}>
        <a className="round" href={`tel:+91${data.shop.phone}`} aria-label="Call the shop">
          <PhoneIcon />
        </a>
        <Enquire shop={data.shop} phone={phone} item={item}>
          Ask for one like this
        </Enquire>
      </div>
    );
  return (
    <div className="buy" ref={glass}>
      <a className="round is-wa" href={enquiryUrl(data.shop, { phone, item, model })} target="_blank" rel="noreferrer" aria-label="Ask about this on WhatsApp">
        <WhatsApp />
      </a>
      <CartButton product={product} single={phone?.lastOne} className="btn is-soft" />
      <Link to={`/checkout?buy=${entry.kind}:${entry.id}&qty=${phone?.lastOne ? 1 : qty}`} viewTransition className="btn">
        Buy now
      </Link>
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
  const model = parseModel(phone.brand === "Apple" ? `iPhone ${phone.name}` : phone.name);
  const fitting = (kind: Fit) => data.items.filter((i) => i.fits.length && fitOf(i, model) === kind);
  const extras = [...fitting("model"), ...fitting("brand")].slice(0, 10);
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
            <span className="acts">
              {soldOut ? null : <SaveButton product={{ kind: "m", phone }} className="round heart" />}
              <ShareButton title={phone.name} />
            </span>
          </div>
          <p className="spec">{phoneSpecs(phone).join(" · ")}</p>
          <p className={soldOut ? "stock is-out" : "stock"}>
            {soldOut ? "Sold" : isNew ? (phone.lastOne ? "In the shop now, last one" : "In the shop now") : "In the shop now, only this one"}
          </p>
          <p className="ask">
            {soldOut ? "This one is gone. Ask us for one like it." : "Order it or ask on WhatsApp. We’ll call you with today’s price."}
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
        <Rail title={`For ${phone.name}`} to="/accessories" more="All accessories">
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
    ["Type", shelfOf(item, category)],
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
            <span className="acts">
              <SaveButton product={{ kind: "a", item }} className="round heart" />
              <ShareButton title={item.name} />
            </span>
          </div>
          <Price value={item.price} big />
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
