import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { BadgeCheck, Check, MapPin, Phone as PhoneIcon, ShieldCheck, Store } from "lucide-react";
import { BackLink } from "./Layout";
import { cleanPhone, dropMissing, emptyCart, OrderError, placeOrder, readContact, setQty, totalOf, useBag, useLines, type Entry, type Line, type Placed } from "./cart";
import { Stepper } from "./cartParts";
import { WHOLESALE, mapsUrl, rupees, shortSpecs, type Catalog, type Shop } from "./data";
import { Empty, ItemCard, ItemStage, PhoneCard, PhoneStage, WhatsApp } from "./parts";

const useShop = () => useOutletContext<Catalog | null>();
function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · Babu Mobile NX`;
  }, [title]);
}
const prettyPhone = (p: string) => `+91 ${p.slice(0, 5)} ${p.slice(5)}`;

/** Says once that something was sold, then forgets it. */
function Gone({ gone, list }: { gone: Entry[]; list: "cart" | "saved" }) {
  if (!gone.length) return null;
  return (
    <p className="note" role="status">
      {gone.length === 1 ? "One item was sold and is not here any more." : `${gone.length} items were sold and are not here any more.`}
      <button type="button" onClick={() => dropMissing(list, gone)}>
        OK
      </button>
    </p>
  );
}

function LineRow({ line, data, onQty }: { line: Line; data: Catalog; onQty: (qty: number) => void }) {
  const p = line.product;
  const to = `/${line.kind}/${line.id}`;
  return (
    <li className="line">
      <Link to={to} viewTransition tabIndex={-1} aria-hidden>
        {p.kind === "m" ? <PhoneStage phone={p.phone} /> : <ItemStage item={p.item} category={data.categories.find((c) => c.id === p.item.categoryId)} />}
      </Link>
      <div>
        <Link to={to} viewTransition>
          <strong>{line.name}</strong>
        </Link>
        <small>
          {p.kind === "m" ? [p.phone.condition === "new" ? "New" : "Old", shortSpecs(p.phone)].filter(Boolean).join(" · ") : line.price ? `${rupees(line.price)}${WHOLESALE ? " per piece" : " each"}` : ""}
        </small>
        <span className="line-foot">
          <Stepper name={line.name} qty={line.qty} single={line.single} onChange={onQty} />
          <b>{line.price ? rupees(line.price * line.qty) : "On call"}</b>
        </span>
      </div>
    </li>
  );
}

function Total({ lines }: { lines: Line[] }) {
  const total = totalOf(lines);
  const ask = lines.some((l) => l.price === null);
  return (
    <div className="total">
      <span>
        Total
        {ask ? <small>{total ? "Plus items we price on the call" : "We tell you the price on the call"}</small> : null}
      </span>
      <b>{total ? rupees(total) : "On call"}</b>
    </div>
  );
}

function Promise({ shop }: { shop: Shop }) {
  return (
    <ul className="promise">
      <li>
        <ShieldCheck /> <span><strong>No payment now</strong> You don’t pay anything on this website.</span>
      </li>
      <li>
        <PhoneIcon /> <span><strong>A real person calls you</strong> From the shop, on +91 {shop.phone.slice(0, 5)} {shop.phone.slice(5)}.</span>
      </li>
      <li>
        <Store /> <span><strong>A shop you can visit</strong> {shop.address}{shop.gstin ? <em>GSTIN {shop.gstin}</em> : null}</span>
      </li>
    </ul>
  );
}

export function SavedPage() {
  useTitle("Favourites");
  const data = useShop();
  const { saved } = useBag();
  const { lines, gone } = useLines(data, saved);
  if (data && !saved.length)
    return (
      <Empty title="No favourites yet" text="Tap the heart on anything you like and it stays here.">
        <Link to="/accessories" className="btn">
          See accessories
        </Link>
      </Empty>
    );
  return (
    <div className="page wrap">
      <h1>Favourites</h1>
      <Gone gone={gone} list="saved" />
      <div className="grid saved">
        {data
          ? lines.map((l) =>
              l.product.kind === "m" ? (
                <PhoneCard key={l.id} phone={l.product.phone} tag />
              ) : (
                <ItemCard key={l.id} item={l.product.item} category={data.categories.find((c) => l.product.kind === "a" && c.id === l.product.item.categoryId)} />
              ),
            )
          : null}
      </div>
    </div>
  );
}

export function CartPage() {
  useTitle("Cart");
  const data = useShop();
  const { cart } = useBag();
  const { lines, gone } = useLines(data, cart);
  if (data && !cart.length)
    return (
      <Empty title="Your cart is empty" text="Add covers, glass, chargers or a mobile and order in a minute.">
        <Link to="/accessories" className="btn">
          See accessories
        </Link>
        <Link to="/saved" className="textlink">
          Open favourites
        </Link>
      </Empty>
    );
  return (
    <div className="page wrap order">
      <h1>Your cart</h1>
      <div className="order-main">
        <Gone gone={gone} list="cart" />
        {data ? (
          <ul className="lines">
            {lines.map((l) => (
              <LineRow key={l.kind + l.id} line={l} data={data} onQty={(n) => setQty(l, n)} />
            ))}
          </ul>
        ) : null}
      </div>
      {data && lines.length ? (
        <aside className="slip">
          <Total lines={lines} />
          <Link to="/checkout" viewTransition className="btn">
            Buy now
          </Link>
          <Promise shop={data.shop} />
        </aside>
      ) : null}
    </div>
  );
}

const FIELDS = [
  { key: "name", label: "Your name", auto: "name", hint: "Enter your name" },
  { key: "phone", label: "Mobile number", auto: "tel-national", hint: "Enter a 10-digit mobile number" },
  { key: "address", label: "Full address", auto: "street-address", hint: "Enter your full address with area and city" },
] as const;
type FieldKey = (typeof FIELDS)[number]["key"];

/** The whole cart, or just one product when they came from its Buy now. */
export function CheckoutPage() {
  useTitle("Checkout");
  const data = useShop();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const only = params.get("buy");
  const { cart } = useBag();
  const [one, setOne] = useState<Entry[]>(() => {
    const m = only?.match(/^([ma]):(.+)$/);
    return m ? [{ kind: m[1] as "m" | "a", id: m[2], qty: Math.max(1, Number(params.get("qty")) || 1) }] : [];
  });
  const { lines, gone } = useLines(data, only ? one : cart);
  const [form, setForm] = useState(readContact);
  const [wrong, setWrong] = useState<Partial<Record<FieldKey, string>>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  const done = useRef(false);

  if (!data) return <div className="page wrap" />;
  if (!lines.length && !done.current)
    return (
      <Empty title={gone.length ? "This was just sold" : "Nothing to order yet"} text="Pick something from the shop first.">
        <Link to="/accessories" className="btn">
          See accessories
        </Link>
      </Empty>
    );

  const check = () => {
    const bad: typeof wrong = {};
    if (form.name.trim().length < 2) bad.name = FIELDS[0].hint;
    if (!/^[6-9]\d{9}$/.test(cleanPhone(form.phone))) bad.phone = FIELDS[1].hint;
    if (form.address.trim().length < 8) bad.address = FIELDS[2].hint;
    return bad;
  };
  const focus = (key?: string) => key && box.current?.querySelector<HTMLElement>(`[name="${key}"]`)?.focus();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const bad = check();
    setWrong(bad);
    setError("");
    const first = Object.keys(bad)[0];
    if (first) return focus(first);
    setBusy(true);
    try {
      const placed = await placeOrder(form, lines);
      done.current = true;
      navigate("/placed", { replace: true, state: placed, viewTransition: true });
      if (!only) emptyCart();
    } catch (err) {
      const field = err instanceof OrderError ? FIELDS.find((f) => f.key === err.field)?.key : undefined;
      const text = err instanceof Error ? err.message : "Your order wasn't sent. Please try again.";
      if (field) {
        setWrong({ [field]: text });
        focus(field);
      } else setError(text);
      setBusy(false);
    }
  }

  return (
    <div className="page wrap order">
      {only ? <BackLink to={`/${only.replace(":", "/")}`}>Back to product</BackLink> : <BackLink to="/cart">Back to cart</BackLink>}
      <h1>Where should we call you?</h1>
      <form className="order-main" onSubmit={submit} noValidate ref={box}>
        {FIELDS.map(({ key, label, auto }) => (
          <label key={key} className={wrong[key] ? "field is-wrong" : "field"}>
            <span>{label}</span>
            <span className="field-box">
              {key === "phone" ? <i>+91</i> : null}
              {key === "address" ? (
                <textarea name={key} rows={3} maxLength={300} autoComplete={auto} value={form[key]} aria-invalid={Boolean(wrong[key])} aria-describedby={`${key}-e`} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
              ) : (
                <input name={key} type={key === "phone" ? "tel" : "text"} inputMode={key === "phone" ? "numeric" : undefined} maxLength={key === "phone" ? 16 : 80} autoComplete={auto} value={form[key]} aria-invalid={Boolean(wrong[key])} aria-describedby={`${key}-e`} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
              )}
            </span>
            <small id={`${key}-e`}>{wrong[key] ?? ""}</small>
          </label>
        ))}
        <label className="field">
          <span>
            Anything to tell us? <em>Optional</em>
          </span>
          <span className="field-box">
            <input name="note" maxLength={300} autoComplete="off" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </span>
        </label>
        {error ? (
          <p className="note is-bad" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" className="btn is-wide" disabled={busy}>
          {busy ? "Placing your order…" : "Place order"}
        </button>
        <p className="fine">We use your number and address only for this order.</p>
      </form>
      <aside className="slip">
        <h2>Your order</h2>
        <ul className="lines">
          {lines.map((l) => (
            <LineRow
              key={l.kind + l.id}
              line={l}
              data={data}
              onQty={(n) => (only ? setOne((o) => (n > 0 ? [{ ...o[0], qty: n }] : [])) : setQty(l, n))}
            />
          ))}
        </ul>
        <Total lines={lines} />
        <Promise shop={data.shop} />
      </aside>
    </div>
  );
}

export function PlacedPage() {
  useTitle("Order placed");
  const data = useShop();
  const placed = useLocation().state as Placed | null;
  if (!placed?.number) return <Navigate to="/" replace />;
  const text = `Hi Babu Mobile NX, I placed order ${placed.number} on your website.\n${placed.lines.map((l) => `${l.qty} x ${l.name}`).join("\n")}\nName: ${placed.name}`;
  return (
    <div className="page wrap placed">
      <span className="tick" aria-hidden>
        <Check />
      </span>
      <h1>Thank you, {placed.name.split(" ")[0]}</h1>
      <p className="lead">Your order is placed successfully. We will call you if anything is required.</p>
      <section className="receipt">
        <header>
          <span>
            Order number
            <b>{placed.number}</b>
          </span>
          <BadgeCheck />
        </header>
        <ul>
          {placed.lines.map((l, i) => (
            <li key={i}>
              <span>{l.name}</span>
              <b>× {l.qty}</b>
            </li>
          ))}
        </ul>
        <p className="receipt-total">
          <span>Total</span>
          <b>{placed.total ? `${rupees(placed.total)}${placed.ask ? " + on call" : ""}` : "On call"}</b>
        </p>
        <p>
          <PhoneIcon /> {prettyPhone(placed.phone)}
        </p>
        <p>
          <MapPin /> {placed.address}
        </p>
      </section>
      <p className="fine">You haven’t paid anything. Keep the order number if you call us.</p>
      {data ? (
        <div className="placed-do">
          <a className="btn is-wa" href={`https://wa.me/91${data.shop.phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
            <WhatsApp /> Message us
          </a>
          <a className="btn is-soft" href={`tel:+91${data.shop.phone}`}>
            <PhoneIcon /> Call the shop
          </a>
          <a className="btn is-soft" href={mapsUrl(data.shop)} target="_blank" rel="noreferrer">
            <MapPin /> Directions
          </a>
        </div>
      ) : null}
      <Link to="/" viewTransition className="textlink">
        Continue shopping
      </Link>
    </div>
  );
}
