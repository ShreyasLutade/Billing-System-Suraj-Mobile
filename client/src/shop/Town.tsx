import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { readFrames, slowNetwork } from "./frames";
import filmUrl from "./film/town.bin?url";
import stillUrl from "./film/town.webp?url";

const WIDTH = 1080;
const HEIGHT = 960;
const RATE = 24;
const AHEAD = 5;

/** Where things stand in the last picture, 0-1 from its top left (spots.json of design/town). */
const SPOTS: Array<[name: string, x: number, y: number]> = [
  ["Jain Mandir", 0.215, 0.545],
  ["Arihant Institute", 0.82, 0.29],
  ["Main Road", 0.615, 0.752],
];
/** The way to the door, on the picture. */
const WAY = "M340 647C352 649 394 655 414 657C434 659 446 659 459 658C472 657 482 653 490 651C499 648 505 646 510 643C515 641 517 639 520 635C524 631 529 621 530 618";

/**
 * Our street as a small model (design/town): it turns to the front, the way to the door
 * is drawn, and the shop lights up. Plays once, when it can be seen.
 */
export function Town() {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const calm = useReducedMotion();
  const [still, setStill] = useState(false);
  const [there, setThere] = useState(false);

  useEffect(() => {
    const place = box.current!;
    const ctx = canvas.current?.getContext("2d");
    if (calm || !ctx || slowNetwork() || !("createImageBitmap" in window)) {
      setStill(true);
      return;
    }
    let gone = false;
    let blobs: Blob[] = [];
    let whole = false;
    let asked = false;
    let seen = false;
    let frame = 0;
    let last = 0;
    let at = 0;
    let drawn = -1;
    const ready = new Map<number, ImageBitmap>();
    const waiting = new Set<number>();

    const decode = (from: number) => {
      for (const [i, picture] of ready) {
        if (i >= from) continue;
        picture.close();
        ready.delete(i);
      }
      for (let i = from; i <= Math.min(from + AHEAD, blobs.length - 1); i += 1) {
        if (ready.has(i) || waiting.has(i)) continue;
        waiting.add(i);
        void createImageBitmap(blobs[i])
          .then((picture) => (gone ? picture.close() : ready.set(i, picture)))
          .catch(() => undefined)
          .finally(() => waiting.delete(i));
      }
    };

    const paint = (now: number) => {
      const step = last ? Math.min(now - last, 50) / 1000 : 0;
      last = now;
      const end = blobs.length - 1;
      const next = seen && whole ? Math.min(end, at + step * RATE) : at;
      const base = Math.floor(next);
      decode(base);
      const picture = ready.get(base);
      if (picture) {
        at = next;
        if (at !== drawn) {
          drawn = at;
          ctx.clearRect(0, 0, WIDTH, HEIGHT);
          ctx.drawImage(picture, 0, 0);
          const between = ready.get(base + 1);
          if (between && at > base) {
            ctx.globalAlpha = at - base;
            ctx.drawImage(between, 0, 0);
            ctx.globalAlpha = 1;
          }
        }
        if (whole && at === end) {
          setThere(true);
          near.disconnect();
          ready.forEach((each) => each.close());
          ready.clear();
          return;
        }
      }
      frame = requestAnimationFrame(paint);
    };

    /** The turn starts once the model is well on the screen. */
    const look = () => {
      const { top, height } = place.getBoundingClientRect();
      seen = top + height / 2 > 0 && top + height * 0.6 < window.innerHeight;
    };
    const near = new IntersectionObserver(
      ([entry]) => {
        cancelAnimationFrame(frame);
        last = 0;
        if (!entry.isIntersecting) return;
        look();
        frame = requestAnimationFrame(paint);
        if (asked) return;
        asked = true;
        readFrames(filmUrl, (frames) => (blobs = frames))
          .then(() => (whole = true))
          .catch(() => !gone && setStill(true));
      },
      { rootMargin: "150% 0px" },
    );
    near.observe(place);
    window.addEventListener("scroll", look, { passive: true });
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      near.disconnect();
      window.removeEventListener("scroll", look);
      ready.forEach((picture) => picture.close());
    };
  }, [calm]);

  return (
    <div ref={box} className="sx-town" data-there={there || still || undefined}>
      <span className="sx-town-sun" aria-hidden />
      {still ? (
        <img src={stillUrl} width={WIDTH} height={HEIGHT} loading="lazy" decoding="async" alt="A small model of our street: Suraj Mobile between Jain Mandir and Arihant Institute, on Main Road" />
      ) : (
        <canvas ref={canvas} width={WIDTH} height={HEIGHT} role="img" aria-label="A small model of our street: Suraj Mobile between Jain Mandir and Arihant Institute, on Main Road" />
      )}
      {there ? (
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden>
          <path d={WAY} pathLength={100} />
        </svg>
      ) : null}
      {SPOTS.map(([name, x, y]) => (
        <span key={name} className="sx-spot" style={{ left: `${x * 100}%`, top: `${y * 100}%` }} aria-hidden>
          {name}
        </span>
      ))}
    </div>
  );
}
