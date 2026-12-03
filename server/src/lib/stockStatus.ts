/** IMEI / serial is taken while the unit is in stock or out on lease. */
export function holdsId(status: string) {
  return status === "AVAILABLE" || status === "LEASED";
}
