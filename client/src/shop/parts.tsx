import { useEffect, useState, type ReactNode } from "react";
import { backdropOf } from "./colors";
import { photoUrl, type ShopPhone } from "./data";
import { glassArt } from "./glassArt";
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

function GlassArt({ phone }: { phone: ShopPhone }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let alive = true;
    void glassArt(phone).then((next) => alive && setSrc(next));
    return () => {
      alive = false;
    };
  }, [phone]);
  return (
    <>
      {src ? <img src={src} alt="" className="sx-art" draggable={false} /> : null}
      <span className="sx-sweep" aria-hidden />
    </>
  );
}

/** The phone's photo, or its fluted-glass teaser until it has one. */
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
        <GlassArt phone={phone} />
      )}
      {children}
    </span>
  );
}
