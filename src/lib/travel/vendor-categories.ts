/**
 * Vendor categories: the eight built-in categories keep their original stored
 * values (MongoDB data must stay untouched). Teams can additionally create
 * their own categories by typing a name while adding/editing a vendor; those
 * live in the `vendor_categories` collection and are merged with this list.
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
export type VendorCategoryOption = { value: string; label: string; custom?: boolean };

export const VENDOR_CATEGORY_VALUES: string[] = VENDOR_CATEGORIES.map((c) => c.value);
export const VENDOR_CATEGORY_MAX_LENGTH = 48;

/** Blank, or invalid stored strings that should never be written as a category. */
const CATEGORY_CONTROL_CHARS = /[\u0000-\u001f\u007f<>]/;
const CATEGORY_HAS_TEXT = /[\p{L}\p{N}]/u;

/**
 * Comparison key: trims, collapses whitespace, treats underscores as spaces
 * (so "visa_processing" == "Visa Processing") and lowercases.
 */
export function normalizeCategoryKey(raw: unknown): string {
  return String(raw ?? "")
    .normalize("NFKC")
    .replace(/[\s_]+/g, " ")
    .trim()
    .toLowerCase();
}

/** Human spelling kept as typed, only whitespace tidied and length capped. */
export function normalizeCategoryDisplay(raw: unknown): string {
  return String(raw ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

export function findBuiltinCategory(input: unknown): { value: VendorCategory; label: string } | null {
  const key = normalizeCategoryKey(input);
  if (!key) return null;
  return (
    VENDOR_CATEGORIES.find(
      (c) => normalizeCategoryKey(c.value) === key || normalizeCategoryKey(c.label) === key,
    ) ?? null
  );
}

export function isVendorCategory(value: unknown): value is VendorCategory {
  return findBuiltinCategory(value) !== null;
}

/** Returns the stored value for a built-in, or a validated display name for a custom one. */
export function validateCustomCategoryName(
  input: unknown,
): { ok: true; name: string } | { ok: false; message: string } {
  const name = normalizeCategoryDisplay(input);
  if (!name) return { ok: false, message: "Category name is required." };
  if (name.length < 2) {
    return { ok: false, message: "Category name must be at least 2 characters." };
  }
  if (name.length > VENDOR_CATEGORY_MAX_LENGTH) {
    return { ok: false, message: `Category name must be at most ${VENDOR_CATEGORY_MAX_LENGTH} characters.` };
  }
  if (CATEGORY_CONTROL_CHARS.test(name)) {
    return { ok: false, message: "Category name contains unsupported characters." };
  }
  if (!CATEGORY_HAS_TEXT.test(name)) {
    return { ok: false, message: "Category name must contain letters or numbers." };
  }
  return { ok: true, name };
}

export function vendorCategoryLabel(value: unknown): string {
  const key = String(value || "");
  const builtin = VENDOR_CATEGORIES.find((c) => c.value === key);
  if (builtin) return builtin.label;
  // Custom categories store their display name directly.
  return key.replace(/_/g, " ");
}
