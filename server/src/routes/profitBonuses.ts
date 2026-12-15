import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";

/** Owner-only: extra profit by brand (Vivo / Oppo / Apple / Others) with a note. */
export const profitBonusesRouter = Router();

export const BONUS_BRANDS = ["VIVO", "OPPO", "APPLE", "OTHERS"] as const;

const createSchema = z.object({
  brand: z.enum(BONUS_BRANDS),
  amount: z.coerce.number().positive("Write an amount").max(100_000_000),
  note: z.string().trim().max(200).optional(),
});

profitBonusesRouter.post("/", async (req, res, next) => {
  try {
    const body = createSchema.parse(req.body);
    const row = await prisma.profitBonus.create({
      data: {
        brand: body.brand,
        amount: Math.round(body.amount * 100) / 100,
        note: body.note || null,
        createdByName: req.user?.name ?? null,
      },
    });
    res.status(201).json({ data: { id: row.id } });
  } catch (error) {
    next(error);
  }
});

profitBonusesRouter.delete("/:id", async (req, res, next) => {
  try {
    await prisma.profitBonus.deleteMany({ where: { id: req.params.id } });
    res.json({ data: { ok: true } });
  } catch (error) {
    next(error);
  }
});
