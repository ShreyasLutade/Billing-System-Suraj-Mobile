import { Router } from "express";
import { randomUUID } from "crypto";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAdmin } from "../middleware/auth";
import { istDateString } from "../lib/ist";
import { attachPhotos, cleanPhotoIds } from "../services/photoStore";
import { buildDueStatementFrom, type CustomerDue } from "../services/customerDue";
import { getPersonDue, personDues, personPhone } from "../services/personDue";
import {
  DueMoveError,
  addBillCharge,
  editBillCharge,
  editBillPayment,
  payBill,
  undoBillCharge,
  undoBillPayment,
} from "../services/dueMoves";

/**
 * A customer's combined ledger ("p-<10 digits>" in place of a bill id):
 * every due of that number in one place. Same URLs as a single due, so the
 * due page works on both. Anything else falls through to the dues routes.
 */
export const duePersonRouter = Router();

type Req = Parameters<Parameters<typeof duePersonRouter.get>[1]>[0];
const phoneOf = (req: Req) => personPhone(String(req.params.pid)) as string;
const isAdmin = (req: Req) => req.user?.role === "ADMIN";
const round = (value: number) => Number(value.toFixed(2));

duePersonRouter.use("/:pid", (req, _res, next) => {
  next(personPhone(req.params.pid) ? undefined : "router");
});

function midday(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

/** YYYY-MM-DD (IST) → when it happened: today = now, earlier = midday; null = future. */
function entryDate(value: string | null | undefined): Date | null {
  const today = istDateString(new Date());
  if (!value || value === today) return new Date();
  if (value > today) return null;
  return new Date(`${value}T12:00:00.000+05:30`);
}

async function sendPerson(req: Req, res: { json: (body: unknown) => void; status: (code: number) => { json: (body: unknown) => void } }) {
  const data = await getPersonDue(phoneOf(req), isAdmin(req));
  if (!data) {
    res.status(404).json({ error: "No dues for this number" });
    return;
  }
  res.json({ data });
}

function fail(error: unknown, res: { status: (code: number) => { json: (body: unknown) => void } }) {
  if (error instanceof DueMoveError) {
    res.status(400).json({ error: error.message });
    return true;
  }
  return false;
}

duePersonRouter.get("/:pid", async (req, res, next) => {
  try {
    await sendPerson(req, res);
  } catch (error) {
    next(error);
  }
});

duePersonRouter.get("/:pid/statement", async (req, res, next) => {
  try {
    const data = await getPersonDue(phoneOf(req), isAdmin(req));
    if (!data) {
      res.status(404).json({ error: "No dues for this number" });
      return;
    }
    const statement = await buildDueStatementFrom(data as unknown as CustomerDue);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${statement.filename}"`);
    res.send(statement.pdf);
  } catch (error) {
    next(error);
  }
});

const settleSchema = z.object({
  mode: z.enum(["full", "custom"]).default("full"),
  method: z.enum(["cash", "online", "card", "na"]),
  amount: z.number().positive().optional(),
  nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  note: z.string().trim().max(200).optional().nullable(),
  photoIds: z.array(z.string()).max(8).optional(),
});

/**
 * "You got" on the combined ledger: the oldest bill is cleared first, then
 * the next. More than everything owed stays as advance on the newest due.
 * The parts share a groupId so they show (and undo) as one entry.
 */
duePersonRouter.patch("/:pid/settle", requireAdmin, async (req, res, next) => {
  try {
    const parsed = settleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid payment details" });
      return;
    }
    const dues = await personDues(phoneOf(req), true);
    if (!dues.length) {
      res.status(404).json({ error: "No dues for this number" });
      return;
    }
    const owing = dues.filter((d) => d.pending > 0.005);
    const totalOwed = round(owing.reduce((sum, d) => sum + d.pending, 0));
    const amount = round(parsed.data.mode === "full" ? totalOwed : parsed.data.amount || 0);
    if (amount <= 0) {
      res.status(400).json({ error: "Enter the amount you got" });
      return;
    }
    const paidAt = entryDate(parsed.data.paidAt);
    if (!paidAt) {
      res.status(400).json({ error: "The date can't be in the future" });
      return;
    }

    // Oldest bill first; the extra (if any) goes on the newest due.
    const parts: Array<{ billId: string; amount: number }> = [];
    let left = amount;
    for (const due of owing) {
      if (left <= 0.005) break;
      const take = round(Math.min(left, due.pending));
      parts.push({ billId: due.id, amount: take });
      left = round(left - take);
    }
    if (left > 0.005) {
      const target = owing.at(-1)?.id ?? dues.at(-1)!.id;
      const part = parts.find((p) => p.billId === target);
      if (part) part.amount = round(part.amount + left);
      else parts.push({ billId: target, amount: left });
    }

    const groupId = parts.length > 1 ? randomUUID() : null;
    const photoIds = cleanPhotoIds(parsed.data.photoIds);
    const nextDueDate = parsed.data.nextDueDate ? midday(parsed.data.nextDueDate) : null;
    await prisma.$transaction(async (tx) => {
      let first: string | null = null;
      for (const part of parts) {
        const bill = await tx.bill.findUniqueOrThrow({ where: { id: part.billId } });
        const id = randomUUID();
        first ??= id;
        await payBill(tx, bill, {
          id,
          amount: part.amount,
          method: parsed.data.method,
          paidAt,
          note: parsed.data.note?.trim() || null,
          nextDueDate,
          groupId,
        });
      }
      if (first) await attachPhotos(tx, photoIds, { type: "DUE_PAYMENT", id: first });
    });
    await sendPerson(req, res);
  } catch (error) {
    if (!fail(error, res)) next(error);
  }
});

const giveSchema = z.object({
  amount: z.number().positive().max(10_000_000),
  note: z.string().trim().max(200).optional().nullable(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  givenAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  photoIds: z.array(z.string()).max(8).optional(),
});

/** "You gave" on the combined ledger: added to their newest open due. */
duePersonRouter.post("/:pid/charges", requireAdmin, async (req, res, next) => {
  try {
    const parsed = giveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Enter the amount you gave" });
      return;
    }
    const dues = await personDues(phoneOf(req), true);
    const target = dues.filter((d) => d.pending > 0.005).at(-1) ?? dues.at(-1);
    if (!target) {
      res.status(404).json({ error: "No dues for this number" });
      return;
    }
    const givenAt = entryDate(parsed.data.givenAt);
    if (!givenAt) {
      res.status(400).json({ error: "The date can't be in the future" });
      return;
    }
    const photoIds = cleanPhotoIds(parsed.data.photoIds);
    const chargeId = randomUUID();
    await prisma.$transaction(async (tx) => {
      const bill = await tx.bill.findUniqueOrThrow({ where: { id: target.id } });
      await addBillCharge(tx, bill, {
        id: chargeId,
        amount: parsed.data.amount,
        note: parsed.data.note?.trim() || null,
        givenAt,
        dueDate: parsed.data.dueDate ? midday(parsed.data.dueDate) : null,
        createdByName: req.user?.name ?? null,
      });
      await attachPhotos(tx, photoIds, { type: "DUE_CHARGE", id: chargeId });
    });
    await sendPerson(req, res);
  } catch (error) {
    if (!fail(error, res)) next(error);
  }
});

const editPaymentSchema = z.object({
  amount: z.number().positive().max(100_000_000),
  method: z.enum(["cash", "online", "card", "na"]),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  note: z.string().trim().max(200).optional().nullable(),
});

/** Same day as before keeps the old time (so the order of entries holds). */
function movedAt(value: string | null | undefined, old: Date | null | undefined): Date | null {
  if (!value) return null;
  if (old && istDateString(old) === value) return old;
  return entryDate(value);
}

/** Edit any "You got" (one that was split over several bills can only be deleted). */
duePersonRouter.put("/:pid/payments/:entryId", requireAdmin, async (req, res, next) => {
  try {
    const parsed = editPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Enter the amount you got" });
      return;
    }
    const dues = await personDues(phoneOf(req), true);
    const parts = await prisma.duePayment.findMany({
      where: {
        billId: { in: dues.map((d) => d.id) },
        OR: [{ id: req.params.entryId }, { groupId: req.params.entryId }],
      },
      select: { id: true, billId: true, paidAt: true },
    });
    if (!parts.length) {
      res.status(404).json({ error: "Payment not found" });
      return;
    }
    if (parts.length > 1) {
      res.status(400).json({ error: "This payment was split over several bills. Delete it and add it again." });
      return;
    }
    const part = parts[0];
    const paidAt = movedAt(parsed.data.paidAt, part.paidAt);
    if (parsed.data.paidAt && !paidAt) {
      res.status(400).json({ error: "The date can't be in the future" });
      return;
    }
    await prisma.$transaction((tx) =>
      editBillPayment(tx, part.billId, part.id, {
        amount: parsed.data.amount,
        method: parsed.data.method,
        paidAt,
        note: parsed.data.note?.trim() || null,
      }),
    );
    await sendPerson(req, res);
  } catch (error) {
    if (!fail(error, res)) next(error);
  }
});

/** Edit any "You gave". */
duePersonRouter.put("/:pid/charges/:chargeId", requireAdmin, async (req, res, next) => {
  try {
    const parsed = giveSchema.omit({ photoIds: true }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Enter the amount you gave" });
      return;
    }
    const dues = await personDues(phoneOf(req), true);
    const charge = await prisma.dueCharge.findFirst({
      where: { id: req.params.chargeId, billId: { in: dues.map((d) => d.id) } },
      select: { id: true, billId: true, givenAt: true },
    });
    if (!charge) {
      res.status(404).json({ error: "Entry not found" });
      return;
    }
    const givenAt = movedAt(parsed.data.givenAt, charge.givenAt);
    if (parsed.data.givenAt && !givenAt) {
      res.status(400).json({ error: "The date can't be in the future" });
      return;
    }
    await prisma.$transaction((tx) =>
      editBillCharge(tx, charge.billId, charge.id, {
        amount: parsed.data.amount,
        note: parsed.data.note?.trim() || null,
        givenAt,
        dueDate: parsed.data.dueDate ? midday(parsed.data.dueDate) : null,
      }),
    );
    await sendPerson(req, res);
  } catch (error) {
    if (!fail(error, res)) next(error);
  }
});

/** Delete any "You got" (all its parts, if it was split over bills). */
duePersonRouter.delete("/:pid/payments/:entryId", requireAdmin, async (req, res, next) => {
  try {
    const dues = await personDues(phoneOf(req), true);
    const parts = await prisma.duePayment.findMany({
      where: {
        billId: { in: dues.map((d) => d.id) },
        OR: [{ id: req.params.entryId }, { groupId: req.params.entryId }],
      },
      select: { id: true, billId: true },
    });
    if (!parts.length) {
      res.status(404).json({ error: "Payment not found" });
      return;
    }
    await prisma.$transaction(async (tx) => {
      for (const part of parts) await undoBillPayment(tx, part.billId, part.id);
    });
    await sendPerson(req, res);
  } catch (error) {
    if (!fail(error, res)) next(error);
  }
});

/** Delete any "You gave". */
duePersonRouter.delete("/:pid/charges/:chargeId", requireAdmin, async (req, res, next) => {
  try {
    const dues = await personDues(phoneOf(req), true);
    const charge = await prisma.dueCharge.findFirst({
      where: { id: req.params.chargeId, billId: { in: dues.map((d) => d.id) } },
      select: { id: true, billId: true },
    });
    if (!charge) {
      res.status(404).json({ error: "Entry not found" });
      return;
    }
    await prisma.$transaction((tx) => undoBillCharge(tx, charge.billId, charge.id));
    await sendPerson(req, res);
  } catch (error) {
    if (!fail(error, res)) next(error);
  }
});

/** New promised date for everything they still owe. */
duePersonRouter.patch("/:pid/due-date", requireAdmin, async (req, res, next) => {
  try {
    const parsed = z
      .object({ dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Pick a valid date" });
      return;
    }
    const dues = await personDues(phoneOf(req), true);
    await prisma.bill.updateMany({
      where: { id: { in: dues.filter((d) => d.pending > 0.005).map((d) => d.id) } },
      data: { dueDate: parsed.data.dueDate ? midday(parsed.data.dueDate) : null },
    });
    await sendPerson(req, res);
  } catch (error) {
    next(error);
  }
});
