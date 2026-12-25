import { useEffect, useRef, useState } from "react";
import { ArrowLeft, MapPin, Share2 } from "lucide-react";
import { backdropOf } from "./colors";
import {
  askLink, conditionLabel, enquiryLink, fetchPhone, mapLink, phoneUrl, photoUrl, specLine,
  type ShopInfo, type ShopPhone,
} from "./data";
import { Mark, Picture } from "./parts";
import { PhoneCard } from "./PhoneCard";
import { MEDIA_NAME } from "./route";

type Found = { phone: ShopPhone; sold: boolean };

export function PhoneDetail({
  id,
  phones,
  shop,
  onOpen,
  onClose,
}: {
  id: string;
  phones: ShopPhone[];
  shop: ShopInfo;
  onOpen: (id: string, picture?: HTMLElement | null) => void;
  onClose: () => void;
}) {
  const listed = phones.find((phone) => phone.id === id);
  const [looked, setLooked] = useState<{ id: string; found: Found | null } | null>(null);
  const page = useRef<HTMLDivElement>(null);

  // An old link: the phone may be sold, or listed under another unit's id.
  useEffect(() => {
    if (listed) return;
    let alive = true;
    fetchPhone(id)
      .then((found) => alive && setLooked({ id, found }))
      .catch(() => alive && setLooked({ id, found: null }));
    return () => {
      alive = false;
    };
  }, [id, listed]);

  const found: Found | null = listed
    ? { phone: listed, sold: false }
    : looked?.id === id
      ? looked.found
      : null;
  const phone = found?.phone;

  useEffect(() => {
    page.current?.scrollTo(0, 0);
    page.current?.focus({ preventScroll: true });
  }, [id]);

  useEffect(() => {
    const before = document.title;
    if (phone) document.title = `${phone.name} · ${shop.name}`;
    return () => {
      document.title = before;
    };
  }, [phone, shop.name]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.documentElement.classList.add("sx-locked");
    return () => {
      window.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("sx-locked");
    };
  }, [onClose]);

  if (!phone) {
    return (
      <div className="sx-detail" ref={page} tabIndex={-1}>
        <button type="button" className="sx-round sx-glass sx-back" onClick={onClose} aria-label="Back to all phones">
          <ArrowLeft size={21} />
        </button>
        {looked?.id === id ? (
          <div className="sx-gone">
            <h1>We could not find this phone.</h1>
            <button type="button" className="sx-cta" onClick={onClose}>
              See all phones
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  const similar = [
    ...phones.filter((other) => other.brand === phone.brand),
    ...phones.filter((other) => other.brand !== phone.brand),
  ]
    .filter((other) => other.id !== phone.id)
    .slice(0, 4);

  const facts: Array<[string, string]> = [
    ["Condition", conditionLabel(phone)],
    ["RAM", phone.ram],
    ["Storage", phone.storage],
    ["Colour", phone.color],
    ["Comes with", phone.includes.join(", ")],
  ];

  async function share() {
    const link = phoneUrl(phone!);
    if (navigator.share) {
      await navigator.share({ title: phone!.name, text: specLine(phone!), url: link }).catch(() => undefined);
      return;
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(`${phone!.name}\n${link}`)}`, "_blank", "noopener");
  }

  const enquire = (
    <a
      className="sx-enquire"
      href={found?.sold ? askLink(shop, [phone.name, specLine(phone)].join(", ")) : enquiryLink(shop, phone)}
      target="_blank"
      rel="noreferrer"
    >
      <Mark name="WhatsApp" size={23} />
      {found?.sold ? "Ask for one like this" : "Send enquiry"}
    </a>
  );

  return (
    <div className="sx-detail" ref={page} tabIndex={-1} role="dialog" aria-modal="true" aria-label={phone.name}>
      <button type="button" className="sx-round sx-glass sx-back" onClick={onClose} aria-label="Back to all phones">
        <ArrowLeft size={21} />
      </button>
      <button type="button" className="sx-round sx-glass sx-share" onClick={() => void share()} aria-label="Share this phone">
        <Share2 size={19} />
      </button>

      <div className="sx-detail-grid">
        <div className="sx-gallery-wrap" style={{ viewTransitionName: MEDIA_NAME }}>
          {phone.photos.length ? (
            <Gallery key={phone.id} phone={phone} />
          ) : (
            <Picture key={phone.id} phone={phone}>
              <span className="sx-visit">
                <b>Photo coming soon</b>
                <span>Visit our shop to see it live.</span>
                <a className="sx-glass" href={mapLink(shop)} target="_blank" rel="noreferrer">
                  <MapPin size={17} /> Directions
                </a>
              </span>
            </Picture>
          )}
        </div>

        <div className="sx-info">
          <p className="sx-brandline">{phone.brand === "Other" ? conditionLabel(phone) : phone.brand}</p>
          <h1>{phone.name}</h1>
          <dl>
            {facts.map(([label, value]) =>
              value ? (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ) : null,
            )}
          </dl>
          <p className="sx-here">
            {found?.sold ? "This phone is sold." : "In our shop right now. Come and hold it before you buy."}
          </p>
          <a className="sx-addr" href={mapLink(shop)} target="_blank" rel="noreferrer">
            <MapPin size={18} />
            <span>{shop.address}</span>
          </a>
          {/* Wide screens have it here; phones have the bar at the bottom. */}
          <div className="sx-enquire-wide">{enquire}</div>
        </div>
      </div>

      {similar.length ? (
        <div className="sx-similar">
          <h2>More phones here</h2>
          <ul className="sx-grid">
            {similar.map((other, i) => (
              <PhoneCard key={other.id} phone={other} shop={shop} order={i} onOpen={(next) => onOpen(next)} />
            ))}
          </ul>
        </div>
      ) : null}

      <div className="sx-buybar">
        {enquire}
      </div>
    </div>
  );
}

function Gallery({ phone }: { phone: ShopPhone }) {
  const [at, setAt] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const many = phone.photos.length > 1;
  return (
    <div className="sx-gallery" style={{ background: backdropOf(phone.color) }}>
      <div
        className="sx-strip"
        ref={strip}
        onScroll={(event) => {
          const el = event.currentTarget;
          setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
      >
        {phone.photos.map((photo, i) => (
          <span key={photo} className="sx-frame">
            {/* The card's copy shows at once, under the sharp one. */}
            <img src={photoUrl(photo, "card")} alt="" aria-hidden />
            <img src={photoUrl(photo, "full")} alt={`${phone.name}, photo ${i + 1}`} loading={i ? "lazy" : "eager"} />
          </span>
        ))}
      </div>
      {many ? (
        <div className="sx-dots">
          {phone.photos.map((photo, i) => (
            <button
              key={photo}
              type="button"
              aria-label={`Photo ${i + 1}`}
              aria-current={i === at}
              onClick={() =>
                strip.current?.scrollTo({ left: i * strip.current.clientWidth, behavior: "smooth" })
              }
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
