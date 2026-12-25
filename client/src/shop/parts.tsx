import { useState, type ReactNode } from "react";
import { backdropOf, satinOf } from "./colors";
import { photoUrl, type ShopPhone } from "./data";
import { MARKS } from "./marks";

export function Mark({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden>
      <path d={MARKS[name]} />
    </svg>
  );
}

/** The shop's own sign: a phone with the sun coming up in it. */
export function ShopMark({ size = 30 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden>
      <rect x="7.5" y="2.5" width="17" height="27" rx="4.6" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M11 19.6a5 5 0 0 1 10 0z" fill="#ff6a5c" />
      <path d="M16 9.2v2.6M10.9 11.7l1.6 1.9M21.1 11.7l-1.6 1.9" stroke="#ff6a5c" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M10.6 22.4h10.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** Holds the place of a photo: satin in the phone's colour, like a phone not yet unveiled. */
function Soon({ phone }: { phone: ShopPhone }) {
  const satin = satinOf(phone.color);
  return (
    <span className="sx-soon" data-dark={satin.dark || undefined}>
      <span className="sx-satin" style={{ backgroundColor: satin.color }} />
      {MARKS[phone.brand] ? <Mark name={phone.brand} /> : <ShopMark />}
      <span className="sx-soon-words">
        Photo
        <br />
        coming soon
      </span>
    </span>
  );
}

/** The phone's photo, or satin and "coming soon" until it has one. */
export function Picture({ phone, children }: { phone: ShopPhone; children?: ReactNode }) {
  const cover = phone.photos[0];
  const [ready, setReady] = useState(false);
  return (
    <span className="sx-picture" data-picture={phone.id} style={{ background: backdropOf(phone.color) }}>
      {cover ? (
        <img
          src={photoUrl(cover, "card")}
          alt={`${phone.name}, ${phone.color}`}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="sx-photo"
          data-ready={ready || undefined}
          onLoad={() => setReady(true)}
          ref={(img) => {
            if (img?.complete && img.naturalWidth && !ready) setReady(true);
          }}
        />
      ) : (
        <Soon phone={phone} />
      )}
      {children}
    </span>
  );
}
