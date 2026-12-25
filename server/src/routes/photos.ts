import { Router } from "express";
import fs from "fs";
import path from "path";
import multer from "multer";
import JSZip from "jszip";
import { requireAdmin } from "../middleware/auth";
import {
  PhotoError,
  discardTempPhoto,
  listPhotoFiles,
  photoFile,
  photoUsage,
  savePhoto,
  sendPhoto,
} from "../services/photoStore";
import { istDateString } from "../lib/ist";

export const photosRouter = Router();

/** Phones send already-shrunk JPEGs; this only stops runaway uploads. */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
});

/** Upload one photo (field "photo"). Returns its id to save with the entry. */
photosRouter.post("/", (req, res, next) => {
  upload.single("photo")(req, res, async (err: unknown) => {
    try {
      if (err) {
        const tooBig = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE";
        res.status(400).json({ error: tooBig ? "Photo is too large (max 25 MB)" : "Upload failed" });
        return;
      }
      if (!req.file?.buffer?.length) {
        res.status(400).json({ error: "Choose a photo" });
        return;
      }
      const saved = await savePhoto(req.file.buffer, req.user);
      res.status(201).json({ data: saved });
    } catch (error) {
      if (error instanceof PhotoError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      next(error);
    }
  });
});

/** Admin: how much space photos use. */
photosRouter.get("/usage", requireAdmin, async (_req, res, next) => {
  try {
    res.json({ data: await photoUsage() });
  } catch (error) {
    next(error);
  }
});

/** Admin: every photo in one zip (streamed, so it works for thousands). */
photosRouter.get("/backup", requireAdmin, async (_req, res, next) => {
  try {
    const files = await listPhotoFiles();
    const zip = new JSZip();
    const manifest: Array<{ id: string; sha256: string; missing?: boolean }> = [];
    for (const row of files) {
      if (fs.existsSync(row.file)) {
        zip.file(`photos/${path.basename(row.file)}`, fs.createReadStream(row.file));
        manifest.push({ id: row.id, sha256: row.sha256 });
      } else {
        manifest.push({ id: row.id, sha256: row.sha256, missing: true });
      }
    }
    zip.file("photos/manifest.json", JSON.stringify(manifest, null, 2));
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="SurajMobile-Photos-${istDateString()}.zip"`,
    );
    zip
      .generateNodeStream({ type: "nodebuffer", streamFiles: true, compression: "STORE" })
      .on("error", (error) => {
        console.error("[photos] backup zip failed:", error);
        res.destroy(error);
      })
      .pipe(res);
  } catch (error) {
    next(error);
  }
});

/** The photo (or ?size=thumb). Ids never change content, so it caches well. */
photosRouter.get("/:id", async (req, res, next) => {
  try {
    const size = req.query.size === "thumb" ? "thumb" : "full";
    const file = await photoFile(req.params.id, size).catch(() => null);
    if (!file) {
      res.status(404).json({ error: "Photo not found" });
      return;
    }
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    await sendPhoto(req, res, file);
  } catch (error) {
    next(error);
  }
});

/** Remove an upload that was not saved with an entry (the ✕ on a new photo). */
photosRouter.delete("/:id", async (req, res, next) => {
  try {
    await discardTempPhoto(req.params.id);
    res.json({ data: { ok: true } });
  } catch (error) {
    next(error);
  }
});
