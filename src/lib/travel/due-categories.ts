/**
 * Deterministic mapping from existing Work List / Purposes (service) identifiers
 * to the seven reporting buckets required by the Master Due List.
 * Existing purposes are never renamed; this is a reporting adapter only.
 */
export const DUE_CATEGORIES = [
  { key: "visa_processing", label: "Visa Processing", color: "#2563EB", soft: "#EFF6FF", border: "#BFDBFE" },
  { key: "ticket", label: "Ticket", color: "#0EA5E9", soft: "#F0F9FF", border: "#BAE6FD" },
  { key: "hajj", label: "Hajj", color: "#B45309", soft: "#FFFBEB", border: "#FDE68A" },
  { key: "umrah", label: "Umrah", color: "#0F766E", soft: "#F0FDFA", border: "#99F6E4" },
  { key: "medical", label: "Medical", color: "#047857", soft: "#ECFDF5", border: "#A7F3D0" },
  { key: "visit_visa", label: "Visit Visa", color: "#6D28D9", soft: "#F5F3FF", border: "#DDD6FE" },
  { key: "others", label: "Others", color: "#475569", soft: "#F1F5F9", border: "#CBD5E1" },
] as const;

export type DueCategoryKey = (typeof DUE_CATEGORIES)[number]["key"];

export function dueCategoryLabel(key: string): string {
  return DUE_CATEGORIES.find((c) => c.key === key)?.label || key;
}

/** Exact purpose codes that already exist in the ERP. */
const EXACT_CODE_MAP: Record<string, DueCategoryKey> = {
  hajj: "hajj",
  umrah: "umrah",
  air_ticket: "ticket",
  ticket: "ticket",
  medical: "medical",
  visa: "visa_processing",
  visa_processing: "visa_processing",
  visit_visa: "visit_visa",
  // Everything else is intentionally grouped as "others" (processing/hotel/transport...)
  other: "others",
  bmet: "others",
  ttc: "others",
  finger: "others",
  clearance: "others",
  hotel: "others",
  transport: "others",
  travel_assistance: "others",
};

function normalize(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}

/**
 * Classifies a purpose using its code first, then word-boundary rules on the
 * display name (so "Visit Visa" is not counted as "Visa Processing" and a
 * substring like "ticket" inside an unrelated word cannot misclassify).
 */
export function classifyDueCategory(input: { code?: unknown; name?: unknown }): DueCategoryKey {
  const code = normalize(input.code);
  if (code && EXACT_CODE_MAP[code]) return EXACT_CODE_MAP[code];

  const name = String(input.name ?? "").toLowerCase();
  if (/\bvisit\s*visa\b/.test(name)) return "visit_visa";
  if (/\bvisa\b/.test(name)) return "visa_processing";
  if (/\bhajj\b/.test(name)) return "hajj";
  if (/\bumrah\b/.test(name)) return "umrah";
  if (/\bmedical\b/.test(name)) return "medical";
  if (/\b(air\s*)?tickets?\b/.test(name)) return "ticket";
  return "others";
}
