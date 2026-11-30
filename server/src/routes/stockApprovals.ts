import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAdmin } from "../middleware/auth";
import { PENDING_STATUS } from "../lib/stockApproval";
import { applyPendingReturnCredits } from "../services/productReturns";

/**
 * Stock added by staff waits for an admin: it is not in stock, can't be sold
 * and doesn't count in supplier dues until approved. Rejecting removes it.
 */
export const stockApprovalsRouter = Router();

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Admin: how much is waiting (for the popup / menu badge). Staff: their own. */
stockApprovalsRouter.get("/count", async (req, res, next) => {
  try {
    const admin = req.user?.role === "ADMIN";
    const where = {
      pendingApproval: true,
      ...(admin ? {} : { createdByUserId: req.user?.id ?? "-" }),
    };
    const [batches, units, latest] = await Promise.all([
      prisma.purchase.count({ where }),
      prisma.stockItem.count({
        where: { status: PENDING_STATUS, purchaseItem: { purchase: where } },
      }),
      prisma.purchase.findFirst({
        where,
        orderBy: { createdAt: "desc" },
        select: { createdAt: true, createdByName: true },
      }),
    ]);
    res.json({
      data: {
        batches,
        units,
        latestAt: latest?.createdAt.toISOString() ?? null,
        latestBy: latest?.createdByName ?? null,
      },
    });
  } catch (error) {
    next(error);
  }
});

/** Admin: everything waiting, newest first, one entry per stock entry. */
stockApprovalsRouter.get("/", requireAdmin, async (_req, res, next) => {
  try {
    const purchases = await prisma.purchase.findMany({
      where: { pendingApproval: true },
      orderBy: { createdAt: "desc" },
      include: {
        supplier: { select: { id: true, name: true } },
        items: {
          include: {
            stockItem: {
              select: {
                id: true,
                kind: true,
                condition: true,
                platform: true,
                mobileName: true,
                storage: true,
                ram: true,
                color: true,
                imei: true,
                serialNumber: true,
                purchasePrice: true,
                receivedAccessories: true,
              },
            },
          },
        },
      },
    });
    res.json({
      data: purchases.map((p) => {
        const units = p.items.map((i) => i.stockItem);
        const accessory = p.note === "ACCESSORIES" || units.every((u) => u.kind === "ACCESSORY");
        return {
          id: p.id,
          kind: accessory ? "ACCESSORY" : "MOBILE",
          condition: p.condition,
          supplierId: p.supplier.id,
          supplierName: p.supplier.name,
          createdAt: p.createdAt.toISOString(),
          createdByName: p.createdByName,
          total: round2(p.totalAmount),
          units,
        };
      }),
    });
  } catch (error) {
    next(error);
  }
});

const idsSchema = z.object({ purchaseIds: z.array(z.string().min(1)).min(1).max(500) });

/** Admin: approve entries; their units go into stock and count for the supplier. */
stockApprovalsRouter.post("/approve", requireAdmin, async (req, res, next) => {
  try {
    const parsed = idsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Select what to approve" });
      return;
    }
    const purchases = await prisma.purchase.findMany({
      where: { id: { in: parsed.data.purchaseIds }, pendingApproval: true },
      select: { id: true, supplierId: true },
    });
    let units = 0;
    await prisma.$transaction(async (tx) => {
      for (const p of purchases) {
        const result = await tx.stockItem.updateMany({
          where: { status: PENDING_STATUS, purchaseItem: { purchaseId: p.id } },
          data: { status: "AVAILABLE" },
        });
        units += result.count;
        await tx.purchase.update({ where: { id: p.id }, data: { pendingApproval: false } });
      }
      // Return credit / advance waiting with the supplier pays the new stock.
      for (const supplierId of new Set(purchases.map((p) => p.supplierId))) {
        await applyPendingReturnCredits(tx, supplierId);
      }
    });
    res.json({ data: { approved: purchases.length, units } });
  } catch (error) {
    next(error);
  }
});

/** Admin: reject entries; the units are removed (nothing reaches stock). */
stockApprovalsRouter.post("/reject", requireAdmin, async (req, res, next) => {
  try {
    const parsed = idsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Select what to reject" });
      return;
    }
    const purchases = await prisma.purchase.findMany({
      where: { id: { in: parsed.data.purchaseIds }, pendingApproval: true },
      select: { id: true, items: { select: { stockItemId: true } } },
    });
    let units = 0;
    await prisma.$transaction(async (tx) => {
      for (const p of purchases) {
        const ids = p.items.map((i) => i.stockItemId);
        await tx.purchaseItem.deleteMany({ where: { purchaseId: p.id } });
        const removed = await tx.stockItem.deleteMany({
          where: { id: { in: ids }, status: PENDING_STATUS },
        });
        units += removed.count;
        await tx.supplierPayment.deleteMany({ where: { purchaseId: p.id } });
        await tx.purchase.delete({ where: { id: p.id } });
      }
    });
    res.json({ data: { rejected: purchases.length, units } });
  } catch (error) {
    next(error);
  }
});
