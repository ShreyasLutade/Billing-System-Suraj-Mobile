import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion, useScroll, useSpring, useTransform } from "framer-motion";
import { Search } from "lucide-react";
import { specLine, type ShopPhone } from "./data";
import { Eclipse } from "./Eclipse";
import { ShopMark } from "./parts";

function useShopClock() {
  const read = () =>
    new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true,
    }).formatToParts(new Date());
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const timer = window.setInterval(() => setParts(read()), 10_000);
    return () => window.clearInterval(timer);
  }, []);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("hour")}:${part("minute")}`;
}

const today = () =>
  new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long" }).format(
    new Date(),
  );

const EASE = [0.16, 1, 0.3, 1] as const;

export function Hero({
  phones,
  onOpen,
  onSearch,
  onBrowse,
}: {
  phones: ShopPhone[];
  onOpen: (id: string) => void;
  onSearch: () => void;
  onBrowse: () => void;
}) {
  const wrap = useRef<HTMLElement>(null);
  const device = useRef<HTMLDivElement>(null);
  const calm = useReducedMotion();
  const clock = useShopClock();
  const { scrollYProgress } = useScroll({ target: wrap, offset: ["start start", "end end"] });
  const p = useSpring(scrollYProgress, { stiffness: 160, damping: 32, mass: 0.4 });

  const wordsY = useTransform(p, [0, 0.55], [0, -90]);
  const wordsFade = useTransform(p, [0, 0.42], [1, 0]);
  const deviceY = useTransform(p, [0, 1], [0, -360]);
  const deviceTilt = useTransform(p, [0, 1], [0, calm ? 0 : 38]);
  const deviceScale = useTransform(p, [0, 1], [1, 0.82]);
  const deviceFade = useTransform(p, [0.5, 0.78], [1, 0]);

  // The newest phones arrive on the lock screen one after another.
  const newest = phones.slice(0, 6);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (newest.length < 5 || calm) return;
    const timer = window.setInterval(() => setTurn((n) => n + 1), 3400);
    return () => window.clearInterval(timer);
  }, [newest.length, calm]);
  const stack = newest.length
    ? Array.from({ length: Math.min(4, newest.length) }, (_, i) => {
        const at = (((i - turn) % newest.length) + newest.length) % newest.length;
        return newest[at];
      })
    : [];

  return (
    <section ref={wrap} className="sx-hero">
      <div className="sx-stage">
        <Eclipse behind={device} progress={p} />

        <motion.div className="sx-words" style={{ y: wordsY, opacity: wordsFade }}>
          <h1>
            {["Every phone", "in our shop,", "live."].map((line, i) => (
              <span className="sx-line" key={line}>
                <motion.span
                  initial={calm ? false : { y: "105%" }}
                  animate={{ y: 0 }}
                  transition={{ duration: 1.1, delay: 0.25 + i * 0.09, ease: EASE }}
                >
                  {line}
                </motion.span>
              </span>
            ))}
          </h1>
          <motion.p
            initial={calm ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.9, delay: 0.9 }}
          >
            New and second hand, in Balaghat.
          </motion.p>
        </motion.div>

        <div ref={device} className="sx-device-spot">
          <motion.div
            className="sx-device"
            style={{ y: deviceY, rotateX: deviceTilt, scale: deviceScale, opacity: deviceFade }}
          >
            <motion.div
              className="sx-slab"
              initial={calm ? false : { y: 120, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ duration: 1.5, ease: EASE }}
            >
              <span className="sx-wallpaper" aria-hidden />
              <span className="sx-island" aria-hidden />
              <div className="sx-lock">
                <p className="sx-date">{today()}</p>
                <p className="sx-clock">{clock}</p>
                <div className="sx-notes">
                  <AnimatePresence initial={false} mode="popLayout">
                    {stack.map((phone) => (
                      <motion.button
                        type="button"
                        key={phone.id}
                        layout
                        className="sx-note"
                        initial={{ opacity: 0, y: -46, scale: 0.9 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.88 }}
                        transition={{ type: "spring", stiffness: 240, damping: 27 }}
                        onClick={() => onOpen(phone.id)}
                      >
                        <ShopMark size={26} />
                        <span>
                          <b>{phone.name}</b>
                          <small>{specLine(phone)}</small>
                        </span>
                      </motion.button>
                    ))}
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          </motion.div>
        </div>

        <motion.div className="sx-dock-spot" style={{ opacity: wordsFade }}>
          <motion.div
            className="sx-dock sx-glass"
            initial={calm ? false : { y: 90, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 1, delay: 0.7, ease: EASE }}
          >
            <button type="button" className="sx-dock-search" onClick={onSearch}>
              <Search size={19} strokeWidth={2.2} />
              <span>Search a phone</span>
            </button>
            <button type="button" className="sx-cta" onClick={onBrowse}>
              See phones
            </button>
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}
