import { useEffect, useRef, type CSSProperties } from "react";
import { useReducedMotion } from "framer-motion";
import front from "./shopfront.webp";

/** Seconds for the first drive, for a later one, and the pause at the shop. */
const FIRST = 2.6;
const DRIVE = 5.2;
const STAY = 2.6;
const DEPTH = 3.4;
const HORIZON = 0.56;
/** How far along the road a point is that shows `down` (0 horizon → 1 bottom) on screen. */
const alongAt = (down: number) => (1 / (down * (1 - 1 / (1 + DEPTH)) + 1 / (1 + DEPTH)) - 1) / DEPTH;

/** Signs on the way, near to far, as in the shop's address, evenly apart on screen. */
const SIGNS: Array<[name: string, at: number]> = [
  ["Main Road", alongAt(0.8)],
  ["Jain Mandir", alongAt(0.53)],
  ["Arihant Institute", alongAt(0.28)],
];

type Rgb = [number, number, number];
const CORAL: Rgb = [255, 106, 92];
const PALE: Rgb = [255, 226, 218];
const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/** Where the road is on screen at `s`, and how wide. */
function roadAt(s: number, w: number, h: number) {
  const near = 1 / (1 + DEPTH * s);
  const far = 1 / (1 + DEPTH);
  const fall = (near - far) / (1 - far);
  const top = h * HORIZON;
  const wide = Math.min(w, 760);
  return {
    x: w / 2 + Math.sin(s * Math.PI * 2.3) * wide * 0.34 * Math.pow(near, 0.5) * Math.sin(Math.pow(s, 0.7) * Math.PI),
    y: top + (h - top) * fall,
    half: wide * (0.075 + 0.17 * near),
  };
}

/**
 * The way to the shop, as a night drive: a road that ends at our real shopfront with the
 * sun behind it (Suraj means sun). The landmarks of the address light up in turn, then the shop.
 */
export function Road() {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const calm = useReducedMotion();

  useEffect(() => {
    const place = box.current!;
    const ctx = canvas.current?.getContext("2d");
    if (!canvas.current || !ctx) return;
    const el = canvas.current;
    const ground = document.createElement("canvas");
    let w = 0;
    let h = 0;
    let frame = 0;
    let last = 0;
    let clock = 0;

    const strip = (c: CanvasRenderingContext2D, from: number, to: number, side: number, half: number) => {
      // A band along the road: `side` −1…1 across it, `half` of its half width.
      const steps = Math.max(2, Math.ceil((to - from) * 90));
      const left: Array<[number, number]> = [];
      const right: Array<[number, number]> = [];
      for (let i = 0; i <= steps; i += 1) {
        const p = roadAt(from + ((to - from) * i) / steps, w, h);
        left.push([p.x + (side - half) * p.half, p.y]);
        right.unshift([p.x + (side + half) * p.half, p.y]);
      }
      c.beginPath();
      [...left, ...right].forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.fill();
    };

    const resize = () => {
      const density = Math.min(window.devicePixelRatio || 1, 2);
      w = place.clientWidth;
      h = place.clientHeight;
      for (const c of [el, ground]) {
        c.width = Math.round(w * density);
        c.height = Math.round(h * density);
        c.getContext("2d")!.setTransform(density, 0, 0, density, 0, 0);
      }
      const g = ground.getContext("2d")!;
      const top = h * HORIZON;
      const earth = g.createLinearGradient(0, top, 0, h);
      earth.addColorStop(0, "#3b2029");
      earth.addColorStop(0.1, "#1a1c26");
      earth.addColorStop(0.34, "#071a22");
      earth.addColorStop(1, "#020d13");
      g.fillStyle = earth;
      g.fillRect(0, top, w, h - top);
      // The sun lies on the ground in front of it.
      const pool = g.createRadialGradient(w / 2, top, 0, w / 2, top, Math.min(w * 0.6, 420));
      pool.addColorStop(0, rgba(CORAL, 0.62));
      pool.addColorStop(1, rgba(CORAL, 0));
      g.save();
      g.beginPath();
      g.rect(0, top, w, h - top);
      g.clip();
      g.translate(0, top);
      g.scale(1, 0.42);
      g.translate(0, -top);
      g.fillStyle = pool;
      g.fillRect(0, top, w, h * 2);
      g.restore();
      const tar = g.createLinearGradient(0, top, 0, h);
      tar.addColorStop(0, "#7a3a3a");
      tar.addColorStop(0.16, "#23303a");
      tar.addColorStop(0.6, "#0d2731");
      tar.addColorStop(1, "#06161d");
      g.fillStyle = tar;
      strip(g, 0, 1, 0, 1);
      const edge = g.createLinearGradient(0, top, 0, h);
      edge.addColorStop(0, rgba(PALE, 0.9));
      edge.addColorStop(1, "rgba(170,208,222,0.34)");
      g.fillStyle = edge;
      strip(g, 0, 1, -0.95, 0.028);
      strip(g, 0, 1, 0.95, 0.028);

      place.querySelectorAll<HTMLElement>("[data-at]").forEach((sign) => {
        const p = roadAt(Number(sign.dataset.at), w, h);
        sign.style.transform = `translate(${p.x}px, ${p.y}px)`;
      });
    };

    /** `gone`: how far the way is lit; `drive`: where the light is. */
    const draw = (gone: number, drive: number) => {
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(ground, 0, 0, w, h);
      // Lane marks run towards us.
      ctx.fillStyle = "rgba(214,232,240,0.42)";
      const gap = 0.062;
      for (let s = gap - ((clock * 0.05) % gap); s < 0.94; s += gap) strip(ctx, s, s + gap * 0.42, 0, 0.022);
      if (gone > 0.004) {
        // The way already driven, wide and soft under a thin bright line.
        ctx.fillStyle = rgba(CORAL, 0.2);
        strip(ctx, 0, gone, 0, 0.34);
        ctx.fillStyle = rgba(CORAL, 0.95);
        strip(ctx, 0, gone, 0, 0.085);
        const p = roadAt(drive, w, h);
        const r = Math.min(p.half * 0.9, 24);
        const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 2.4);
        glow.addColorStop(0, rgba(PALE, 0.95));
        glow.addColorStop(0.16, rgba(CORAL, 0.75));
        glow.addColorStop(1, rgba(CORAL, 0));
        ctx.fillStyle = glow;
        ctx.fillRect(p.x - r * 2.4, p.y - r * 2.4, r * 4.8, r * 4.8);
      }
      place.querySelectorAll<HTMLElement>("[data-at]").forEach((sign) => {
        sign.toggleAttribute("data-lit", gone >= Number(sign.dataset.at) - 0.02);
      });
      place.toggleAttribute("data-there", gone >= 0.97);
    };

    const paint = (now: number) => {
      frame = requestAnimationFrame(paint);
      clock += last ? Math.min(now - last, 50) / 1000 : 0;
      last = now;
      const later = (clock - FIRST) % (STAY + DRIVE);
      const x = clock < FIRST ? clock / FIRST : later < STAY ? 1 : (later - STAY) / DRIVE;
      const drive = x * x * (3 - 2 * x);
      // Once driven, the way stays lit; the light sets out again on it.
      draw(clock < FIRST ? drive * 0.985 : 0.985, drive);
    };

    resize();
    draw(calm ? 0.985 : 0, calm ? 1 : 0);
    const seen = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      last = 0;
      // The first drive waits until the road can be seen.
      if (calm || !entry.isIntersecting || (!clock && entry.intersectionRatio < 0.5)) return;
      frame = requestAnimationFrame(paint);
    }, { threshold: [0, 0.5] });
    seen.observe(place);
    const resized = new ResizeObserver(() => {
      resize();
      if (calm || !clock) draw(calm ? 0.985 : 0, calm ? 1 : 0);
    });
    resized.observe(place);
    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
      resized.disconnect();
    };
  }, [calm]);

  return (
    <div ref={box} id="our-shop" className="sx-road" style={{ "--horizon": `${HORIZON * 100}%` } as CSSProperties}>
      <span className="sx-road-sky" aria-hidden>
        <span className="sx-road-sun" />
      </span>
      <canvas ref={canvas} aria-hidden />
      <span className="sx-front-spill" aria-hidden />
      <span className="sx-front">
        <img className="sx-front-room" src={front} width={1120} height={1344} loading="lazy" decoding="async" alt="Our shop, Suraj Mobile, on Main Road in Balaghat" />
        <img className="sx-front-board" src={front} width={1120} height={1344} loading="lazy" decoding="async" alt="" />
      </span>
      {SIGNS.map(([name, at]) => (
        <span key={name} className="sx-sign" data-at={at}>
          <b>{name}</b>
        </span>
      ))}
    </div>
  );
}
