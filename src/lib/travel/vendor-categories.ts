/**
 * Single source of truth for vendor categories.
 * Ordered exactly as the client wants them shown in dropdowns and filters.
 * Keep the stored `value` stable — it is persisted in MongoDB.
 */
export const VENDOR_CATEGORIES = [
  { value: "airlines", label: "Airlines" },
  { value: "ticket", label: "Ticket" },
  { value: "medical", label: "Medical" },
  { value: "stamping", label: "Stamping" },
  { value: "visa_processing", label: "Visa Processing" },
  { value: "hotel", label: "Hotel" },
  { value: "transport", label: "Transport" },
  { value: "other", label: "Other Vendors" },
] as const;

export type VendorCategory = (typeof VENDOR_CATEGORIES)[number]["value"];

export const VENDOR_CATEGORY_VALUES: string[] = VENDOR_CATEGORIES.map((c) => c.value);

export function isVendorCategory(value: unknown): value is VendorCategory {
  return typeof value === "string" && VENDOR_CATEGORY_VALUES.includes(value);
}

export function vendorCategoryLabel(value: unknown): string {
  const key = String(value || "");
  return VENDOR_CATEGORIES.find((c) => c.value === key)?.label ?? key.replace(/_/g, " ");
}
