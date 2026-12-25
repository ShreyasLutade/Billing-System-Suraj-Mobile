import { useEffect, useRef } from "react";

/**
 * Real refraction at the rim of a glass bar: a displacement map drawn for the
 * element's size, used as an SVG backdrop filter. Only Chromium draws it
 * (Safari accepts the CSS but shows nothing), so everyone else keeps the
 * frosted glass from the stylesheet.
 */
const CAN_REFRACT =
  typeof navigator !== "undefined" &&
  /Chrome\/\d+/.test(navigator.userAgent) &&
  typeof CSS !== "undefined" &&
  CSS.supports("backdrop-filter", "url(#a)");

let serial = 0;
let host: SVGSVGElement | null = null;

function rimMap(w: number, h: number, radius: number, depth: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  const r = Math.min(radius, w / 2, h / 2);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const px = x + 0.5 - w / 2;
      const py = y + 0.5 - h / 2;
      const qx = Math.abs(px) - (w / 2 - r);
      const qy = Math.abs(py) - (h / 2 - r);
      let nx = 0;
      let ny = 0;
      let inside: number;
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy) || 1;
        inside = r - len;
        nx = (qx / len) * Math.sign(px);
        ny = (qy / len) * Math.sign(py);
      } else if (qx > qy) {
        inside = r - qx;
        nx = Math.sign(px);
      } else {
        inside = r - qy;
        ny = Math.sign(py);
      }
      const k = Math.max(0, 1 - Math.max(0, inside) / depth) ** 2;
      const i = (y * w + x) * 4;
      img.data[i] = 128 - nx * k * 127;
      img.data[i + 1] = 128 - ny * k * 127;
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

export function useGlass<T extends HTMLElement>(depth = 18, blur = 3) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !CAN_REFRACT) return;
    if (!host) {
      host = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      host.setAttribute("width", "0");
      host.setAttribute("height", "0");
      host.style.position = "absolute";
      host.setAttribute("aria-hidden", "true");
      document.body.append(host);
    }
    let filter: SVGFilterElement | null = null;
    let size = "";
    const paint = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (!w || !h || size === `${w}x${h}`) return;
      size = `${w}x${h}`;
      const id = `glass-${(serial += 1)}`;
      const map = rimMap(w, h, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, depth);
      const next = document.createElementNS("http://www.w3.org/2000/svg", "filter");
      next.id = id;
      for (const [k, v] of Object.entries({ x: 0, y: 0, width: w, height: h, filterUnits: "userSpaceOnUse", primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB" }))
        next.setAttribute(k, String(v));
      next.innerHTML =
        `<feImage href="${map}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="m"/>` +
        `<feGaussianBlur in="SourceGraphic" stdDeviation="${blur}" result="b"/>` +
        `<feDisplacementMap in="b" in2="m" scale="${depth * 2.4}" xChannelSelector="R" yChannelSelector="G"/>`;
      host!.append(next);
      el.style.backdropFilter = `url(#${id}) saturate(1.5)`;
      filter?.remove();
      filter = next;
    };
    const watch = new ResizeObserver(paint);
    watch.observe(el);
    paint();
    return () => {
      watch.disconnect();
      filter?.remove();
      el.style.backdropFilter = "";
    };
  }, [depth, blur]);
  return ref;
}
