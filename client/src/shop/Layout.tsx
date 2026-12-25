import { useEffect } from "react";
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useMatch, useSearchParams } from "react-router-dom";
import { ArrowLeft, Headphones, House, MapPin, Phone as PhoneIcon, Search, Smartphone } from "lucide-react";
import { look, loadCatalog, mapsUrl, tally, useCatalog, type Catalog } from "./data";
import { Empty, Enquire, Instagram } from "./parts";
import { useGlass } from "./useGlass";

export type Area = "mobiles" | "accessories" | "both";

/** Which half of the shop the customer is in; the bottom bar and footer follow it. */
function useArea(): Area {
  const { pathname } = useLocation();
  if (/^\/(mobiles|m)(\/|$)/.test(pathname)) return "mobiles";
  if (/^\/(accessories|a)(\/|$)/.test(pathname)) return "accessories";
  return "both";
}

export function Wordmark() {
  return (
    <span className="mark">
      babu mobile<sup>NX</sup>
    </span>
  );
}

export function Layout() {
  const { data, failed } = useCatalog();
  const area = useArea();
  const { pathname } = useLocation();
  const home = pathname === "/";
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", home ? "#052a2d" : "#eef4f2");
  }, [home]);
  return (
    <>
      <a href="#main" className="skip">
        Skip to products
      </a>
      <header className={home ? "top is-home" : "top"}>
        <div className="wrap">
          <Link to="/" viewTransition aria-label="Babu Mobile NX, home">
            <Wordmark />
          </Link>
          <nav aria-label="Main">
            <NavLink to="/mobiles" viewTransition>
              Mobiles
            </NavLink>
            <NavLink to="/accessories" viewTransition>
              Accessories
            </NavLink>
          </nav>
          <Link to="/search" viewTransition className="round" aria-label="Search">
            <Search />
          </Link>
        </div>
      </header>
      <main id="main" data-area={area}>
        {data ? (
          <Outlet context={data} />
        ) : failed ? (
          <Empty title="The shop didn't load" text="Check your internet and try again.">
            <button type="button" className="btn" onClick={() => void loadCatalog()}>
              Try again
            </button>
          </Empty>
        ) : (
          <Outlet context={null} />
        )}
      </main>
      {data ? <Footer data={data} area={area} /> : null}
      <Dock data={data} area={area} />
      <ScrollRestoration getKey={(l) => (l.pathname === "/" ? "home" : l.key)} />
    </>
  );
}

/** Floating glass bar. Its top row changes: brands on Mobiles, categories on Accessories. */
function Dock({ data, area }: { data: Catalog | null; area: Area }) {
  const glass = useGlass<HTMLElement>(16, 5);
  const [params] = useSearchParams();
  const brand = params.get("brand") ?? "";
  const type = params.get("type") ?? "";
  const listing = useMatch("/mobiles");
  const category = useMatch("/accessories/:id")?.params.id;
  const product = /^\/[ma]\//.test(useLocation().pathname);
  const brands =
    data && listing ? tally(data.phones.filter((p) => !type || p.condition === type), (p) => p.brand).map(([b]) => b) : [];
  const brandLink = (b: string) => {
    const next = new URLSearchParams(params);
    if (b) next.set("brand", b);
    else next.delete("brand");
    return `/mobiles?${next}`;
  };
  // A product page has its own enquiry bar in this spot.
  useEffect(() => {
    const row = glass.current?.querySelector(".dock-row");
    const on = row?.querySelector<HTMLElement>("[aria-current]");
    if (row && on) row.scrollTo({ left: on.offsetLeft - row.clientWidth / 2 + on.offsetWidth / 2, behavior: "smooth" });
  }, [glass, brand, category, data]);
  if (product) return null;
  return (
    <nav className="dock" aria-label="Shop" ref={glass}>
      {brands.length > 1 ? (
        <div className="dock-row is-brands" key="m">
          {["", ...brands].map((b) => (
            <Link key={b} to={brandLink(b)} replace preventScrollReset aria-current={brand === b ? "true" : undefined}>
              {b || "All brands"}
            </Link>
          ))}
        </div>
      ) : null}
      {area === "accessories" && data ? (
        <div className="dock-row" key="a">
          <Link to="/accessories" viewTransition aria-current={!category ? "true" : undefined}>
            All
          </Link>
          {data.categories.map((c) => (
            <Link key={c.id} to={`/accessories/${c.id}`} viewTransition aria-current={category === c.id ? "true" : undefined}>
              {look(c).label}
            </Link>
          ))}
        </div>
      ) : null}
      <div className="dock-main">
        <NavLink to="/" end viewTransition>
          <House /> Home
        </NavLink>
        <NavLink to="/mobiles" viewTransition>
          <Smartphone /> Mobiles
        </NavLink>
        <NavLink to="/accessories" viewTransition>
          <Headphones /> Accessories
        </NavLink>
        <NavLink to="/search" viewTransition>
          <Search /> Search
        </NavLink>
      </div>
    </nav>
  );
}

function Footer({ data, area }: { data: Catalog; area: Area }) {
  const { shop } = data;
  const brands = tally(data.phones, (p) => p.brand).filter(([b]) => b !== "Other").slice(0, 10);
  const phones = (
    <nav aria-label="Mobiles" key="m">
      <h3>Mobiles</h3>
      <Link to="/mobiles?type=new">New phones</Link>
      <Link to="/mobiles?type=old">Old phones</Link>
      {brands.map(([b]) => (
        <Link key={b} to={`/mobiles?brand=${encodeURIComponent(b)}`}>
          {b}
        </Link>
      ))}
    </nav>
  );
  const extras = (
    <nav aria-label="Accessories" key="a">
      <h3>Accessories</h3>
      {data.categories.map((c) => (
        <Link key={c.id} to={`/accessories/${c.id}`}>
          {look(c).label}
        </Link>
      ))}
    </nav>
  );
  const across =
    area === "mobiles" ? (
      <Link to="/accessories" className="foot-cross">
        <Headphones /> <span>Need a cover or charger too?</span> <b>See accessories</b>
      </Link>
    ) : area === "accessories" ? (
      <Link to="/mobiles" className="foot-cross">
        <Smartphone /> <span>Looking for a phone?</span> <b>See mobiles</b>
      </Link>
    ) : null;
  return (
    <footer className="foot">
      <div className="wrap">
        {across}
        <div className="foot-cols">
          {area === "mobiles" ? phones : area === "accessories" ? extras : [phones, extras]}
          <address>
            <h3>The shop</h3>
            <a href={mapsUrl(shop)} target="_blank" rel="noreferrer">
              <MapPin /> {shop.address}
            </a>
            <a href={`tel:+91${shop.phone}`}>
              <PhoneIcon /> +91 {shop.phone.slice(0, 5)} {shop.phone.slice(5)}
            </a>
            <a href={`https://instagram.com/${shop.instagram}`} target="_blank" rel="noreferrer">
              <Instagram /> {shop.instagram}
            </a>
            <Enquire shop={shop} className="foot-wa">
              WhatsApp us
            </Enquire>
            {shop.gstin ? <small>GSTIN {shop.gstin}</small> : null}
          </address>
        </div>
      </div>
      <p className="foot-mark" aria-hidden>
        babu mobile
      </p>
    </footer>
  );
}

export function BackLink({ to, children }: { to: string; children: string }) {
  return (
    <Link to={to} viewTransition className="back">
      <ArrowLeft /> {children}
    </Link>
  );
}
