import { motion } from "framer-motion";
import { ArrowUp, ArrowUpRight, Navigation, Phone } from "lucide-react";
import { askLink, mapLink, readablePhone, type ShopInfo } from "./data";
import { Mark, Wordmark } from "./parts";
import { reveal } from "./reveal";
import { Town } from "./Town";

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
export function Visit({ shop }: { shop: ShopInfo }) {
  return (
    <footer className="sx-foot">
      <section id="our-shop" className="sx-find">
        <div className="sx-find-words">
          <h2>Come and see it.</h2>
          <address>{shop.address}</address>
        </div>
        <Town />
        <a className="sx-cta" href={mapLink(shop)} target="_blank" rel="noreferrer">
          <Navigation size={18} fill="currentColor" /> Get directions
        </a>
      </section>

      <div className="sx-foot-body">
        <section ref={reveal} className="sx-paper sx-rise" aria-label="Contact">
          <Wordmark />
          <div className="sx-reach">
            <b>{readablePhone(shop.phone)}</b>
            <a href={`tel:+91${shop.phone}`}>
              <Phone size={19} strokeWidth={2.2} /> Call
            </a>
            <a href={askLink(shop)} target="_blank" rel="noreferrer">
              <Mark name="WhatsApp" size={20} /> WhatsApp
            </a>
          </div>
          <a className="sx-insta" href={`https://www.instagram.com/${shop.instagram}`} target="_blank" rel="noreferrer">
            <Mark name="Instagram" size={20} />
            <b>@{shop.instagram}</b>
            <ArrowUpRight size={20} aria-hidden />
          </a>
        </section>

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
