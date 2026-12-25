import { memo, type CSSProperties, type MouseEvent } from "react";
import { askLink, enquiryLink, isJustIn, memoryLabel, specLine, type ShopInfo, type ShopPhone } from "./data";
import { Heart } from "./Heart";
import { Mark, Picture } from "./parts";
import { reveal } from "./reveal";

/** Follow the link inside the site; keep new-tab clicks as they are. */
export function openHere(event: MouseEvent<HTMLElement>, go: (picture: HTMLElement | null) => void) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  go(event.currentTarget.closest("li")?.querySelector<HTMLElement>(".sx-picture") ?? null);
}

export type Open = (id: string, picture?: HTMLElement | null) => void;

export const PhoneCard = memo(function PhoneCard({
  phone,
  shop,
  order,
  sold,
  onOpen,
}: {
  phone: ShopPhone;
  shop: ShopInfo;
  order: number;
  sold?: boolean;
  onOpen: Open;
}) {
  return (
    <li
      ref={reveal}
      className="sx-card sx-rise"
      style={{ "--turn": order % 4 } as CSSProperties}
      data-sold={sold || undefined}
    >
      <div className="sx-media">
        <Picture phone={phone}>
          {sold ? (
            <span className="sx-tag">Sold</span>
          ) : phone.condition === "USED" ? (
            <span className="sx-tag">Second hand</span>
          ) : isJustIn(phone) ? (
            <span className="sx-tag">Just in</span>
          ) : null}
        </Picture>
        <Heart phone={phone} />
        <a
          className="sx-quick"
          href={sold ? askLink(shop, [phone.name, specLine(phone)].join(", ")) : enquiryLink(shop, phone)}
          target="_blank"
          rel="noreferrer"
          aria-label={`Send enquiry for ${phone.name}`}
        >
          <Mark name="WhatsApp" size={20} />
        </a>
      </div>
      {/* This link covers the whole card, under the enquiry button. */}
      <a
        className="sx-name"
        href={`/shop/${phone.id}`}
        onClick={(event) => openHere(event, (picture) => onOpen(phone.id, picture))}
      >
        {phone.name}
      </a>
      <span className="sx-spec">{memoryLabel(phone)}</span>
      <span className="sx-spec">{phone.color}</span>
    </li>
  );
});

/** Wide card for the newest phones. */
export const NewestCard = memo(function NewestCard({ phone, onOpen }: { phone: ShopPhone; onOpen: Open }) {
  return (
    <li>
      <Heart phone={phone} />
      <a
        className="sx-newest"
        href={`/shop/${phone.id}`}
        onClick={(event) => openHere(event, (picture) => onOpen(phone.id, picture))}
      >
        <Picture phone={phone}>
          <span className="sx-plate sx-glass">
            <b>{phone.name}</b>
            <small>
              {[memoryLabel(phone), phone.condition === "NEW" ? "New" : "Second hand"].filter(Boolean).join(" · ")}
            </small>
          </span>
        </Picture>
      </a>
    </li>
  );
});
