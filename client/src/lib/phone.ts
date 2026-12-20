/**
 * Phone typed or pasted into a field: digits only, at most 10. A pasted
 * "+91 98064 05510" drops the +91; a number that merely starts with 91 is kept.
 */
export function typedPhone(raw: string) {
  const text = raw.trim();
  const digits = text.replace(/\D/g, "");
  return (text.startsWith("+91") ? digits.slice(2) : digits).slice(0, 10);
}
