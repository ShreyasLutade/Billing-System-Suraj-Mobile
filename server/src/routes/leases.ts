import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAdmin } from "../middleware/auth";
import { attachPhotos, cleanPhotoIds, photosByOwner } from "../services/photoStore";
import { istDateString } from "../lib/ist";

/** Stock phones given on lease (New Bill → Lease mobile). */
export const leasesRouter = Router();

const unitSelect = {
  id: true,
  mobileName: true,
  platform: true,
  color: true,
  storage: true,
  ram: true,
  imei: true,
  serialNumber: true,
  condition: true,
  purchasePrice: true,
} as const;

async function withDetails<T extends { id: string; stockItemId: string | null }>(leases: T[], isAdmin: boolean) {
  const [units, photos] = await Promise.all([
    prisma.stockItem.findMany({
      where: { id: { in: leases.map((l) => l.stockItemId).filter((v): v is string => Boolean(v)) } },
      select: unitSelect,
    }),
    photosByOwner("LEASE", leases.map((l) => l.id)),
  ]);
  const byId = new Map(units.map((u) => [u.id, u]));
  return leases.map((lease) => {
    const unit = lease.stockItemId ? byId.get(lease.stockItemId) ?? null : null;
    return {
      ...lease,
      unit: unit ? { ...unit, purchasePrice: isAdmin ? unit.purchasePrice : null } : null,
      photoIds: photos.get(lease.id) ?? [],
    };
  });
}

leasesRouter.get("/", async (req, res, next) => {
  try {
    const status = req.query.status === "RETURNED" ? "RETURNED" : req.query.status === "ALL" ? undefined : "ACTIVE";
    const leases = await prisma.lease.findMany({
      where: status ? { status } : {},
      orderBy: { leaseDate: "desc" },
      take: 500,
    });
    const counts = await prisma.lease.groupBy({ by: ["status"], _count: { _all: true } });
    res.json({
      data: {
        leases: await withDetails(leases, req.user?.role === "ADMIN"),
        active: counts.find((c) => c.status === "ACTIVE")?._count._all ?? 0,
        returned: counts.find((c) => c.status === "RETURNED")?._count._all ?? 0,
      },
    });
  } catch (error) {
    next(error);
  }
});

leasesRouter.get("/:id", async (req, res, next) => {
  try {
    const lease = await prisma.lease.findUnique({ where: { id: req.params.id } });
    if (!lease) {
      res.status(404).json({ error: "Lease not found" });
      return;
    }
    res.json({ data: (await withDetails([lease], req.user?.role === "ADMIN"))[0] });
  } catch (error) {
    next(error);
  }
});

const createSchema = z.object({
  customerName: z.string().trim().min(1, "Enter the name").max(100),
  customerPhone: z.string().trim().regex(/^\d{10}$/, "Enter a 10-digit mobile number"),
  /** A phone from stock (marked LEASED), or none when typed in. */
  stockItemId: z.string().trim().optional().nullable(),
  mobileName: z.string().trim().min(1, "Enter the mobile model").max(100),
  platform: z.enum(["IOS", "ANDROID"]),
  storage: z.string().trim().min(1, "Enter the storage").max(20),
  ram: z.string().trim().max(20).optional().nullable(),
  imei: z.string().trim().max(40).optional().nullable(),
  leaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the lease date"),
  amount: z.number().nonnegative().max(10_000_000).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  photoIds: z.array(z.string()).max(8).optional(),
});

leasesRouter.post("/", async (req, res, next) => {
  try {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Check the details" });
      return;
    }
    const data = parsed.data;
    if (data.leaseDate > istDateString(new Date())) {
      res.status(400).json({ error: "The lease date can't be in the future" });
      return;
    }
    const photoIds = cleanPhotoIds(data.photoIds);
    const lease = await prisma.$transaction(async (tx) => {
      // A phone from stock must still be in stock; it becomes LEASED.
      if (data.stockItemId) {
        const taken = await tx.stockItem.updateMany({
          where: { id: data.stockItemId, status: "AVAILABLE", kind: "MOBILE" },
          data: { status: "LEASED" },
        });
        if (taken.count !== 1) return null;
      }
      const created = await tx.lease.create({
        data: {
          customerName: data.customerName,
          customerPhone: data.customerPhone,
          stockItemId: data.stockItemId || null,
          mobileName: data.mobileName,
          platform: data.platform,
          storage: data.storage,
          ram: data.platform === "ANDROID" ? data.ram || "" : "",
          imei: data.imei || null,
          leaseDate: new Date(`${data.leaseDate}T12:00:00.000+05:30`),
          amount: data.amount ?? null,
          notes: data.notes || null,
          createdByUserId: req.user?.id ?? null,
          createdByName: req.user?.name ?? null,
        },
      });
      await attachPhotos(tx, photoIds, { type: "LEASE", id: created.id });
      return created;
    });
    if (!lease) {
      res.status(409).json({ error: "This mobile is no longer in stock" });
      return;
    }
    res.status(201).json({ data: lease });
  } catch (error) {
    next(error);
  }
});

/** Admin: the phone came back; it goes into stock again. */
leasesRouter.post("/:id/return", requireAdmin, async (req, res, next) => {
  try {
    const lease = await prisma.lease.findUnique({ where: { id: req.params.id } });
    if (!lease || lease.status !== "ACTIVE") {
      res.status(400).json({ error: "This lease is already closed" });
      return;
    }
    await prisma.$transaction([
      prisma.lease.update({
        where: { id: lease.id },
        data: { status: "RETURNED", returnedAt: new Date() },
      }),
      prisma.stockItem.updateMany({
        where: { id: lease.stockItemId ?? "-", status: "LEASED" },
        data: { status: "AVAILABLE" },
      }),
    ]);
    res.json({ data: { ok: true } });
  } catch (error) {
    next(error);
  }
});
