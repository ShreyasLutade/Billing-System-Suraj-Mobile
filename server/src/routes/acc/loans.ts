import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import { istDateString } from "../../lib/ist";
import { loanEntriesView, loanSummary, syncInterest } from "../../lib/loans";

/** Loans taken by the owner (admin only): lenders, money taken, payments, interest. */
export const accLoansRouter = Router();

const dateField = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional();

/** yyyy-mm-dd → noon (IST) of that day; today (or empty) → now. */
function entryDate(day?: string) {
  if (!day || day >= istDateString()) return new Date();
  return new Date(`${day}T12:00:00+05:30`);
}

const lenderSchema = z.object({
  name: z.string().trim().min(1, "Enter the name").max(80),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, "").slice(-10))
    .refine((v) => v === "" || v.length === 10, "Enter a 10-digit mobile number"),
  note: z.string().trim().max(300).default(""),
});

const entrySchema = z.object({
  kind: z.enum(["BORROW", "PAY_PRINCIPAL", "PAY_INTEREST"]),
  amount: z.coerce.number().gt(0, "Enter the amount").max(100_000_000),
  ratePct: z.coerce.number().min(0).max(100).default(0),
  date: dateField,
  note: z.string().trim().max(300).default(""),
});

function firstError(error: z.ZodError) {
  const flat = error.flatten();
  return Object.values(flat.fieldErrors).flat()[0] || flat.formErrors[0] || "Check the details";
}

async function lenderView(id: string) {
  const lender = await prisma.accLender.findUnique({ where: { id } });
  if (!lender) return null;
  const entries = await syncInterest(id);
  return { ...lender, summary: loanSummary(entries), entries: loanEntriesView(entries) };
}

accLoansRouter.get("/loans", async (_req, res, next) => {
  try {
    const lenders = await prisma.accLender.findMany({ orderBy: { createdAt: "desc" } });
    const rows = [];
    for (const l of lenders) {
      const entries = await syncInterest(l.id);
      const last = entries.reduce<Date | null>((m, e) => (!m || e.date > m ? e.date : m), null);
      rows.push({ id: l.id, name: l.name, phone: l.phone, note: l.note, lastEntryAt: last, summary: loanSummary(entries) });
    }
    // Most owed first; fully paid ones at the end.
    rows.sort((a, b) => Number(b.summary.total > 0) - Number(a.summary.total > 0) || b.summary.total - a.summary.total);
    res.json({ data: rows });
  } catch (error) {
    next(error);
  }
});

/** New lender, optionally with the first money taken. */
accLoansRouter.post("/loans", async (req, res, next) => {
  try {
    const parsed = lenderSchema
      .extend({
        amount: z.coerce.number().min(0).max(100_000_000).default(0),
        ratePct: z.coerce.number().min(0).max(100).default(0),
        date: dateField,
      })
      .safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: firstError(parsed.error) });
    const { name, phone, note, amount, ratePct, date } = parsed.data;
    const lender = await prisma.accLender.create({
      data: {
        name,
        phone,
        note,
        ...(amount > 0
          ? { entries: { create: { kind: "BORROW", amount, ratePct, date: entryDate(date), createdByName: req.user?.name || null } } }
          : {}),
      },
    });
    res.status(201).json({ data: await lenderView(lender.id) });
  } catch (error) {
    next(error);
  }
});

accLoansRouter.get("/loans/:id", async (req, res, next) => {
  try {
    const view = await lenderView(req.params.id);
    if (!view) return void res.status(404).json({ error: "Not found" });
    res.json({ data: view });
  } catch (error) {
    next(error);
  }
});

accLoansRouter.put("/loans/:id", async (req, res, next) => {
  try {
    const parsed = lenderSchema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: firstError(parsed.error) });
    await prisma.accLender.update({ where: { id: req.params.id }, data: parsed.data });
    res.json({ data: await lenderView(req.params.id) });
  } catch (error) {
    next(error);
  }
});

accLoansRouter.delete("/loans/:id", async (req, res, next) => {
  try {
    await prisma.accLender.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

/** Money taken, or a payment towards the principal or the interest. */
accLoansRouter.post("/loans/:id/entries", async (req, res, next) => {
  try {
    const parsed = entrySchema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: firstError(parsed.error) });
    const input = parsed.data;
    const lender = await prisma.accLender.findUnique({ where: { id: req.params.id } });
    if (!lender) return void res.status(404).json({ error: "Not found" });

    if (input.kind !== "BORROW") {
      const s = loanSummary(await syncInterest(lender.id));
      const max = input.kind === "PAY_PRINCIPAL" ? s.principal : s.interestDue;
      if (input.amount > max + 0.01) {
        return void res.status(400).json({
          error:
            input.kind === "PAY_PRINCIPAL"
              ? `Only ₹${max.toLocaleString("en-IN")} of the loan is left to pay`
              : `Only ₹${max.toLocaleString("en-IN")} of interest is due`,
        });
      }
    }
    await prisma.accLoanEntry.create({
      data: {
        lenderId: lender.id,
        kind: input.kind,
        amount: Math.round(input.amount * 100) / 100,
        ratePct: input.kind === "BORROW" ? input.ratePct : 0,
        date: entryDate(input.date),
        note: input.note,
        createdByName: req.user?.name || null,
      },
    });
    res.status(201).json({ data: await lenderView(lender.id) });
  } catch (error) {
    next(error);
  }
});

/** Remove a wrong entry. Interest entries are automatic and follow the rest. */
accLoansRouter.delete("/loans/:id/entries/:entryId", async (req, res, next) => {
  try {
    const entry = await prisma.accLoanEntry.findFirst({ where: { id: req.params.entryId, lenderId: req.params.id } });
    if (!entry) return void res.status(404).json({ error: "Entry not found" });
    if (entry.kind === "INTEREST") {
      return void res.status(400).json({ error: "Interest is added automatically. Remove the money taken or the payment instead." });
    }
    await prisma.accLoanEntry.delete({ where: { id: entry.id } });
    res.json({ data: await lenderView(req.params.id) });
  } catch (error) {
    next(error);
  }
});
