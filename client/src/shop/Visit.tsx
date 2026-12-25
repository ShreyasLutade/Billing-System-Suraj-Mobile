import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowUp, Navigation, Phone } from "lucide-react";
import type { Kind } from "./Controls";
import { askLink, mapLink, readablePhone, type ShopInfo } from "./data";
import { Mark, Wordmark } from "./parts";
import { reveal } from "./reveal";
import { Road } from "./Road";

const STEPS = [
  ["Pick a phone", "Everything here is in our shop today. Once it sells, it leaves this page."],
  ["Send enquiry", "WhatsApp opens with your phone already filled in. We reply with the price and details."],
  ["See it, then buy", "Come to the shop, hold it, check it, and decide."],
];

export function HowItWorks() {
  return (
    <section className="sx-how">
      <h2>Three steps to your phone</h2>
      <ol>
        {STEPS.map(([title, text], i) => (
          <motion.li
            key={title}
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: 0.8, delay: i * 0.08, ease: [0.16, 1, 0.3, 1] }}
          >
            <span aria-hidden>{i + 1}</span>
            <h3>{title}</h3>
            <p>{text}</p>
          </motion.li>
        ))}
      </ol>
      <p className="sx-also">
        We also take your <b>old phone in exchange</b>, arrange <b>finance</b>, and give a <b>GST bill</b>.
      </p>
    </section>
  );
}

/** Night falls again: the way to the shop, how to reach it, and who runs it. */
export function Visit({
  shop,
  inStock,
  onKind,
  onSaved,
}: {
  shop: ShopInfo;
  inStock: number;
  onKind: (kind: Kind) => void;
  onSaved: () => void;
}) {
  const ways: Array<[label: string, value: string, href: string, icon: ReactNode]> = [
    ["Call", readablePhone(shop.phone), `tel:+91${shop.phone}`, <Phone size={20} strokeWidth={2.1} />],
    ["WhatsApp", readablePhone(shop.whatsapp), askLink(shop), <Mark name="WhatsApp" size={21} />],
    ["Instagram", `@${shop.instagram}`, `https://www.instagram.com/${shop.instagram}`, <Mark name="Instagram" size={20} />],
  ];

  return (
    <footer className="sx-foot">
      <section className="sx-find">
        <div className="sx-find-words">
          <h2>Come and see it.</h2>
          <address>{shop.address}</address>
          <a className="sx-cta" href={mapLink(shop)} target="_blank" rel="noreferrer">
            <Navigation size={18} fill="currentColor" /> Get directions
          </a>
        </div>
        <Road />
      </section>

      <div className="sx-foot-body">
        <section ref={reveal} id="shop-card" className="sx-paper sx-rise" aria-label="Contact">
          <Wordmark />
          <ul>
            {ways.map(([label, value, href, icon]) => (
              <li key={label}>
                <a href={href} target={href.startsWith("tel:") ? undefined : "_blank"} rel="noreferrer">
                  {icon}
                  <span>{label}</span>
                  <b>{value}</b>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <nav className="sx-foot-nav" aria-label="Phones in the shop">
          <button type="button" onClick={() => onKind("ALL")}>
            All {inStock}
          </button>
          <button type="button" onClick={() => onKind("NEW")}>New</button>
          <button type="button" onClick={() => onKind("USED")}>Second hand</button>
          <button type="button" onClick={onSaved}>Favourites</button>
        </nav>

        <div className="sx-foot-end">
          <p>
            <b>
              © {new Date().getFullYear()} {shop.name}. All rights reserved.
            </b>
            <br />
            GST registered: {shop.gstin}
          </p>
          <button
            type="button"
            className="sx-foot-up"
            aria-label="Go to top"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          >
            <ArrowUp size={21} strokeWidth={2.2} />
          </button>
        </div>
      </div>
    </footer>
  );
}
