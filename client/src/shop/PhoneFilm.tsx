import { useEffect, useRef, useState } from "react";
import type { MotionValue } from "framer-motion";
import openingUrl from "./film/opening.bin?url";
import scrollUrl from "./film/scroll.bin?url";
import stillUrl from "./film/still.webp?url";

/**
 * The three phones of the opening: a short film rendered ahead of time
 * (design/hero-phones). Frames 0-48 play once; the rest follow the scroll.
 * Each file holds its frames as WebP: how many, their sizes, then the images.
 */
const OPEN = 48;
const SECONDS = 1.9;
const WIDTH = 720;
const HEIGHT = 900;
/** Pictures decoded ahead of the one on screen. */
const AHEAD = 5;

async function readFrames(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  const data = await response.arrayBuffer();
  const view = new DataView(data);
  const count = view.getUint32(0, true);
  let from = 4 + count * 4;
  return Array.from({ length: count }, (_, i) => {
    const size = view.getUint32(4 + i * 4, true);
    from += size;
    return new Blob([new Uint8Array(data, from - size, size)], { type: "image/webp" });
  });
}

const slowNetwork = () => {
  const link = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return Boolean(link?.saveData) || /2g/.test(link?.effectiveType ?? "");
};

/** `onReady`: the opening can start. `lit`: start it. `progress`: 0 → 1 while scrolling. */
export function PhoneFilm({
  lit,
  still,
  progress,
  onReady,
}: {
  lit: boolean;
  /** Show the finished picture only: less motion wanted. */
  still: boolean;
  progress: MotionValue<number>;
  onReady: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const isLit = useRef(lit);
  isLit.current = lit;
  /** film: the canvas is moving; rest: it stands still, so the sharp picture shows; still: no film. */
  const [mode, setMode] = useState<"film" | "rest" | "still">(still ? "still" : "film");
  const [sharp, setSharp] = useState(still);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (still || !ctx || slowNetwork() || !("createImageBitmap" in window)) {
      setMode("still");
      setSharp(true);
      return;
    }
    let gone = false;
    let blobs: Blob[] = [];
    let frame = 0;
    let last = 0;
    let at = 0;
    let drawn = -1;
    let resting = false;
    const ready = new Map<number, ImageBitmap>();
    const asked = new Set<number>();

    /** Keeps the pictures around `at` decoded and lets go of the others. */
    const keep = (from: number, to: number) => {
      for (const [i, picture] of ready) {
        if (i >= from && i <= to) continue;
        picture.close();
        ready.delete(i);
      }
      for (let i = Math.max(0, from); i <= Math.min(to, blobs.length - 1); i += 1) {
        if (ready.has(i) || asked.has(i)) continue;
        asked.add(i);
        void createImageBitmap(blobs[i])
          .then((picture) => (gone ? picture.close() : ready.set(i, picture)))
          .catch(() => undefined)
          .finally(() => asked.delete(i));
      }
    };

    const rest = (now: boolean) => {
      if (resting === now) return;
      resting = now;
      setMode(now ? "rest" : "film");
    };

    const paint = (now: number) => {
      frame = requestAnimationFrame(paint);
      const step = last ? Math.min(now - last, 34) / 1000 : 0;
      last = now;
      const opening = at < OPEN;
      const target = OPEN + Math.min(1, progress.get() / 0.62) * (blobs.length - 1 - OPEN);
      let next = at;
      if (opening) {
        if (isLit.current) next = Math.min(OPEN, at + (step * OPEN) / SECONDS);
      } else if (blobs.length > OPEN + 1) {
        next = Math.abs(target - at) < 0.02 ? target : at + (target - at) * 0.24;
      }
      const base = Math.floor(next);
      const forward = next >= at;
      keep(base - (forward ? 1 : AHEAD), base + (forward ? AHEAD : 2));
      const picture = ready.get(base);
      // Not decoded yet: wait for it instead of skipping ahead.
      if (!picture) return;
      at = next;
      rest(!opening && at === OPEN);
      if (at === drawn) return;
      drawn = at;
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      ctx.drawImage(picture, 0, 0);
      const between = ready.get(base + 1);
      if (between && at > base) {
        ctx.globalAlpha = at - base;
        ctx.drawImage(between, 0, 0);
        ctx.globalAlpha = 1;
      }
    };

    readFrames(openingUrl)
      .then(async (opening) => {
        blobs = opening;
        keep(0, AHEAD);
        frame = requestAnimationFrame(paint);
        if (gone) return;
        onReady();
        setSharp(true);
        blobs = [...opening, ...(await readFrames(scrollUrl))];
      })
      .catch(() => {
        if (gone || blobs.length) return;
        setMode("still");
        setSharp(true);
      });

    const seen = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      last = 0;
      if (entry.isIntersecting && blobs.length) frame = requestAnimationFrame(paint);
    });
    seen.observe(canvas.current!);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      seen.disconnect();
      ready.forEach((picture) => picture.close());
    };
  }, [still, progress, onReady]);

  return (
    <div className="sx-film" data-mode={mode}>
      <canvas ref={canvas} width={WIDTH} height={HEIGHT} aria-hidden />
      {sharp ? (
        <img src={stillUrl} alt="" draggable={false} onLoad={onReady} onError={onReady} />
      ) : null}
    </div>
  );
}
