import { useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { MapPin, Phone } from "lucide-react";
import { askLink, mapLink, type ShopInfo } from "./data";
import { Mark } from "./parts";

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

/** Night falls again: where the shop is and how to reach it. */
export function Visit({ shop }: { shop: ShopInfo }) {
  const ref = useRef<HTMLElement>(null);
  const calm = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end end"] });
  const rise = useTransform(scrollYProgress, [0.35, 1], [calm ? "0%" : "78%", "0%"]);
  return (
    <footer ref={ref} className="sx-visit-us">
      <h2>Come and see it.</h2>
      <address>{shop.address}</address>
      <div className="sx-ways">
        <a className="sx-cta" href={mapLink(shop)} target="_blank" rel="noreferrer">
          <MapPin size={18} /> Directions
        </a>
        <a href={`tel:+91${shop.phone}`}>
          <Phone size={18} /> {shop.phone}
        </a>
        <a href={askLink(shop)} target="_blank" rel="noreferrer">
          <Mark name="WhatsApp" size={18} /> WhatsApp
        </a>
        <a href={`https://www.instagram.com/${shop.instagram}`} target="_blank" rel="noreferrer">
          <Mark name="Instagram" size={18} /> Instagram
        </a>
      </div>
      <p className="sx-legal">
        {shop.name} · GSTIN {shop.gstin}
      </p>
      <div className="sx-sunrise" aria-hidden>
        <motion.span className="sx-sun" style={{ y: rise }} />
        <span className="sx-suraj">सूरज</span>
      </div>
    </footer>
  );
}
