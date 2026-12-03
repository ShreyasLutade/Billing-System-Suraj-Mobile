import type { PrismaClient } from "@prisma/client";
import { applyPendingReturnCredits } from "./productReturns";

/**
 * The stock-approval feature was removed. Anything staff added that was still
 * waiting for approval goes into stock now (the same as an admin approving
 * it), so no unit is left hidden. Does nothing once nothing is waiting.
 */
export async function releasePendingStock(prisma: PrismaClient) {
  const waiting = await prisma.purchase.findMany({
    where: { pendingApproval: true },
    select: { id: true, supplierId: true },
  });
  const orphanUnits = await prisma.stockItem.count({ where: { status: "PENDING" } });
  if (!waiting.length && !orphanUnits) return { purchases: 0, units: 0 };
  return prisma.$transaction(async (tx) => {
    const units = await tx.stockItem.updateMany({
      where: { status: "PENDING" },
      data: { status: "AVAILABLE" },
    });
    await tx.purchase.updateMany({
      where: { pendingApproval: true },
      data: { pendingApproval: false },
    });
    for (const supplierId of new Set(waiting.map((p) => p.supplierId))) {
      await applyPendingReturnCredits(tx, supplierId);
    }
    return { purchases: waiting.length, units: units.count };
  });
}
