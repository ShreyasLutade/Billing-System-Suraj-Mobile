import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { Check, MapPin, Phone as PhoneIcon } from "lucide-react";
import { BackLink, BackToShopping } from "./Layout";
import { cleanPhone, dropMissing, emptyCart, lookUpPin, OrderError, placeOrder, readContact, setQty, totalOf, useBag, useLines, type Entry, type Line, type PinInfo, type Placed } from "./cart";
import { Stepper } from "./cartParts";
import { WHOLESALE, rupees, shortSpecs, type Catalog } from "./data";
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
      <div className="page wrap">
        <BackToShopping />
        <Empty title="Your cart is empty" text="Add covers, glass, chargers or a mobile and order in a minute.">
          <Link to="/accessories" className="btn">
            See accessories
          </Link>
          <Link to="/saved" className="textlink">
            Open favourites
          </Link>
        </Empty>
      </div>
    );
  return (
    <div className="page wrap order">
      <BackToShopping />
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
        </aside>
      ) : null}
    </div>
  );
}

type Key = "name" | "phone" | "flat" | "pin" | "city" | "area" | "landmark";

function Field({
  name,
  label,
  error,
  hint,
  optional,
  prefix,
  value,
  onChange,
  ...input
}: { name: Key; label: string; error?: string; hint?: string; optional?: boolean; prefix?: string; value: string; onChange: (value: string) => void } & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "onChange" | "value" | "name" | "prefix"
>) {
  return (
    <label className={error ? "field is-wrong" : "field"}>
      <span>
        {label} {optional ? <em>Optional</em> : null}
      </span>
      <span className="field-box">
        {prefix ? <i>{prefix}</i> : null}
        <input {...input} name={name} value={value} aria-invalid={Boolean(error)} aria-describedby={`${name}-e`} onChange={(e) => onChange(e.target.value)} />
      </span>
      {error || hint ? (
        <small id={`${name}-e`} className={error ? "is-error" : undefined}>
          {error || hint}
        </small>
      ) : null}
    </label>
  );
}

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
  const [wrong, setWrong] = useState<Partial<Record<Key, string>>>({});
  const [pin, setPin] = useState<{ pin: string; info: PinInfo | null } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  const done = useRef(false);

  // Six digits typed: fill in the city, and the area when there is only one.
  const code = form.pin;
  useEffect(() => {
    if (code.length !== 6) return;
    const stop = new AbortController();
    lookUpPin(code, stop.signal).then(
      (info) => {
        setPin({ pin: code, info });
        if (!info) return;
        setForm((f) => (f.pin === code ? { ...f, city: info.city, district: info.district, state: info.state, area: f.area || (info.areas.length === 1 ? info.areas[0] : "") } : f));
        setWrong((w) => ({ ...w, pin: undefined, city: undefined }));
      },
      () => undefined, // No connection: they type the city themselves.
    );
    return () => stop.abort();
  }, [code]);

  if (!data) return <div className="page wrap" />;
  if (!lines.length && !done.current)
    return (
      <Empty title={gone.length ? "This was just sold" : "Nothing to order yet"} text="Pick something from the shop first.">
        <Link to="/accessories" className="btn">
          See accessories
        </Link>
      </Empty>
    );

  const set = (key: Key) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (wrong[key]) setWrong({ ...wrong, [key]: undefined });
  };
  const field = (name: Key) => ({ name, value: form[name], error: wrong[name], onChange: set(name) });
  const known = pin?.pin === code ? pin.info : undefined;
  const typed = form.area.trim().toLowerCase();
  const areas = (known?.areas ?? []).filter((a) => a.toLowerCase() !== typed && (!typed || a.toLowerCase().includes(typed)));

  const check = () => {
    const bad: typeof wrong = {};
    if (form.name.trim().length < 2) bad.name = "Enter your name";
    if (!/^[6-9]\d{9}$/.test(cleanPhone(form.phone))) bad.phone = "Enter a 10-digit mobile number";
    if (!form.flat.trim()) bad.flat = "Enter your flat or house number";
    if (!/^[1-9]\d{5}$/.test(code)) bad.pin = "Enter a 6-digit PIN code";
    else if (known === null) bad.pin = "This PIN code doesn't exist";
    if (form.city.trim().length < 2) bad.city = "Enter your city";
    if (form.area.trim().length < 2) bad.area = "Enter your area or street";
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
      const text = err instanceof Error ? err.message : "Your order wasn't sent. Please try again.";
      if (err instanceof OrderError && (err.field === "name" || err.field === "phone")) {
        setWrong({ [err.field]: text });
        focus(err.field);
      } else setError(text);
      setBusy(false);
    }
  }

  return (
    <div className="page wrap order">
      {only ? <BackLink to={`/${only.replace(":", "/")}`}>Back to product</BackLink> : <BackLink to="/cart">Back to cart</BackLink>}
      <h1>Checkout</h1>
      <form id="checkout" className="order-main" onSubmit={submit} noValidate ref={box}>
        <h2>Contact</h2>
        <Field {...field("name")} label="Full name" autoComplete="name" maxLength={80} />
        <Field {...field("phone")} label="Mobile number" prefix="+91" type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={16} />
        <h2>Delivery address</h2>
        <Field {...field("flat")} label="Flat or house no., floor, building" autoComplete="address-line1" maxLength={120} />
        <div className="field-row">
          <Field
            {...field("pin")}
            onChange={(v) => {
              const next = v.replace(/\D/g, "").slice(0, 6);
              setForm((f) => ({ ...f, pin: next, ...(next === f.pin ? {} : { city: "", district: "", state: "" }) }));
              setWrong({ ...wrong, pin: undefined });
            }}
            error={wrong.pin ?? (known === null ? "This PIN code doesn't exist" : undefined)}
            label="PIN code"
            inputMode="numeric"
            autoComplete="postal-code"
          />
          <Field {...field("city")} label="City" hint={form.state} autoComplete="address-level2" maxLength={60} />
        </div>
        <Field {...field("area")} label="Area, street or village" autoComplete="address-line2" maxLength={120} />
        {areas.length ? (
          <div className="areas" role="group" aria-label={`Areas in ${code}`}>
            {areas.slice(0, 6).map((a) => (
              <button key={a} type="button" onClick={() => set("area")(a)}>
                {a}
              </button>
            ))}
          </div>
        ) : null}
        <Field {...field("landmark")} label="Landmark" optional autoComplete="off" maxLength={100} />
      </form>
      <aside className="slip">
        <h2>Order summary</h2>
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
        {error ? (
          <p className="note is-bad" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" form="checkout" className="btn" disabled={busy}>
          {busy ? "Placing your order…" : "Place order"}
        </button>
      </aside>
    </div>
  );
}

/** The product's picture as the shop shows it now; nothing if it has just left the shop. */
function Thumb({ data, kind, id }: { data: Catalog; kind: "m" | "a"; id: string }) {
  const phone = kind === "m" ? data.phones.find((p) => p.id === id) : undefined;
  if (phone) return <PhoneStage phone={phone} />;
  const item = data.items.find((i) => i.id === id);
  return item ? <ItemStage item={item} category={data.categories.find((c) => c.id === item.categoryId)} /> : <span className="stage is-item" />;
}

export function PlacedPage() {
  useTitle("Order placed");
  const data = useShop();
  const placed = useLocation().state as Placed | null;
  if (!placed?.number) return <Navigate to="/" replace />;
  const text = `Hi Babu Mobile NX, I placed order ${placed.number} on your website.\n${placed.lines.map((l) => `${l.qty} x ${l.name}`).join("\n")}\nName: ${placed.name}`;
  const when = new Date(placed.at ?? Date.now()).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const pieces = placed.lines.reduce((n, l) => n + l.qty, 0);
  return (
    <div className="placed">
      <header className="placed-top">
        <span className="seal" aria-hidden>
          <Check />
        </span>
        <h1>Thank you, {placed.name.split(" ")[0]}</h1>
        <p>Your order is placed successfully. We will call you if anything is required.</p>
      </header>
      <article className="ticket" aria-label={`Order ${placed.number}`}>
        <div className="ticket-head">
          <p>
            Order number <b>{placed.number}</b>
          </p>
          <time>{when}</time>
        </div>
        <div className="ticket-tear" aria-hidden />
        <ul>
          {placed.lines.map((l) => (
            <li key={l.kind + l.id}>
              {data ? <Thumb data={data} kind={l.kind} id={l.id} /> : <span className="stage is-item" />}
              <span>
                <strong>{l.name}</strong>
                <small>{l.price ? `${l.qty} × ${rupees(l.price)}` : `Quantity ${l.qty}`}</small>
              </span>
              <b>{l.price ? rupees(l.price * l.qty) : "On call"}</b>
            </li>
          ))}
        </ul>
        <div className="ticket-total">
          <span>
            Total <small>{placed.total && placed.ask ? "Plus items we price on the call" : `${pieces} ${pieces === 1 ? "item" : "items"}`}</small>
          </span>
          <b>{placed.total ? rupees(placed.total) : "On call"}</b>
        </div>
        <address>
          <MapPin />
          <span>
            <strong>{placed.name}</strong>
            {placed.address}
            <em>{prettyPhone(placed.phone)}</em>
          </span>
        </address>
      </article>
      <div className="placed-do">
        <Link to="/" viewTransition className="btn">
          Continue shopping
        </Link>
        {data ? (
          <>
            <a className="btn is-soft" href={`https://wa.me/91${data.shop.phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
              <WhatsApp /> WhatsApp us
            </a>
            <a className="btn is-soft" href={`tel:+91${data.shop.phone}`}>
              <PhoneIcon /> Call the shop
            </a>
          </>
        ) : null}
      </div>
    </div>
  );
}
