/** The brands' own advertisement pictures, shown until the shop adds its own photos. */
import type { ShopPhone } from "./data";

const FILES = import.meta.glob("./stock/*.webp", { eager: true, query: "?url", import: "default" }) as Record<
  string,
  string
>;
const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/\+/g, "plus")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
const BY_NAME = new Map(Object.entries(FILES).map(([path, url]) => [path.slice("./stock/".length, -".webp".length), url]));

/** The picture in this colour, or else the same model in another one. */
export function stockPhoto(phone: ShopPhone): string | undefined {
  const model = `${slug(phone.brand)}_${slug(phone.name.replace(/[^a-z0-9+]/gi, ""))}`;
  const exact = BY_NAME.get(slug(`${model}_${phone.color}`));
  if (exact) return exact;
  // Some makers give only one picture for a model.
  if (BY_NAME.has(model)) return BY_NAME.get(model);
  for (const [name, url] of BY_NAME) if (name.startsWith(`${model}_`)) return url;
}
