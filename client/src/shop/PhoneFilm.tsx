import { useEffect, useRef, useState } from "react";
import type { MotionValue } from "framer-motion";
import openingUrl from "./film/opening.bin?url";
import scrollUrl from "./film/scroll.bin?url";
import stillUrl from "./film/still.webp?url";

/**
 * The three phones of the opening: a short film rendered ahead of time
 * (design/hero-phones). Frames 0-56 play once; the rest follow the scroll.
 * Each file holds its frames as WebP: how many, their sizes, then the images.
 */
const OPEN = 56;
const SECONDS = 1.9;
const WIDTH = 1080;
const HEIGHT = 1350;
/** Pictures decoded ahead of the one on screen. */
const AHEAD = 6;
/** A phone slower than this per picture (ms) plays every second one. */
const SLOW_DECODE = 17;

/** Frames lie close together while the phones turn fast: same curve as `when` in anim.py. */
const when = (u: number) => 0.55 * u + 0.45 * Math.pow(u, 2.2);
function frameAt(time: number) {
  let low = 0;
  let high = 1;
  for (let i = 0; i < 18; i += 1) {
    const middle = (low + high) / 2;
    if (when(middle) < time) low = middle;
    else high = middle;
  }
  return OPEN * high;
}

/** Reads the frames as they come in; `got` also hears how long the rest will take (ms). */
async function readFrames(url: string, got: (frames: Blob[], left: number) => void) {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(String(response.status));
  const reader = response.body.getReader();
  const frames: Blob[] = [];
  let data = new Uint8Array(0);
  let sizes: number[] | null = null;
  let filled = 0;
  let from = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!sizes) {
      const head = new Uint8Array(filled + value.length);
      head.set(data);
      head.set(value, filled);
      data = head;
      filled = head.length;
      const view = new DataView(head.buffer);
      const count = filled >= 4 ? view.getUint32(0, true) : 0;
      from = 4 + count * 4;
      if (!count || filled < from) continue;
      sizes = Array.from({ length: count }, (_, i) => view.getUint32(4 + i * 4, true));
      data = new Uint8Array(sizes.reduce((sum, size) => sum + size, from));
      data.set(head);
    } else {
      data.set(value, filled);
      filled += value.length;
    }
    while (frames.length < sizes.length && from + sizes[frames.length] <= filled) {
      const size = sizes[frames.length];
      frames.push(new Blob([data.slice(from, from + size)], { type: "image/webp" }));
      from += size;
    }
    got(frames, ((data.length - filled) * performance.now()) / filled);
  }
  if (!sizes || frames.length < sizes.length) throw new Error("Film cut short");
  got(frames, 0);
  return frames;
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
  const [mode, setMode] = useState<"film" | "still">(still ? "still" : "film");

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (still || !ctx || slowNetwork() || !("createImageBitmap" in window)) {
      setMode("still");
      return;
    }
    let gone = false;
    let blobs: Blob[] = [];
    let frame = 0;
    let last = 0;
    let at = 0;
    let played = 0;
    let drawn = -1;
    let stride = 1;
    let started = false;
    const ready = new Map<number, ImageBitmap>();
    const asked = new Set<number>();

    /** Keeps the pictures around `at` decoded and lets go of the others. */
    const keep = (from: number, to: number) => {
      for (const [i, picture] of ready) {
        if (i >= from && i <= to) continue;
        picture.close();
        ready.delete(i);
      }
      for (let i = Math.max(0, from); i <= Math.min(to, blobs.length - 1); i += stride) {
        if (ready.has(i) || asked.has(i)) continue;
        asked.add(i);
        void createImageBitmap(blobs[i])
          .then((picture) => (gone ? picture.close() : ready.set(i, picture)))
          .catch(() => undefined)
          .finally(() => asked.delete(i));
      }
    };

    const paint = (now: number) => {
      frame = requestAnimationFrame(paint);
      const step = last ? Math.min(now - last, 34) / 1000 : 0;
      last = now;
      const opening = at < OPEN;
      const target = OPEN + Math.min(1, progress.get() / 0.62) * (Math.max(OPEN, blobs.length - 1) - OPEN);
      let next = at;
      if (opening) {
        if (isLit.current) next = frameAt(Math.min(1, played + step / SECONDS));
      } else if (blobs.length > OPEN + 1) {
        next = Math.abs(target - at) < 0.02 ? target : at + (target - at) * 0.24;
      }
      const base = Math.floor(next / stride) * stride;
      const forward = next >= at;
      keep(base - (forward ? stride : AHEAD * stride), base + (forward ? AHEAD * stride : stride));
      const picture = ready.get(base);
      // Not decoded yet: wait for it instead of skipping ahead.
      if (!picture) return;
      if (opening && isLit.current) played = Math.min(1, played + step / SECONDS);
      at = opening && played === 1 ? OPEN : next;
      if (at === drawn) return;
      drawn = at;
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      ctx.drawImage(picture, 0, 0);
      const between = ready.get(base + stride);
      if (between && at > base) {
        ctx.globalAlpha = (at - base) / stride;
        ctx.drawImage(between, 0, 0);
        ctx.globalAlpha = 1;
      }
    };

    /** Decodes the first pictures, times that, and lets the opening start. */
    const start = async () => {
      const from = performance.now();
      const first = await Promise.all(blobs.slice(0, AHEAD + 1).map((blob) => createImageBitmap(blob)));
      if (gone) return first.forEach((picture) => picture.close());
      if ((performance.now() - from) / first.length > SLOW_DECODE) stride = 2;
      first.forEach((picture, i) => ready.set(i, picture));
      frame = requestAnimationFrame(paint);
      onReady();
    };
    const toStill = () => {
      if (gone) return;
      cancelAnimationFrame(frame);
      setMode("still");
    };

    readFrames(openingUrl, (frames, left) => {
      blobs = frames;
      // The rest arrives while the first part plays.
      if (started || gone || frames.length <= AHEAD || left > SECONDS * 600) return;
      started = true;
      start().catch(toStill);
    })
      .then((opening) => readFrames(scrollUrl, (frames) => (blobs = [...opening, ...frames])).catch(() => undefined))
      .catch(toStill);

    const seen = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      last = 0;
      if (entry.isIntersecting && ready.size) frame = requestAnimationFrame(paint);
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
      {mode === "still" ? (
        <img src={stillUrl} alt="" draggable={false} onLoad={onReady} onError={onReady} />
      ) : null}
    </div>
  );
}
