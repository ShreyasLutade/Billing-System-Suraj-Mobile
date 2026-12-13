import { Router } from "express";
import { z } from "zod";
import { requireAdmin } from "../middleware/auth";
import { isDayBookOn, setDayBookOn } from "../lib/appSettings";

/** Shop-wide switches. Everyone can read them (New Bill needs them); admins change them. */
export const settingsRouter = Router();

settingsRouter.get("/day-book", async (_req, res, next) => {
  try {
    res.json({ data: { on: await isDayBookOn() } });
  } catch (error) {
    next(error);
  }
});

settingsRouter.put("/day-book", requireAdmin, async (req, res, next) => {
  try {
    const parsed = z.object({ on: z.boolean() }).safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "Send on: true or false" });
      return;
    }
    await setDayBookOn(parsed.data.on, req.user?.name);
    res.json({ data: { on: parsed.data.on } });
  } catch (error) {
    next(error);
  }
});
