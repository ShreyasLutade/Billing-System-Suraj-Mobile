import { Router } from "express";
import sharp from "sharp";
import { runWithTenant } from "../lib/tenant";
import { photoFile, sendPhoto } from "../services/photoStore";
import { shopInfo, shopPhone, shopfront } from "../services/shopfront";

/** The customer website's data. No login: read-only, public fields only. */
export const shopRouter = Router();

// Always the real shop: a demo login's token must not fill the shared cache.
shopRouter.use((_req, _res, next) => runWithTenant(false, next));

shopRouter.get("/", async (_req, res, next) => {
  try {
    const { phones } = await shopfront();
    res.set("Cache-Control", "public, max-age=15");
    res.json({ data: { shop: shopInfo(), phones } });
  } catch (error) {
    next(error);
  }
});

shopRouter.get("/phones/:id", async (req, res, next) => {
  try {
    const found = await shopPhone(req.params.id);
    if (!found) {
      res.status(404).json({ error: "Phone not found" });
      return;
    }
    res.json({ data: found });
  } catch (error) {
    next(error);
  }
});

/** Sizes made on request; the last ones used are kept in memory. */
const MADE_LIMIT = 80;
const made = new Map<string, Promise<Buffer>>();

function cardImage(file: string) {
  return sharp(file)
    .resize({ width: 720, height: 960, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 76 })
    .toBuffer();
}

/** Link preview for WhatsApp: the whole photo over a blurred copy of itself. */
async function previewImage(file: string) {
  const [back, front] = await Promise.all([
    sharp(file).resize(1200, 630, { fit: "cover" }).blur(36).modulate({ brightness: 0.62 }).toBuffer(),
    sharp(file).resize(1120, 590, { fit: "inside" }).toBuffer(),
  ]);
  return sharp(back).composite([{ input: front, gravity: "centre" }]).jpeg({ quality: 80 }).toBuffer();
}

shopRouter.get("/photos/:id", async (req, res, next) => {
  try {
    const id = req.params.id.replace(/\.(webp|jpg)$/, "");
    // Only photos of phones listed right now; never bills, khata or exchange photos.
    const { photoIds } = await shopfront();
    const file = photoIds.has(id) ? await photoFile(id, "full").catch(() => null) : null;
    if (!file) {
      res.status(404).json({ error: "Photo not found" });
      return;
    }
    res.set("Cache-Control", "public, max-age=604800, immutable");
    const size = req.query.size;
    if (size !== "card" && size !== "preview") {
      await sendPhoto(req, res, file);
      return;
    }
    const key = `${id}:${size}`;
    let image = made.get(key);
    made.delete(key);
    if (!image) {
      image = size === "card" ? cardImage(file) : previewImage(file);
      image.catch(() => made.delete(key));
    }
    made.set(key, image);
    if (made.size > MADE_LIMIT) made.delete(made.keys().next().value!);
    res.type(size === "card" ? "image/webp" : "image/jpeg").send(await image);
  } catch (error) {
    next(error);
  }
});
