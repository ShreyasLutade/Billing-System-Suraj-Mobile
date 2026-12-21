import type { PrismaClient, Prisma } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Placeholder number for an over-the-counter accessory sale where the buyer
 * gave no number (bills need one). It never becomes a saved customer.
 */
export const WALK_IN_PHONE = "0000000000";

/** Save / refresh customer profile for phone autofill (unique on phone). */
export async function upsertCustomerProfile(
  db: Db,
  input: {
    customerPhone: string;
    customerName: string;
    customerAddress?: string | null;
  },
) {
  const phone = input.customerPhone.replace(/\D/g, "").slice(0, 10);
  const name = input.customerName.trim().replace(/\s+/g, " ");
  const address = input.customerAddress?.trim() || null;
  if (phone.length !== 10 || !name || phone === WALK_IN_PHONE) return null;

  return db.customer.upsert({
    where: { phone },
    create: { phone, name, address },
    update: { name, address },
  });
}
