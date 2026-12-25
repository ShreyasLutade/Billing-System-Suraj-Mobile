import type { MouseEvent } from "react";
import { motion } from "framer-motion";
import { enquiryLink, isJustIn, memoryLabel, type ShopInfo, type ShopPhone } from "./data";
import { Mark, Picture } from "./parts";

/** Follow the link inside the site; keep new-tab clicks as they are. */
export function openHere(event: MouseEvent<HTMLElement>, go: (picture: HTMLElement | null) => void) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  go(event.currentTarget.closest("li")?.querySelector<HTMLElement>(".sx-picture") ?? null);
}

type Open = (id: string, picture?: HTMLElement | null) => void;

export function PhoneCard({ phone, shop, order, onOpen }: { phone: ShopPhone; shop: ShopInfo; order: number; onOpen: Open }) {
  return (
    <motion.li
      className="sx-card"
      initial={{ opacity: 0, y: 34 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -6% 0px" }}
      transition={{ duration: 0.75, delay: (order % 4) * 0.06, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="sx-media">
        <Picture phone={phone}>
          {phone.condition === "USED" ? (
            <span className="sx-tag">Second hand</span>
          ) : isJustIn(phone) ? (
            <span className="sx-tag">Just in</span>
          ) : null}
          {phone.photos.length ? null : <span className="sx-soon">Photo coming soon</span>}
        </Picture>
        <a
          className="sx-quick"
          href={enquiryLink(shop, phone)}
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
    </motion.li>
  );
}

/** Wide card for the newest phones. */
export function NewestCard({ phone, onOpen }: { phone: ShopPhone; onOpen: Open }) {
  return (
    <li>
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
}
