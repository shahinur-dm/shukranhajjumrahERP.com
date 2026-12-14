import {
  VENDOR_CATEGORIES,
  findBuiltinCategory,
  normalizeCategoryKey,
  validateCustomCategoryName,
  type VendorCategoryOption,
} from "@/lib/travel/vendor-categories";
import { TravelVendor, VendorCategory } from "@/models/travel";

const BUILTIN_OPTIONS: VendorCategoryOption[] = VENDOR_CATEGORIES.map((c) => ({
  value: c.value,
  label: c.label,
}));

/** Index creation is disabled on Vercel, so make sure the uniqueness guard exists. */
let indexPromise: Promise<unknown> | null = null;
function ensureCategoryIndex() {
  if (!indexPromise) {
    indexPromise = VendorCategory.createIndexes().catch(() => undefined);
  }
  return indexPromise;
}

/** Built-in categories first (fixed order), then team-created categories by name. */
export async function listVendorCategories(): Promise<VendorCategoryOption[]> {
  await ensureCategoryIndex();
  const custom = (await VendorCategory.find({})
    .select("name normalizedName")
    .sort({ name: 1 })
    .lean()) as Array<{ name: string; normalizedName: string }>;

  const seen = new Set(BUILTIN_OPTIONS.map((c) => normalizeCategoryKey(c.value)));
  const customOptions: VendorCategoryOption[] = [];
  for (const c of custom) {
    const key = normalizeCategoryKey(c.normalizedName || c.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    customOptions.push({ value: c.name, label: c.name, custom: true });
  }
  return [...BUILTIN_OPTIONS, ...customOptions];
}

export type ResolvedVendorCategory = { value: string; label: string; created: boolean };

/**
 * Maps whatever the user typed to the stored value:
 * - built-in values/labels resolve to their canonical stored value;
 * - an existing custom category is reused (case/whitespace-insensitive);
 * - otherwise a new custom category is created atomically.
 * Throws with a user-facing message when the name is not acceptable.
 */
export async function resolveVendorCategory(
  input: unknown,
  actor?: { id?: string; name?: string },
): Promise<ResolvedVendorCategory> {
  const builtin = findBuiltinCategory(input);
  if (builtin) return { value: builtin.value, label: builtin.label, created: false };

  const checked = validateCustomCategoryName(input);
  if (!checked.ok) throw new Error(checked.message);
  const name = checked.name;
  const key = normalizeCategoryKey(name);

  await ensureCategoryIndex();

  const existing = (await VendorCategory.findOne({ normalizedName: key })
    .select("name")
    .lean()) as { name?: string } | null;
  if (existing?.name) return { value: existing.name, label: existing.name, created: false };

  try {
    const created = await VendorCategory.create({
      name,
      normalizedName: key,
      ...(actor?.id ? { createdBy: actor.id } : {}),
      createdByName: actor?.name || "",
    });
    return { value: created.name, label: created.name, created: true };
  } catch (err) {
    // Concurrent request won the unique index -> reuse its record.
    if ((err as { code?: number })?.code === 11000) {
      const winner = (await VendorCategory.findOne({ normalizedName: key })
        .select("name")
        .lean()) as { name?: string } | null;
      if (winner?.name) return { value: winner.name, label: winner.name, created: false };
    }
    throw err;
  }
}

/** Removes a custom category only when it was just created and nothing uses it. */
export async function cleanupUnusedVendorCategory(value: string): Promise<void> {
  if (findBuiltinCategory(value)) return;
  const key = normalizeCategoryKey(value);
  if (!key) return;
  const inUse = await TravelVendor.exists({ category: value, isDeleted: false });
  if (inUse) return;
  await VendorCategory.deleteOne({ normalizedName: key }).catch(() => undefined);
}
