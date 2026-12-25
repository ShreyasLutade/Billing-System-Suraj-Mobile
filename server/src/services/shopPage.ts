import fs from "fs";
import path from "path";
import type { Request } from "express";
import { phoneSpec, shopInfo, shopPhone } from "./shopfront";

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function siteOrigin(req: Request) {
  const fixed = process.env.PUBLIC_SITE_URL?.trim().replace(/\/+$/, "");
  if (fixed) return fixed;
  const proto = (req.get("x-forwarded-proto") || req.protocol).split(",")[0].trim();
  return `${proto}://${req.get("host")}`;
}

type Chunk = { file: string; css?: string[]; assets?: string[]; imports?: string[] };

/** Tags that load the website's own files with the page, not one after another. */
async function preloads(indexFile: string) {
  try {
    const file = path.join(path.dirname(indexFile), ".vite", "manifest.json");
    const manifest = JSON.parse(await fs.promises.readFile(file, "utf8")) as Record<string, Chunk>;
    const page = manifest["src/shop/ShopApp.tsx"];
    const scripts = [page.file, ...(page.imports ?? []).map((name) => manifest[name].file)];
    const asset = (part: string) => page.assets?.find((name) => name.includes(part));
    const font = asset("anek-latin");
    const film = asset("opening");
    return [
      ...(page.css ?? []).map((name) => `<link rel="stylesheet" href="/${name}" />`),
      ...scripts.map((name) => `<link rel="modulepreload" href="/${name}" />`),
      font && `<link rel="preload" href="/${font}" as="font" type="font/woff2" crossorigin />`,
      film && `<link rel="preload" href="/${film}" as="fetch" crossorigin />`,
      `<link rel="preload" href="/api/shop" as="fetch" crossorigin />`,
    ]
      .filter(Boolean)
      .join("\n    ");
  } catch {
    return ""; // Only slower without them.
  }
}

async function readTemplate(indexFile: string) {
  const [html, tags] = await Promise.all([fs.promises.readFile(indexFile, "utf8"), preloads(indexFile)]);
  return html
    .replace(/<link[^>]*fonts\.(googleapis|gstatic)\.com[^>]*>\s*/g, "")
    .replace(/(<meta name="theme-color" content=")[^"]*/, "$1#020d13")
    .replace("</head>", () => `  ${tags}\n  </head>`);
}

let template: Promise<string> | null = null;

/**
 * index.html for the customer website, with the title and link preview of the
 * shop, or of the phone when its link is shared (WhatsApp reads only this).
 */
export async function shopPageHtml(req: Request, indexFile: string) {
  template ??= readTemplate(indexFile);
  const html = await template;
  const shop = shopInfo();
  const origin = siteOrigin(req);
  const id = /^\/shop\/([a-z0-9]{10,40})\/?$/i.exec(req.path)?.[1];
  const found = id ? await shopPhone(id) : null;

  let title = `${shop.name}, Balaghat · New and second-hand phones in our shop`;
  let description = "See the phones in our shop right now. New and second hand. Ask on WhatsApp.";
  let image = `${origin}/shop-preview.jpg`;
  if (found) {
    const { phone, sold } = found;
    title = `${phone.name} · ${shop.name}`;
    description = `${phoneSpec(phone)} · ${phone.condition === "NEW" ? "New" : "Second hand"} · ${
      sold ? "Sold. See the phones we have now." : "In our shop now. Ask on WhatsApp."
    }`;
    if (phone.photos[0]) image = `${origin}/api/shop/photos/${phone.photos[0]}.jpg?size=preview`;
  }
  const url = `${origin}${id && found ? `/shop/${id}` : "/shop"}`;
  const store = {
    "@context": "https://schema.org",
    "@type": "MobilePhoneStore",
    name: shop.name,
    url: `${origin}/shop`,
    telephone: `+91${shop.phone}`,
    address: { "@type": "PostalAddress", streetAddress: shop.address, addressCountry: "IN" },
    sameAs: [`https://www.instagram.com/${shop.instagram}`],
  };
  const e = escapeHtml;
  const head = `<title>${e(title)}</title>
    <meta name="description" content="${e(description)}" />
    <link rel="canonical" href="${e(url)}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${e(shop.name)}" />
    <meta property="og:title" content="${e(title)}" />
    <meta property="og:description" content="${e(description)}" />
    <meta property="og:url" content="${e(url)}" />
    <meta property="og:image" content="${e(image)}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <script type="application/ld+json">${JSON.stringify(store).replace(/</g, "\\u003c")}</script>`;
  return html.replace(/<title>[\s\S]*?<\/title>/, () => head);
}
