/**
 * Who may edit GST invoices: every admin, plus only the staff numbers listed
 * here (env GST_EDIT_STAFF, comma separated, overrides the default).
 * Other staff can still make GST bills, just not change them afterwards.
 */
function gstEditStaff() {
  return new Set(
    (process.env.GST_EDIT_STAFF ?? "6265086510")
      .split(",")
      .map((phone) => phone.replace(/\D/g, "").slice(-10))
      .filter(Boolean),
  );
}

export function canEditGstBills(user?: { role?: string; phone?: string } | null) {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  return gstEditStaff().has((user.phone ?? "").replace(/\D/g, "").slice(-10));
}
