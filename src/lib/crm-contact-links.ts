/**
 * Normalizes Bangladeshi & international phone numbers for WhatsApp (`wa.me`) and `tel:` links.
 * Examples:
 *  - "01755443322"      -> WhatsApp "8801755443322", Tel "tel:+8801755443322"
 *  - "+880 1755-443322" -> WhatsApp "8801755443322", Tel "tel:+8801755443322"
 *  - "+960 943-601888"  -> WhatsApp "960943601888",  Tel "tel:+960943601888"
 */
export function normalizePhoneDigits(raw?: string | null): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 11 && digits.startsWith("01")) {
    return `88${digits}`;
  }
  if (digits.length === 10 && digits.startsWith("1")) {
    return `880${digits}`;
  }
  return digits;
}

export function buildTelUrl(raw?: string | null): string {
  const normalized = normalizePhoneDigits(raw);
  if (!normalized) return "";
  return `tel:+${normalized}`;
}

export function buildWhatsAppUrl(raw?: string | null, message?: string): string {
  const normalized = normalizePhoneDigits(raw);
  if (!normalized) return "";
  const base = `https://wa.me/${normalized}`;
  if (!message || !message.trim()) return base;
  return `${base}?text=${encodeURIComponent(message.trim())}`;
}

export function buildFollowUpWhatsAppMessage(params: {
  partyName: string;
  notes?: string;
}) {
  const cleanNote = String(params.notes || "")
    .replace(/^\[[^\]]+\]\s*/, "")
    .trim()
    .slice(0, 140);
  return cleanNote
    ? `Assalamu Alaikum ${params.partyName}, Shukran Air International theke bolchi. (${cleanNote}) — kotha bolar jonno message korlam.`
    : `Assalamu Alaikum ${params.partyName}, Shukran Air International theke bolchi. Apnar sathe package o service bishoye kotha bolar jonno message korlam.`;
}
