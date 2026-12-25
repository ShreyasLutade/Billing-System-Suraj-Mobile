import fs from "fs";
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

let template: Promise<string> | null = null;

/**
 * index.html for the customer website, with the title and link preview of the
 * shop, or of the phone when its link is shared (WhatsApp reads only this).
 */
export async function shopPageHtml(req: Request, indexFile: string) {
  template ??= fs.promises.readFile(indexFile, "utf8");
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
  return html
    .replace(/<title>[\s\S]*?<\/title>/, () => head)
    .replace(/<link[^>]*fonts\.googleapis\.com\/css2[^>]*>/, "")
    .replace(/(<meta name="theme-color" content=")[^"]*/, "$1#03141c");
}
