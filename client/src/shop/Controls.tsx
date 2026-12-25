import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { animate, motion, useMotionValue } from "framer-motion";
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

/**
 * How much of the opened list has been seen, 0 → 1. When See more makes the
 * list longer the value runs back to its new place instead of jumping.
 */
function useSeen(list: RefObject<HTMLElement>) {
  const seen = useMotionValue(0);
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    let lag = 0;
    let glide: ReturnType<typeof animate> | undefined;
    const place = () => {
      const end = element.getBoundingClientRect().bottom + window.scrollY - window.innerHeight;
      return end > 0 ? Math.min(1, Math.max(0, window.scrollY / end)) : 1;
    };
    const show = () => seen.set(Math.min(1, Math.max(0, place() + lag)));
    let height = element.offsetHeight;
    /** Scrolling or a running glide can notice the longer list before the observer does. */
    const follow = () => {
      if (Math.abs(element.offsetHeight - height) < 2) return show();
      height = element.offsetHeight;
      glide?.stop();
      lag = seen.get() - place();
      glide = animate(lag, 0, {
        duration: 1.1,
        ease: [0.3, 0.7, 0.15, 1],
        onUpdate: (value) => {
          lag = value;
          follow();
        },
      });
    };
    const sized = new ResizeObserver(follow);
    sized.observe(element);
    follow();
    window.addEventListener("scroll", follow, { passive: true });
    return () => {
      glide?.stop();
      sized.disconnect();
      window.removeEventListener("scroll", follow);
    };
  }, [list, seen]);
  return seen;
}

/** Always at hand once the header is gone: the favourites and the way up. */
export function Floats({
  on,
  night,
  list,
  onSaved,
}: {
  on: boolean;
  night: boolean;
  /** The phones shown so far: the ring fills up to their end. */
  list: RefObject<HTMLElement>;
  onSaved: () => void;
}) {
  const seen = useSeen(list);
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
          <motion.circle cx="26" cy="26" r="24.2" style={{ pathLength: seen }} />
        </svg>
        <ArrowUp size={21} strokeWidth={2.3} />
      </button>
    </div>
  );
}
