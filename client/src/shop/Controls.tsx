import { useLayoutEffect, useRef, useState } from "react";
import { motion, useScroll } from "framer-motion";
import { ArrowUp } from "lucide-react";
import { SavedButton } from "./Heart";

export type Kind = "ALL" | "NEW" | "USED";
const KINDS: Array<[Kind, string]> = [
  ["ALL", "All"],
  ["NEW", "New"],
  ["USED", "Second hand"],
];

/**
 * All / New / Second hand. A dark copy of the row lies on top and only the
 * chosen part of it shows; that opening slides, so the words change colour
 * exactly under its edge.
 */
export function KindSwitch({ kind, onPick }: { kind: Kind; onPick: (kind: Kind) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const [opening, setOpening] = useState<string>();

  useLayoutEffect(() => {
    const measure = () => {
      const chosen = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!row.current || !chosen) return;
      const left = chosen.offsetLeft;
      const right = row.current.offsetWidth - left - chosen.offsetWidth;
      setOpening(`inset(0px ${right}px 0px ${left}px round 99px)`);
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(row.current!);
    return () => resized.disconnect();
  }, [kind]);

  return (
    <div className="sx-seg sx-glass" role="group" aria-label="New or second hand">
      <div ref={row} className="sx-seg-row">
        {KINDS.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={kind === value} onClick={() => onPick(value)}>
            {label}
          </button>
        ))}
        <div className="sx-seg-on" style={{ clipPath: opening }} aria-hidden>
          {KINDS.map(([value, label]) => (
            <span key={value}>{label}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Always at hand once the header is gone: the favourites and the way up. */
export function Floats({ on, night, onSaved }: { on: boolean; night: boolean; onSaved: () => void }) {
  const { scrollYProgress } = useScroll();
  return (
    <div className="sx-floats" data-on={on || undefined} data-night={night || undefined} {...(on ? {} : { inert: "" })}>
      <SavedButton className="sx-glass" onOpen={onSaved} />
      <button
        type="button"
        className="sx-glass sx-up"
        aria-label="Go to top"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      >
        <svg viewBox="0 0 52 52" aria-hidden>
          <motion.circle cx="26" cy="26" r="24.2" style={{ pathLength: scrollYProgress }} />
        </svg>
        <ArrowUp size={21} strokeWidth={2.3} />
      </button>
    </div>
  );
}
