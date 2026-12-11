/** Hindi WhatsApp thank-you sent after a payment is received. */
export function paymentThanksHindi({
  name,
  amount,
  balance,
  billNo,
  shop,
}: {
  name: string;
  amount: number;
  balance: number;
  billNo?: string;
  shop: string;
}) {
  const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  return [
    `नमस्ते ${name.trim()} जी,`,
    "",
    `आपका *${inr(amount)}* का भुगतान हमें प्राप्त हो गया है${billNo ? ` (बिल नं. ${billNo})` : ""}। समय पर भुगतान के लिए दिल से धन्यवाद! 🙏`,
    balance > 0 ? `आपके खाते में अभी *${inr(balance)}* बाकी है।` : "आपका खाता पूरी तरह से क्लियर है।",
    "",
    "हमेशा की तरह आपकी सेवा में,",
    shop,
  ].join("\n");
}

/** Opens the customer's WhatsApp chat (or the contact picker without a valid number). */
export function whatsappLink(phone: string | null | undefined, text: string) {
  const digits = (phone || "").replace(/\D/g, "").slice(-10);
  const to = /^[6-9]\d{9}$/.test(digits) ? `91${digits}` : "";
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}
