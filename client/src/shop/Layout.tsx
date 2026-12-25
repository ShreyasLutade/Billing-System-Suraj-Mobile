import { useEffect } from "react";
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Headphones, Heart, House, MapPin, Phone as PhoneIcon, Search, ShoppingCart, Smartphone } from "lucide-react";
import { useBag } from "./cart";
import { WHOLESALE, loadCatalog, mapsUrl, useCatalog, type Shop } from "./data";
import { Empty, Enquire, Instagram } from "./parts";
import { useGlass } from "./useGlass";

export function Wordmark() {
  return (
    <span className="mark">
      babu mobile<sup>NX</sup>
    </span>
  );
}

/** Where the customer last looked at products, as a place in the browser's history. */
let browsed: number | null = null;
const spot = () => (window.history.state as { idx?: number } | null)?.idx ?? null;

export function Layout() {
  const { data, failed, closed } = useCatalog();
  const { pathname } = useLocation();
  const home = pathname === "/" && !failed;
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", pathname === "/placed" ? getComputedStyle(document.documentElement).getPropertyValue("--deep").trim() : home ? "#e2f2f9" : "#eef4f2");
  }, [home, pathname]);
  useEffect(() => {
    if (!/^\/(cart|checkout|placed)/.test(pathname)) browsed = spot();
  }, [pathname]);
  const { cart, saved } = useBag();
  const glass = useGlass<HTMLDivElement>(14, 10);
  return (
    <>
      <a href="#main" className="skip">
        Skip to products
      </a>
      <header className={home ? "top is-home" : "top"}>
        <div className="bar" ref={glass}>
          <Link to="/" viewTransition aria-label="Babu Mobile NX, home">
            <Wordmark />
            {WHOLESALE ? <em className="ws">Wholesale</em> : null}
          </Link>
          <nav aria-label="Main">
            <NavLink to="/mobiles" viewTransition>
              Mobiles
            </NavLink>
            <NavLink to="/accessories" viewTransition>
              Accessories
            </NavLink>
          </nav>
          <NavLink to="/search" viewTransition className="round" aria-label="Search">
            <Search />
          </NavLink>
          <NavLink to="/saved" viewTransition className="round" aria-label={`Favourites, ${saved.length}`}>
            <Heart />
            {saved.length ? <b key={saved.length}>{saved.length}</b> : null}
          </NavLink>
          <NavLink to="/cart" viewTransition className="round" aria-label={`Cart, ${cart.length}`}>
            <ShoppingCart />
            {cart.length ? <b key={cart.length}>{cart.length}</b> : null}
          </NavLink>
        </div>
      </header>
      <main id="main" className={home ? "is-home" : undefined}>
        {data ? (
          <Outlet context={data} />
        ) : closed ? (
          <Empty title="This wholesale link has changed" text="Ask Babu Mobile NX for the new link.">
            <a href="/shop" className="btn">
              See the retail shop
            </a>
          </Empty>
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
      {data ? <Footer shop={data.shop} /> : null}
      <Dock />
      <ScrollRestoration getKey={(l) => (l.pathname === "/" ? "home" : l.key)} />
    </>
  );
}

/** Floating glass bar: the three places, the same on every page. */
function Dock() {
  const glass = useGlass<HTMLElement>(16, 5);
  // A product page has its own bar here, and checkout and its thank-you page need no menu.
  if (/^\/([ma]\/|checkout|placed)/.test(useLocation().pathname)) return null;
  return (
    <nav className="dock" aria-label="Shop" ref={glass}>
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
      </div>
    </nav>
  );
}

function Footer({ shop }: { shop: Shop }) {
  return (
    <footer className="foot">
      <div className="wrap">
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

/** From the cart to the page they were shopping on, at the same place on it; never back into checkout. */
export function BackToShopping() {
  const go = useNavigate();
  return (
    <button
      type="button"
      className="back"
      onClick={() => {
        const now = spot();
        if (browsed !== null && now !== null && browsed < now) go(browsed - now);
        else go("/", { viewTransition: true });
      }}
    >
      <ArrowLeft /> Back
    </button>
  );
}
