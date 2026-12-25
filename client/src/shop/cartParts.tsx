import { useState, type ReactNode } from "react";
import { Check, Heart, Minus, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { MAX_QTY, entryOf, same, setQty, toggleSaved, useBag, type Product } from "./cart";

const nameOf = (p: Product) => (p.kind === "m" ? p.phone.name : p.item.name);

export function SaveButton({ product, className = "save" }: { product: Product; className?: string }) {
  const entry = entryOf(product);
  const on = useBag().saved.some((e) => same(e, entry));
  return (
    <button type="button" className={className} aria-pressed={on} aria-label={`Save ${nameOf(product)} to favourites`} onClick={() => toggleSaved(entry)}>
      <Heart />
    </button>
  );
}

/** − 1 +, or type the number. */
export function Stepper({ name, qty, single, onChange }: { name: string; qty: number; single?: boolean; onChange: (qty: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <span className="stepper" role="group" aria-label={`Quantity of ${name}`}>
      <button type="button" aria-label={qty > 1 ? "One less" : "Remove"} onClick={() => onChange(qty - 1)}>
        {qty > 1 ? <Minus /> : <Trash2 />}
      </button>
      {single ? (
        <b>1</b>
      ) : (
        <input
          inputMode="numeric"
          aria-label="Quantity"
          value={typed ?? qty}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "").slice(0, 4);
            setTyped(v);
            if (Number(v)) onChange(Number(v));
          }}
          onBlur={() => setTyped(null)}
        />
      )}
      <button type="button" aria-label="One more" disabled={single || qty >= MAX_QTY} onClick={() => onChange(qty + 1)}>
        <Plus />
      </button>
    </span>
  );
}

export function CartButton({ product, single, className }: { product: Product; single?: boolean; className: string }) {
  const entry = entryOf(product);
  const qty = useBag().cart.find((e) => same(e, entry))?.qty;
  if (qty) return <Stepper name={nameOf(product)} qty={single ? 1 : qty} single={single} onChange={(n) => setQty(entry, n)} />;
  return (
    <button type="button" className={className} aria-label={`Add ${nameOf(product)} to cart`} onClick={() => setQty(entry, 1)}>
      <ShoppingCart /> Add to cart
    </button>
  );
}

/**
 * A product card: the link, with its own heart and cart button beside it.
 * Once in the cart, − 1 + floats over the photo so the card keeps its size.
 */
export function ProductCard({ product, single, children }: { product: Product; single?: boolean; children: ReactNode }) {
  const entry = entryOf(product);
  const qty = useBag().cart.find((e) => same(e, entry))?.qty;
  const name = nameOf(product);
  return (
    <article className="card is-product">
      {children}
      <SaveButton product={product} />
      {qty ? (
        <>
          <div className="card-step">
            <Stepper name={name} qty={single ? 1 : qty} single={single} onChange={(n) => setQty(entry, n)} />
          </div>
          <button type="button" className="add is-in" aria-label={`Take ${name} out of the cart`} title="In your cart. Tap to remove" onClick={() => setQty(entry, 0)}>
            <Check />
          </button>
        </>
      ) : (
        <button type="button" className="add" aria-label={`Add ${name} to cart`} title="Add to cart" onClick={() => setQty(entry, 1)}>
          <ShoppingCart />
        </button>
      )}
    </article>
  );
}
