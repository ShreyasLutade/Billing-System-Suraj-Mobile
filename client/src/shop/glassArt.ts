import { css, mix, shadeOf } from "./colors";
import type { ShopPhone } from "./data";

/**
 * Picture for a phone that has no photo yet: a phone of its colour and brand
 * shape standing behind fluted glass, so it is clearly a teaser and never
 * looks like a photo of the real unit. Drawn once per look and reused.
 */
const W = 600;
const H = 800;
const FLUTES = 11;

type Lens = [x: number, y: number, r: number];

/** Camera layouts, in phone widths from its top-left corner. */
function cameraOf(phone: ShopPhone): { plate?: [number, number, number, number, number]; lenses: Lens[] } {
  const name = phone.name.toLowerCase();
  switch (phone.brand) {
    case "Apple":
      if (/pro/.test(name))
        return { plate: [0.06, 0.06, 0.5, 0.5, 0.14], lenses: [[0.19, 0.19, 0.095], [0.19, 0.43, 0.095], [0.42, 0.31, 0.095]] };
      if (/\b(16|17)\b/.test(name))
        return { plate: [0.08, 0.07, 0.24, 0.5, 0.12], lenses: [[0.2, 0.2, 0.09], [0.2, 0.44, 0.09]] };
      return { plate: [0.06, 0.06, 0.46, 0.46, 0.13], lenses: [[0.18, 0.18, 0.09], [0.4, 0.4, 0.09]] };
    case "Samsung":
      return { lenses: [[0.19, 0.2, 0.085], [0.19, 0.43, 0.085], [0.19, 0.66, 0.085]] };
    case "Google":
      return { plate: [0, 0.24, 1, 0.24, 0.02], lenses: [[0.24, 0.36, 0.08], [0.44, 0.36, 0.08]] };
    case "OnePlus":
      return { plate: [0.06, 0.08, 0.52, 0.52, 0.26], lenses: [[0.22, 0.25, 0.085], [0.42, 0.25, 0.085], [0.22, 0.44, 0.085]] };
    case "vivo":
    case "iQOO":
    case "realme":
      return { plate: [0.21, 0.1, 0.58, 0.58, 0.29], lenses: [[0.38, 0.28, 0.085], [0.62, 0.28, 0.085], [0.38, 0.51, 0.085]] };
    default:
      return { plate: [0.07, 0.07, 0.42, 0.56, 0.12], lenses: [[0.21, 0.21, 0.09], [0.21, 0.48, 0.09]] };
  }
}

function drawPhone(ctx: CanvasRenderingContext2D, phone: ShopPhone) {
  const shade = shadeOf(phone.color);
  // Large and upright, running off the bottom, so the glass bends clean lines.
  const w = W * 0.66;
  const h = w * 2.06;
  ctx.save();
  ctx.translate((W - w) / 2, H * 0.15);

  ctx.shadowColor = css(mix(shade, [6, 34, 45], 0.7), 0.5);
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 40;
  const body = ctx.createLinearGradient(0, 0, w, h);
  body.addColorStop(0, css(mix(shade, [255, 255, 255], 0.34)));
  body.addColorStop(0.45, css(shade));
  body.addColorStop(1, css(mix(shade, [6, 34, 45], 0.34)));
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, w * 0.15);
  ctx.fill();
  ctx.shadowColor = "transparent";

  ctx.lineWidth = 5;
  ctx.strokeStyle = css(mix(shade, [255, 255, 255], 0.6), 0.9);
  ctx.stroke();

  const { plate, lenses } = cameraOf(phone);
  if (plate) {
    const [x, y, pw, ph, r] = plate;
    ctx.fillStyle = css(mix(shade, [255, 255, 255], 0.24), 0.95);
    ctx.beginPath();
    ctx.roundRect(x * w, y * w, pw * w, ph * w, r * w);
    ctx.fill();
  }
  for (const [x, y, r] of lenses) {
    ctx.fillStyle = css(mix(shade, [255, 255, 255], 0.55));
    ctx.beginPath();
    ctx.arc(x * w, y * w, r * w * 1.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0a1a22";
    ctx.beginPath();
    ctx.arc(x * w, y * w, r * w, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(150,205,225,0.75)";
    ctx.beginPath();
    ctx.arc((x - r * 0.3) * w, (y - r * 0.3) * w, r * w * 0.26, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

async function draw(phone: ShopPhone) {
  const scene = document.createElement("canvas");
  scene.width = W;
  scene.height = H;
  const back = scene.getContext("2d");
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!back || !ctx) return "";

  const shade = shadeOf(phone.color);
  const wall = back.createLinearGradient(0, 0, W * 0.4, H);
  wall.addColorStop(0, css(mix(shade, [246, 250, 252], 0.86)));
  wall.addColorStop(1, css(mix(shade, [206, 222, 230], 0.6)));
  back.fillStyle = wall;
  back.fillRect(0, 0, W, H);
  drawPhone(back, phone);
  // Standing a little behind the glass: slightly out of focus.
  const far = document.createElement("canvas");
  far.width = W / 5;
  far.height = H / 5;
  const small = far.getContext("2d");
  if (small) {
    small.imageSmoothingQuality = "high";
    small.drawImage(scene, 0, 0, far.width, far.height);
    back.globalAlpha = 0.62;
    back.imageSmoothingQuality = "high";
    back.drawImage(far, 0, 0, W, H);
    back.globalAlpha = 1;
  }

  // Each flute is a lens: it shows a wider slice of the scene, squeezed.
  const flute = W / FLUTES;
  for (let i = 0; i < FLUTES; i += 1) {
    const x = i * flute;
    const steps = 9;
    for (let s = 0; s < steps; s += 1) {
      const t = (s + 0.5) / steps - 0.5;
      const from = x + flute / 2 + Math.sin(t * Math.PI) * flute * 0.86;
      const slice = flute / steps;
      ctx.drawImage(scene, Math.max(0, Math.min(W - slice, from)), 0, slice, H, x + s * slice, 0, slice + 0.6, H);
    }
    const shine = ctx.createLinearGradient(x, 0, x + flute, 0);
    shine.addColorStop(0, "rgba(6,34,45,0.16)");
    shine.addColorStop(0.16, "rgba(255,255,255,0.34)");
    shine.addColorStop(0.5, "rgba(255,255,255,0.04)");
    shine.addColorStop(0.92, "rgba(6,34,45,0.06)");
    shine.addColorStop(1, "rgba(6,34,45,0.2)");
    ctx.fillStyle = shine;
    ctx.fillRect(x, 0, flute, H);
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.86));
  return blob ? URL.createObjectURL(blob) : "";
}

const drawn = new Map<string, Promise<string>>();

export function glassArt(phone: ShopPhone) {
  const look = [shadeOf(phone.color), JSON.stringify(cameraOf(phone))].join("|");
  let art = drawn.get(look);
  if (!art) {
    art = draw(phone).catch(() => "");
    drawn.set(look, art);
  }
  return art;
}
