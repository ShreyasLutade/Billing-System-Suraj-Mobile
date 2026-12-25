import { useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowUpRight, BadgeCheck, Check, Copy, Navigation, Phone } from "lucide-react";
import type { Kind } from "./Controls";
import { askLink, mapLink, readablePhone, type ShopInfo } from "./data";
import { Mark, ShopMark } from "./parts";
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

/** The official page where anyone can look up a GSTIN. */
const GST_SEARCH = "https://services.gst.gov.in/services/searchtp";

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
  const [copied, setCopied] = useState(false);
  const ways: Array<[label: string, value: string, href: string, icon: ReactNode]> = [
    ["Call", readablePhone(shop.phone), `tel:+91${shop.phone}`, <Phone size={21} />],
    ["WhatsApp", readablePhone(shop.whatsapp), askLink(shop), <Mark name="WhatsApp" size={22} />],
    ["Instagram", `@${shop.instagram}`, `https://www.instagram.com/${shop.instagram}`, <Mark name="Instagram" size={21} />],
  ];

  async function copy() {
    await navigator.clipboard?.writeText(shop.gstin).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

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
        <ul className="sx-ways">
          {ways.map(([label, value, href, icon]) => (
            <li key={label} ref={reveal} className="sx-rise">
              <a href={href} target={href.startsWith("tel:") ? undefined : "_blank"} rel="noreferrer">
                <span className="sx-way-icon">{icon}</span>
                <span className="sx-way-words">
                  <small>{label}</small>
                  <b>{value}</b>
                </span>
                <ArrowUpRight size={22} aria-hidden />
              </a>
            </li>
          ))}
        </ul>

        <div ref={reveal} className="sx-gst sx-rise">
          <BadgeCheck size={34} strokeWidth={1.7} aria-hidden />
          <div>
            <h3>GST registered shop</h3>
            <button type="button" onClick={() => void copy()} aria-label="Copy the GST number">
              {shop.gstin} {copied ? <Check size={17} /> : <Copy size={16} />}
            </button>
            <a href={GST_SEARCH} target="_blank" rel="noreferrer">
              Check it on the GST portal
            </a>
          </div>
        </div>

        <nav className="sx-foot-nav" aria-label="Phones in the shop">
          <button type="button" onClick={() => onKind("ALL")}>
            All {inStock}
          </button>
          <button type="button" onClick={() => onKind("NEW")}>New</button>
          <button type="button" onClick={() => onKind("USED")}>Second hand</button>
          <button type="button" onClick={onSaved}>Favourites</button>
        </nav>

        <div className="sx-foot-end">
          <ShopMark size={34} />
          <p>
            <b>{shop.name}</b>
            <br />© {new Date().getFullYear()} · Balaghat, Madhya Pradesh
          </p>
        </div>
      </div>
    </footer>
  );
}
