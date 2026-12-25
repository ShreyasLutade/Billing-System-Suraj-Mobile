import fs from "fs";
import path from "path";
import type { Request } from "express";
import { shop } from "./pdf";
import { findShopPhone, shopCatalog } from "./shopCatalog";

const esc = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The website page with its title and link preview filled in, so a phone
 * shared on WhatsApp shows its own name and photo.
 */
export async function shopPageHtml(req: Request, clientDist: string) {
  const html = await fs.promises.readFile(path.join(clientDist, "shop.html"), "utf8");
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol).split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  const origin = `${proto}://${host}`;
  const shopName = [shop.name, shop.nameSuffix].filter(Boolean).join(" ");
  let status = 200;
  let title = `${shopName} · New phones, old phones and accessories in Balaghat`;
  let description = `See what is in the shop right now and send an enquiry on WhatsApp. ${shop.address}.`;
  let image = `${origin}/shop-preview.jpg`;

  // Wholesale link: no price in the preview, and never in search results.
  const wholesale = /^\/shop\/w\//.test(req.path);
  const page = req.path.replace(/^\/shop\/w\/[^/]+/, "/shop");
  if (wholesale) title = `Wholesale · ${shopName}`;

  const [, type, id] = page.match(/^\/shop\/(m|a)\/([\w-]+)\/?$/) ?? [];
  if (type === "m") {
    const found = await findShopPhone(id);
    if (!found) status = 404;
    else {
      const p = found.phone;
      const spec = [p.ram && `${p.ram} RAM`, p.storage, p.color].filter(Boolean).join(" · ");
      title = `${p.name} (${p.condition === "new" ? "New" : "Old"}) · ${shopName}`;
      description = `${spec}. ${found.soldOut ? "Sold. See similar phones" : "In the shop now. Send an enquiry on WhatsApp"}.`;
      if (p.photos[0]) image = `${origin}/api/shop/photo/${p.photos[0]}/full`;
    }
  } else if (type === "a") {
    const item = (await shopCatalog()).items.find((i) => i.id === id);
    if (item) {
      title = `${item.name} · ${shopName}`;
      description = `${item.price && !wholesale ? `₹${item.price.toLocaleString("en-IN")}. ` : ""}In the shop now. Send an enquiry on WhatsApp.`;
      if (item.photos[0]) image = `${origin}/api/shop/photo/${item.photos[0]}/full`;
    }
  }

  const head = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(shopName)}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta property="og:url" content="${esc(origin + page)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    ...(wholesale ? [`<meta name="robots" content="noindex, nofollow" />`] : []),
  ].join("\n    ");
  return { status, html: html.replace(/<title>[\s\S]*?<\/title>/, () => head) };
}
