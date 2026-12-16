/**
 * Shared Work List / Purpose schema helpers (safe for both server and client).
 * A purpose's formFields are stored on the purpose document; submitted values
 * live in TravelInvoice.serviceDetails keyed by the stable field `key`.
 */
export const PURPOSE_FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "currency",
  "date",
  "datetime",
  "select",
  "searchable_select",
  "multiselect",
  "checkbox",
  "radio",
  "phone",
  "email",
] as const;

export type PurposeFieldType = (typeof PURPOSE_FIELD_TYPES)[number];

export const PURPOSE_FIELD_TYPE_LABELS: Record<PurposeFieldType, string> = {
  text: "Short Text",
  textarea: "Long Text",
  number: "Number",
  currency: "Currency (informational)",
  date: "Date",
  datetime: "Date and Time",
  select: "Dropdown",
  searchable_select: "Searchable Dropdown",
  multiselect: "Multi-select",
  checkbox: "Checkbox",
  radio: "Radio Selection",
  phone: "Phone",
  email: "Email",
};

export const PURPOSE_OPTION_FIELD_TYPES: PurposeFieldType[] = ["select", "searchable_select", "multiselect", "radio"];

export const PURPOSE_CONDITION_OPERATORS = ["equals", "not_equals", "in", "not_in", "truthy", "falsy"] as const;
export type PurposeConditionOperator = (typeof PURPOSE_CONDITION_OPERATORS)[number];
export const PURPOSE_CONDITION_OPERATOR_LABELS: Record<PurposeConditionOperator, string> = {
  equals: "Equals",
  not_equals: "Does not equal",
  in: "Is one of (comma separated)",
  not_in: "Is not one of (comma separated)",
  truthy: "Has a value",
  falsy: "Is empty",
};

export const PURPOSE_CONDITION_ACTIONS = ["show", "hide", "require"] as const;
export type PurposeConditionAction = (typeof PURPOSE_CONDITION_ACTIONS)[number];
export const PURPOSE_CONDITION_ACTION_LABELS: Record<PurposeConditionAction, string> = {
  show: "Show this field only when the condition matches",
  hide: "Hide this field when the condition matches",
  require: "Make this field required when the condition matches",
};

export type PurposeFieldCondition = {
  field: string;
  operator: PurposeConditionOperator;
  value?: string;
  action: PurposeConditionAction;
};

export type PurposeFieldDef = {
  key: string;
  label: string;
  labelBn?: string;
  type: PurposeFieldType;
  required?: boolean;
  options?: string[];
  placeholder?: string;
  helpText?: string;
  defaultValue?: string;
  archived?: boolean;
  condition?: PurposeFieldCondition | null;
};

export const PURPOSE_ICON_KEYS = [
  "plane",
  "compass",
  "hotel",
  "medical",
  "fingerprint",
  "id",
  "globe",
  "bus",
  "clipboard",
  "shield",
  "file",
  "ticket",
  "users",
  "sparkles",
  "briefcase",
  "map",
] as const;
export type PurposeIconKey = (typeof PURPOSE_ICON_KEYS)[number];
export const PURPOSE_ICON_LABELS: Record<PurposeIconKey, string> = {
  plane: "Airplane",
  compass: "Compass / Pilgrimage",
  hotel: "Hotel",
  medical: "Medical",
  fingerprint: "Fingerprint / Biometric",
  id: "ID / Card",
  globe: "Globe / Country",
  bus: "Transport / Bus",
  clipboard: "Processing / Clipboard",
  shield: "Clearance / Shield",
  file: "Document / File",
  ticket: "Ticket",
  users: "People / Assistance",
  sparkles: "Special Service",
  briefcase: "Business / Work",
  map: "Map / Route",
};

export const PURPOSE_COLOR_PALETTE = [
  { name: "Deep Navy", hex: "#0B1120" },
  { name: "Sky Blue", hex: "#0EA5E9" },
  { name: "Royal Blue", hex: "#1D4ED8" },
  { name: "Emerald", hex: "#047857" },
  { name: "Purple", hex: "#6D28D9" },
  { name: "Teal", hex: "#0F766E" },
  { name: "Hajj Gold", hex: "#B45309" },
  { name: "Alert Red", hex: "#BE123C" },
  { name: "Slate", hex: "#475569" },
] as const;

const CATEGORY_COLORS: Record<string, string> = {
  processing: "#1D4ED8",
  travel: "#0EA5E9",
  pilgrimage: "#047857",
  hospitality: "#B45309",
  other: "#6D28D9",
};

export const PURPOSE_DEFAULT_CATEGORIES = ["processing", "travel", "pilgrimage", "hospitality", "other"];

export const AGE_POLICY_DEFAULTS = {
  childMinAge: 2,
  adultMinAge: 12,
  agePolicyNote:
    "Default IATA/Hajj-Umrah age policy: Infant (<2 yrs), Child (2 to <12 yrs), Adult (12+ yrs). Configurable by Admin.",
};

export const FORBIDDEN_FIELD_KEYS = new Set(["__proto__", "prototype", "constructor", "serviceDetails", "purposeId", "invoiceNo"]);

const KEY_RX = /^[a-zA-Z][a-zA-Z0-9_]{0,49}$/;
const COLOR_RX = /^#[0-9A-Fa-f]{6}$/;

function cleanText(value: unknown, max: number): string {
  return String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
}

export function normalizePurposeCode(input: unknown): string {
  return String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}

export function normalizeCategoryValue(input: unknown): string {
  return cleanText(input, 60).replace(/\s+/g, " ").toLowerCase();
}

/** Reuse the existing stored spelling for a category; otherwise keep the new display value. */
export function resolvePurposeCategory(raw: unknown, existingCategories: string[]): string {
  const display = cleanText(raw, 60).replace(/\s+/g, " ").toLowerCase() || "other";
  const match = existingCategories.find((c) => c.toLowerCase() === display.toLowerCase());
  return match || display;
}

export function defaultPurposeIcon(code: unknown, category: unknown): PurposeIconKey {
  const c = String(code || "").toLowerCase();
  if (c === "air_ticket" || c === "ticket") return "ticket";
  if (c === "umrah" || c === "hajj") return "compass";
  if (c === "visa") return "globe";
  if (c === "hotel") return "hotel";
  if (c === "medical") return "medical";
  if (c === "finger" || c === "fingerprint") return "fingerprint";
  if (c === "bmet" || c === "ttc" || c === "clearance") return "clipboard";
  if (c === "transport") return "bus";
  if (c === "travel_assistance") return "users";
  const cat = String(category || "").toLowerCase();
  if (cat === "travel" || cat === "pilgrimage") return "plane";
  if (cat === "processing") return "file";
  if (cat === "hospitality") return "hotel";
  return "sparkles";
}

export function defaultPurposeColor(code: unknown, category: unknown): string {
  const c = String(code || "").toLowerCase();
  if (c === "air_ticket" || c === "ticket") return "#0EA5E9";
  if (c === "umrah") return "#0F766E";
  if (c === "hajj") return "#B45309";
  if (c === "visa") return "#1D4ED8";
  if (c === "medical") return "#047857";
  if (c === "bmt" || c === "bmet") return "#6D28D9";
  return CATEGORY_COLORS[String(category || "").toLowerCase()] || "#0B1120";
}

export function sanitizePurposeIcon(raw: unknown, fallback: string): string {
  const v = String(raw || "").trim();
  return (PURPOSE_ICON_KEYS as readonly string[]).includes(v) ? v : fallback;
}

export function sanitizePurposeColor(raw: unknown, fallback: string): string {
  const v = String(raw || "").trim();
  return COLOR_RX.test(v) ? v.toUpperCase() : fallback;
}

export function normalizeCondition(raw: unknown): PurposeFieldCondition | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const field = String(r.field || "").trim();
  const operator = String(r.operator || "equals");
  const action = String(r.action || "show");
  if (!field) return null;
  if (!(PURPOSE_CONDITION_OPERATORS as readonly string[]).includes(operator)) return null;
  if (!(PURPOSE_CONDITION_ACTIONS as readonly string[]).includes(action)) return null;
  const value = operator === "truthy" || operator === "falsy" ? "" : cleanText(r.value, 300);
  return { field, operator: operator as PurposeConditionOperator, value, action: action as PurposeConditionAction };
}

/**
 * Sanitizes/changes purpose form fields. When existingFields are supplied,
 * fields removed by the caller are preserved as archived definitions so
 * historical invoice values and labels remain understandable.
 */
export function sanitizePurposeFields(
  rawFields: unknown,
  options?: { existingFields?: PurposeFieldDef[] },
): {
  fields: PurposeFieldDef[];
  errors: string[];
  existingKeys: string[];
  added: string[];
  updated: string[];
  archivedKeys: string[];
  restoredKeys: string[];
} {
  const errors: string[] = [];
  const rawList = Array.isArray(rawFields) ? rawFields : [];
  if (rawList.length > 80) errors.push("A service can have at most 80 configured fields.");
  const incomingKeys = new Set<string>();
  const out: PurposeFieldDef[] = [];

  rawList.slice(0, 80).forEach((raw, index) => {
    if (!raw || typeof raw !== "object") {
      errors.push(`Field ${index + 1} is invalid.`);
      return;
    }
    const r = raw as Record<string, unknown>;
    const key = String(r.key || "").trim();
    if (!KEY_RX.test(key) || FORBIDDEN_FIELD_KEYS.has(key)) {
      errors.push(`Field ${index + 1}: key must start with a letter and use only letters, numbers and underscores.`);
      return;
    }
    if (incomingKeys.has(key)) {
      errors.push(`Duplicate field key "${key}".`);
      return;
    }
    incomingKeys.add(key);
    const label = cleanText(r.label, 120);
    if (!label) {
      errors.push(`Field "${key}": label is required.`);
      return;
    }
    const rawType = String(r.type || "text");
    if (!(PURPOSE_FIELD_TYPES as readonly string[]).includes(rawType)) {
      errors.push(`Field "${label}": unsupported field type "${rawType}". (File upload fields are not supported.)`);
      return;
    }
    const type = rawType as PurposeFieldType;
    const archived = r.archived === true;
    const options: string[] = [];
    if (PURPOSE_OPTION_FIELD_TYPES.includes(type)) {
      const rawOptions = Array.isArray(r.options)
        ? r.options
        : typeof r.options === "string"
          ? String(r.options).split(/\r?\n|,/)
          : [];
      const seen = new Set<string>();
      for (const opt of rawOptions.slice(0, 200)) {
        const v = cleanText(opt, 120);
        if (!v) continue;
        const norm = v.toLowerCase();
        if (seen.has(norm)) continue;
        seen.add(norm);
        options.push(v);
      }
      if (!options.length && !archived) errors.push(`Field "${label}" (${type}) needs at least one option.`);
    }
    let condition: PurposeFieldCondition | null = null;
    if (r.condition && typeof r.condition === "object") {
      condition = normalizeCondition(r.condition);
      if (!condition) errors.push(`Field "${label}": condition is incomplete.`);
    }
    out.push({
      key,
      label,
      labelBn: cleanText(r.labelBn, 120),
      type,
      required: r.required === true,
      options,
      placeholder: cleanText(r.placeholder, 200),
      helpText: cleanText(r.helpText, 500),
      defaultValue: cleanText(r.defaultValue, 200),
      archived,
      condition,
    });
  });

  const previous = options?.existingFields || [];
  const previousByKey = new Map(previous.map((f) => [f.key, f]));
  const activeKeys = new Set(out.filter((f) => !f.archived).map((f) => f.key));

  // Conditions may only point at another active field.
  for (const f of out) {
    if (f.archived || !f.condition) continue;
    if (!activeKeys.has(f.condition.field) || f.condition.field === f.key) {
      errors.push(`Field "${f.label}": condition must reference a different active field.`);
      f.condition = null;
    }
  }
  // Circular dependency guard over declarative conditions.
  const condMap = new Map(out.filter((f) => !f.archived && f.condition).map((f) => [f.key, f.condition!.field]));
  for (const key of condMap.keys()) {
    const seen = new Set<string>([key]);
    let cur = condMap.get(key);
    while (cur) {
      if (seen.has(cur)) {
        errors.push("Conditional field rules contain a circular dependency.");
        break;
      }
      seen.add(cur);
      cur = condMap.get(cur);
    }
  }

  // Preserve removed fields as archived definitions instead of deleting history.
  const archivedAppended: string[] = [];
  if (options?.existingFields) {
    for (const prev of previous) {
      if (incomingKeys.has(prev.key)) continue;
      out.push({ ...prev, archived: true });
      archivedAppended.push(prev.key);
    }
  }

  const existingKeys = new Set(previous.map((f) => f.key));
  const added = out.filter((f) => !f.archived && !existingKeys.has(f.key)).map((f) => f.key);
  const archivedKeys = [
    ...archivedAppended,
    ...out.filter((f) => f.archived && previousByKey.get(f.key) && !previousByKey.get(f.key)!.archived).map((f) => f.key),
  ].filter((v, i, a) => a.indexOf(v) === i);
  const restoredKeys = out.filter((f) => !f.archived && previousByKey.get(f.key)?.archived).map((f) => f.key);
  const updated = out.filter((f) => {
    if (!existingKeys.has(f.key)) return false;
    const prev = previousByKey.get(f.key)!;
    return JSON.stringify(normalizeFieldForDiff(prev)) !== JSON.stringify(normalizeFieldForDiff(f));
  }).map((f) => f.key);

  return { fields: out, errors, existingKeys: [...existingKeys], added, updated, archivedKeys, restoredKeys };
}

function normalizeFieldForDiff(f: PurposeFieldDef) {
  return {
    label: f.label,
    labelBn: f.labelBn || "",
    type: f.type,
    required: Boolean(f.required),
    options: f.options || [],
    placeholder: f.placeholder || "",
    helpText: f.helpText || "",
    defaultValue: f.defaultValue || "",
    archived: Boolean(f.archived),
    condition: f.condition || null,
  };
}

export function fieldsSignature(fields: PurposeFieldDef[]): string {
  return JSON.stringify((fields || []).map((f) => ({ key: f.key, ...normalizeFieldForDiff(f) })).sort((a, b) => a.key.localeCompare(b.key)));
}

export function conditionMatches(field: PurposeFieldDef, values: Record<string, string>, allFields: PurposeFieldDef[]): boolean {
  const c = field.condition;
  if (!c) return true;
  const source = allFields.find((f) => f.key === c.field);
  if (!source) return false;
  const raw = String(values[c.field] ?? "").trim();
  const val = String(c.value ?? "").trim();
  switch (c.operator) {
    case "equals":
      return raw.toLowerCase() === val.toLowerCase();
    case "not_equals":
      return raw.toLowerCase() !== val.toLowerCase();
    case "in": {
      const list = val.split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
      const rawParts = raw.split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
      return rawParts.some((r) => list.includes(r));
    }
    case "not_in": {
      const list = val.split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
      const rawParts = raw.split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
      return !rawParts.some((r) => list.includes(r));
    }
    case "truthy":
      return Boolean(raw) && raw.toLowerCase() !== "false";
    case "falsy":
      return !raw || raw.toLowerCase() === "false";
    default:
      return false;
  }
}

export function isPurposeFieldVisible(field: PurposeFieldDef, values: Record<string, string>, allFields: PurposeFieldDef[]): boolean {
  if (field.archived) return false;
  const c = field.condition;
  if (!c) return true;
  if (c.action === "show") return conditionMatches(field, values, allFields);
  if (c.action === "hide") return !conditionMatches(field, values, allFields);
  return true;
}

export function isPurposeFieldRequired(field: PurposeFieldDef, values: Record<string, string>, allFields: PurposeFieldDef[]): boolean {
  if (field.required) return true;
  const c = field.condition;
  if (c?.action === "require") return conditionMatches(field, values, allFields);
  return false;
}

export function applyPurposeFieldDefaults(fields: PurposeFieldDef[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields || []) {
    if (f.archived) continue;
    if (f.defaultValue !== undefined && f.defaultValue !== "") out[f.key] = String(f.defaultValue);
  }
  return out;
}

export function isUmrahHiddenField(field: PurposeFieldDef, purposeCode?: string): boolean {
  return purposeCode === "umrah" && (field.key === "country" || field.key === "visaCountry");
}

/** Backend validation for purpose-defined dynamic invoice fields. */
export function validatePurposeDetails(
  fields: PurposeFieldDef[],
  details: Record<string, unknown>,
  purposeCode?: string,
): { key: string; message: string }[] {
  const errors: { key: string; message: string }[] = [];
  const values: Record<string, string> = {};
  for (const [k, v] of Object.entries(details || {})) values[k] = v === null || v === undefined ? "" : Array.isArray(v) ? v.join(",") : String(v);
  const all = fields || [];
  for (const f of all) {
    if (f.archived) continue;
    if (isUmrahHiddenField(f, purposeCode)) continue;
    if (!isPurposeFieldVisible(f, values, all)) continue;
    const raw = String(values[f.key] ?? "").trim();
    const required = isPurposeFieldRequired(f, values, all);
    const missing = f.type === "checkbox" ? raw !== "true" : !raw;
    if (required && missing) {
      errors.push({ key: f.key, message: `${f.label} is required.` });
      continue;
    }
    if (!raw) continue;
    if (f.type === "number" || f.type === "currency") {
      if (!Number.isFinite(Number(raw))) errors.push({ key: f.key, message: `${f.label} must be a number.` });
    } else if (f.type === "date") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(new Date(`${raw}T00:00:00Z`).getTime())) {
        errors.push({ key: f.key, message: `${f.label} must be a valid date.` });
      }
    } else if (f.type === "datetime") {
      if (Number.isNaN(new Date(raw).getTime())) errors.push({ key: f.key, message: `${f.label} must be a valid date and time.` });
    } else if (f.type === "email") {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) errors.push({ key: f.key, message: `${f.label} must be a valid email.` });
    } else if (f.type === "phone") {
      if (!/^[0-9+\-\s()]{6,20}$/.test(raw)) errors.push({ key: f.key, message: `${f.label} must be a valid phone number.` });
    } else if (["select", "searchable_select", "radio"].includes(f.type)) {
      if ((f.options || []).length && !(f.options || []).some((o) => o.toLowerCase() === raw.toLowerCase())) {
        errors.push({ key: f.key, message: `${f.label}: choose one of the configured options.` });
      }
    } else if (f.type === "multiselect") {
      const selected = raw.split(",").map((v) => v.trim()).filter(Boolean);
      const opts = (f.options || []).map((o) => o.toLowerCase());
      if (selected.some((s) => !opts.includes(s.toLowerCase()))) {
        errors.push({ key: f.key, message: `${f.label}: one or more selections are not configured options.` });
      }
    }
  }
  return errors;
}

/** Validate a purpose's invoice field values against its stable field keys. */
export function buildFieldSummary(fields: PurposeFieldDef[]): { active: number; archived: number } {
  return {
    active: (fields || []).filter((f) => !f.archived).length,
    archived: (fields || []).filter((f) => f.archived).length,
  };
}
