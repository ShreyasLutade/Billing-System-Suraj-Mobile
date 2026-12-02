/** Stock added by staff waits here until an admin approves it. */
export const PENDING_STATUS = "PENDING";

/** Staff-added stock needs an admin's approval; an admin's own stock doesn't. */
export function needsApproval(user?: { role?: string } | null) {
  return user?.role !== "ADMIN";
}

/** IMEI / serial is taken while the unit is in stock or waiting for approval. */
export function holdsId(status: string) {
  return status === "AVAILABLE" || status === PENDING_STATUS || status === "LEASED";
}
