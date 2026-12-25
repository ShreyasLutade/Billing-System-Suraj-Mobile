import { memo, useCallback, useEffect, useRef, useState } from "react";
import { motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from "framer-motion";
import { Search } from "lucide-react";
import { Eclipse } from "./Eclipse";
import { PhoneFilm } from "./PhoneFilm";

/** Longest wait for the font, the sky and the film before the page opens anyway. */
const PATIENCE = 3500;

export const Hero = memo(function Hero({
  lit,
  onReady,
  onSearch,
  onBrowse,
}: {
  /** The opening plays; until then only the night is there. */
  lit: boolean;
  onReady: () => void;
  onSearch: () => void;
  onBrowse: () => void;
}) {
  const wrap = useRef<HTMLElement>(null);
  const phones = useRef<HTMLDivElement>(null);
  const calm = Boolean(useReducedMotion());
  const { scrollYProgress } = useScroll({ target: wrap, offset: ["start start", "end end"] });
  const smooth = useSpring(scrollYProgress, { stiffness: 160, damping: 32, mass: 0.4 });
  // Reduced motion: the hero is one screen high and does not change with the scroll.
  const fixed = useMotionValue(0);
  const p = calm ? fixed : smooth;

  const wordsY = useTransform(p, [0, 0.55], [0, -90]);
  const wordsFade = useTransform(p, [0, 0.42], [1, 0]);
  const phonesY = useTransform(p, [0, 1], [0, -330]);
  const phonesFade = useTransform(p, [0.5, 0.78], [1, 0]);

  const [skyReady, setSkyReady] = useState(false);
  const [filmReady, setFilmReady] = useState(false);
  /** No WebGL: a painted sun stands in for the sky. */
  const [flat, setFlat] = useState(false);
  const onSky = useCallback((drawn: boolean) => {
    setFlat(!drawn);
    setSkyReady(true);
  }, []);
  const onFilm = useCallback(() => setFilmReady(true), []);

  useEffect(() => {
    if (skyReady && filmReady) void document.fonts.load('700 40px "Anek Latin"').then(onReady, onReady);
  }, [skyReady, filmReady, onReady]);
  useEffect(() => {
    const timer = window.setTimeout(onReady, PATIENCE);
    return () => window.clearTimeout(timer);
  }, [onReady]);

  return (
    <section ref={wrap} className="sx-hero" data-lit={lit || undefined}>
      <div className="sx-stage" data-flat={flat || undefined}>
        <Eclipse behind={phones} progress={p} lit={lit} onReady={onSky} />

        <motion.div className="sx-words" style={{ y: wordsY, opacity: wordsFade }}>
          <h1>
            {["Every phone", "in our shop,", "live."].map((line, i) => (
              <span className="sx-line" key={line}>
                <span style={{ animationDelay: `${0.3 + i * 0.09}s` }}>{line}</span>
              </span>
            ))}
          </h1>
          <p>New and second hand, in Balaghat.</p>
        </motion.div>

        <div ref={phones} className="sx-phones">
          <motion.div style={{ y: phonesY, opacity: phonesFade }}>
            <PhoneFilm lit={lit} still={calm} progress={p} onReady={onFilm} />
          </motion.div>
        </div>

        <motion.div className="sx-dock-spot" style={{ opacity: wordsFade }}>
          <div className="sx-dock sx-glass">
            <button type="button" className="sx-dock-search" onClick={onSearch}>
              <Search size={19} strokeWidth={2.2} />
              <span>Search a phone</span>
            </button>
            <button type="button" className="sx-cta" onClick={onBrowse}>
              See phones
            </button>
          </div>
        </motion.div>
      </div>
    </section>
  );
});
