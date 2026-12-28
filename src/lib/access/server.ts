import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { User } from "@/models";
import { AccessMeta, AccessOverride, AccessRole, AppearanceSetting } from "@/models/access";
import {
  DEFAULT_APPEARANCE,
  THEME_PRESETS,
  themeByKey,
  type AppearanceState,
} from "@/lib/themes";
import { DEFAULT_GRANTS, SYSTEM_ROLE_KEYS, SYSTEM_ROLE_LABELS, defaultGrantsFor } from "./defaults";
import {
  PROTECTED_ACTIONS,
  PROTECTED_MODULES,
  flattenModules,
  leafModuleKeys,
  moduleNodeByKey,
  type ActionKey,
  type Grants,
} from "./registry";

export type OverrideEntry = { key: string; effect: "allow" | "deny" };

export type RoleDocView = {
  key: string;
  name: string;
  description: string;
  isSystem: boolean;
  compatRole: string;
  grants: Grants;
  updatedAt?: string;
  userNameCount?: number;
};

let seedPromise: Promise<void> | null = null;

/** Seeds the built-in roles and the permission version once per process. */
export async function ensureAccessRoles(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    await connectDB();
    const existing = (await AccessRole.find({}).select("key").lean()) as Array<{ key: string }>;
    const keys = new Set(existing.map((r) => String(r.key).toLowerCase()));
    for (const roleKey of SYSTEM_ROLE_KEYS) {
      if (keys.has(roleKey)) continue;
      await AccessRole.updateOne(
        { key: roleKey },
        {
          $setOnInsert: {
            key: roleKey,
            name: SYSTEM_ROLE_LABELS[roleKey],
            description:
              roleKey === "admin"
                ? "Highest administrator — full access including protected capabilities."
                : `${SYSTEM_ROLE_LABELS[roleKey]} role (built-in baseline access).`,
            isSystem: true,
            compatRole: roleKey,
            grants: defaultGrantsFor(roleKey),
          },
        },
        { upsert: true },
      );
    }
    await AccessMeta.updateOne({ key: "permissionVersion" }, { $setOnInsert: { value: 1 } }, { upsert: true });

    const airSeeded = await AccessMeta.findOne({ key: "airTicketsSeededV1" }).lean();
    if (!airSeeded) {
      for (const roleKey of SYSTEM_ROLE_KEYS) {
        const defaultGrant = defaultGrantsFor(roleKey)["air-tickets"];
        if (defaultGrant?.length) {
          await AccessRole.updateOne(
            { key: roleKey, "grants.air-tickets": { $exists: false } },
            { $set: { "grants.air-tickets": defaultGrant } },
          );
        }
      }
      await AccessMeta.updateOne(
        { key: "airTicketsSeededV1" },
        { $setOnInsert: { value: 1 } },
        { upsert: true },
      );
    }

    const hrTasksSeeded = await AccessMeta.findOne({ key: "hrTasksAndPartialV1" }).lean();
    if (!hrTasksSeeded) {
      for (const roleKey of SYSTEM_ROLE_KEYS) {
        const grants = defaultGrantsFor(roleKey);
        const setFields: Record<string, unknown> = {};
        for (const modKey of ["attendance", "leaves", "hr-tasks", "hr-reports"]) {
          if (grants[modKey]?.length) {
            setFields[`grants.${modKey}`] = grants[modKey];
          }
        }
        if (Object.keys(setFields).length) {
          await AccessRole.updateOne({ key: roleKey }, { $set: setFields });
        }
      }
      await AccessMeta.updateOne(
        { key: "hrTasksAndPartialV1" },
        { $setOnInsert: { value: 1 } },
        { upsert: true },
      );
    }
  })();
  try {
    await seedPromise;
  } catch (err) {
    seedPromise = null;
    throw err;
  }
}

const SYSTEM_KEYS = new Set<string>(SYSTEM_ROLE_KEYS);

export function adminFullGrants(): Grants {
  const out: Grants = {};
  for (const node of flattenModules()) out[node.key] = [...node.actions];
  return out;
}

/** Keeps only supported module/action keys; drops unknown privileges. */
export function normalizeGrants(raw: unknown): Grants {
  const out: Grants = {};
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const supported = new Set(leafModuleKeys());
  for (const [key, actions] of Object.entries(src)) {
    if (!supported.has(key)) continue;
    const node = moduleNodeByKey(key);
    if (!node) continue;
    const allowed = new Set(node.actions);
    const list = Array.isArray(actions) ? actions.map((a) => String(a)) : [];
    const filtered = [...new Set(list)].filter((a): a is ActionKey => allowed.has(a as ActionKey));
    if (filtered.length) out[key] = filtered;
  }
  return out;
}

export function summarizeOverrides(overrides: unknown): OverrideEntry[] {
  if (!Array.isArray(overrides)) return [];
  const out: OverrideEntry[] = [];
  for (const raw of overrides) {
    const item = (raw || {}) as Record<string, unknown>;
    const key = String(item.key || "").trim();
    const effect = item.effect === "deny" ? "deny" : item.effect === "allow" ? "allow" : null;
    if (!key || !effect) continue;
    out.push({ key, effect });
  }
  return out;
}

export function validateOverrides(overrides: OverrideEntry[]): string | null {
  for (const entry of overrides) {
    const [moduleKey, action] = entry.key.split(":");
    if (!moduleKey || !leafModuleKeys().includes(moduleKey)) return `Unknown module "${entry.key}"`;
    if (entry.effect === "allow") {
      if (PROTECTED_MODULES.includes(moduleKey)) return "Protected administrative modules cannot be granted through user overrides.";
      if (action && PROTECTED_ACTIONS.includes(action as ActionKey)) return "Protected capabilities cannot be granted through user overrides.";
    }
    if (action) {
      const node = moduleNodeByKey(moduleKey);
      if (!node || !node.actions.includes(action as ActionKey)) return `Unknown action "${action}" for module "${moduleKey}"`;
    }
  }
  return null;
}

export function applyOverrides(grants: Grants, overrides: OverrideEntry[]): Grants {
  const out: Grants = {};
  for (const [k, v] of Object.entries(grants)) out[k] = [...v];
  const allows = overrides.filter((o) => o.effect === "allow");
  const denies = overrides.filter((o) => o.effect === "deny");
  for (const o of allows) {
    const [moduleKey, action] = o.key.split(":");
    const node = moduleNodeByKey(moduleKey);
    if (!node) continue;
    if (PROTECTED_MODULES.includes(moduleKey)) continue;
    const current = new Set(out[moduleKey] || []);
    if (!action) {
      current.add("view" as ActionKey);
    } else {
      if (PROTECTED_ACTIONS.includes(action as ActionKey)) continue;
      if (!node.actions.includes(action as ActionKey)) continue;
      current.add("view" as ActionKey);
      current.add(action as ActionKey);
    }
    out[moduleKey] = [...current];
  }
  for (const o of denies) {
    const [moduleKey, action] = o.key.split(":");
    if (action) {
      out[moduleKey] = (out[moduleKey] || []).filter((a) => a !== action);
      if (!out[moduleKey]?.length) delete out[moduleKey];
    } else {
      delete out[moduleKey];
    }
  }
  return out;
}

export type UserAccess = {
  userId: string;
  isActive: boolean;
  roleKey: string;
  roleName: string;
  compatRole: "viewer" | "cashier" | "accountant" | "manager" | "admin";
  isAdmin: boolean;
  grants: Grants;
  overrides: OverrideEntry[];
};

/** Authoritative effective access for a user (role grants + overrides). */
export async function resolveUserAccess(userId: string, expectedSessionVersion?: number): Promise<UserAccess | null> {
  if (!mongoose.isValidObjectId(userId)) return null;
  await connectDB();
  const user = (await User.findById(userId).select("role isActive sessionVersion").lean()) as { role?: string; isActive?: boolean; sessionVersion?: number } | null;
  if (!user) return null;
  if (expectedSessionVersion !== undefined && Number(user.sessionVersion || 0) !== Number(expectedSessionVersion || 0)) return null;
  const roleKey = String(user.role || "viewer").toLowerCase();
  const isAdmin = roleKey === "admin";
  const isBuiltin = SYSTEM_KEYS.has(roleKey);
  const roleDoc = (await AccessRole.findOne({ key: roleKey }).lean()) as Record<string, unknown> | null;
  let grants: Grants = isBuiltin ? defaultGrantsFor(roleKey) : {};
  let compatRole: UserAccess["compatRole"] = (isBuiltin ? roleKey : "viewer") as UserAccess["compatRole"];
  let roleName = isBuiltin ? SYSTEM_ROLE_LABELS[roleKey] : roleKey;
  if (roleDoc) {
    roleName = String(roleDoc.name || roleName);
    if (isBuiltin) compatRole = roleKey as UserAccess["compatRole"];
    else {
      const compat = String(roleDoc.compatRole || "viewer");
      compatRole = (["viewer", "cashier", "accountant", "manager", "admin"].includes(compat) ? compat : "viewer") as UserAccess["compatRole"];
    }
    grants = normalizeGrants(roleDoc.grants);
  }
  let overrides: OverrideEntry[] = [];
  if (isAdmin) {
    grants = adminFullGrants();
  } else {
    // Strip protected capabilities from non-admin roles.
    for (const key of Object.keys(grants)) {
      grants[key] = (grants[key] || []).filter((a) => !PROTECTED_ACTIONS.includes(a));
      if (!grants[key].length) delete grants[key];
    }
    const ov = (await AccessOverride.findOne({ userId }).lean()) as { overrides?: unknown } | null;
    overrides = summarizeOverrides(ov?.overrides);
    grants = applyOverrides(grants, overrides);
  }
  return {
    userId,
    isActive: user.isActive !== false,
    roleKey,
    roleName,
    compatRole,
    isAdmin,
    grants,
    overrides,
  };
}

export function accessAllows(access: Pick<UserAccess, "grants" | "isAdmin"> | null, modules: string[], action: ActionKey): boolean {
  if (!access) return false;
  if (access.isAdmin) return true;
  return modules.some((m) => (access.grants[m] || []).includes(action));
}

export async function currentPermissionVersion(): Promise<number> {
  await connectDB();
  await AccessMeta.updateOne({ key: "permissionVersion" }, { $setOnInsert: { value: 1 } }, { upsert: true });
  const meta = (await AccessMeta.findOne({ key: "permissionVersion" }).lean()) as { value?: unknown } | null;
  return Number(meta?.value || 1);
}

export async function bumpPermissionVersion(): Promise<number> {
  await connectDB();
  const meta = await AccessMeta.findOneAndUpdate(
    { key: "permissionVersion" },
    { $inc: { value: 1 }, $setOnInsert: { key: "permissionVersion" } },
    { upsert: true, new: true },
  );
  return Number((meta as { value?: unknown } | null)?.value || 1);
}

export async function getAccessRoles(): Promise<RoleDocView[]> {
  await ensureAccessRoles();
  const docs = (await AccessRole.find({}).sort({ isSystem: -1, name: 1 }).lean()) as Array<Record<string, unknown>>;
  const counts = await User.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]);
  const countMap = new Map(counts.map((c) => [String(c._id), Number(c.count || 0)]));
  return docs.map((d) => ({
    key: String(d.key),
    name: String(d.name || d.key),
    description: String(d.description || ""),
    isSystem: Boolean(d.isSystem),
    compatRole: String(d.compatRole || "viewer"),
    grants: normalizeGrants(d.grants),
    updatedAt: d.updatedAt ? new Date(String(d.updatedAt)).toISOString() : undefined,
    userNameCount: countMap.get(String(d.key)) || 0,
  }));
}

// ---------------------------------------------------------------------------
// Appearance (company default + personal)
// ---------------------------------------------------------------------------

function toAppearanceState(raw: Record<string, unknown> | null | undefined): AppearanceState {
  const theme = String(raw?.theme || DEFAULT_APPEARANCE.theme);
  const normalizedTheme = THEME_PRESETS.some((p) => p.key === theme) ? theme : DEFAULT_APPEARANCE.theme;
  return {
    theme: normalizedTheme,
    motion: raw?.motion === true,
    glass: raw?.glass === true,
  };
}

export async function getCompanyAppearance(): Promise<AppearanceState> {
  await connectDB();
  const doc = (await AppearanceSetting.findOne({ key: "company" }).lean()) as Record<string, unknown> | null;
  return toAppearanceState(doc);
}

export async function getPersonalAppearance(userId: string): Promise<AppearanceState | null> {
  if (!mongoose.isValidObjectId(userId)) return null;
  await connectDB();
  const doc = (await AppearanceSetting.findOne({ key: `user:${userId}` }).lean()) as Record<string, unknown> | null;
  return doc ? toAppearanceState(doc) : null;
}

export async function resolveAppearance(userId?: string | null): Promise<{ effective: AppearanceState; company: AppearanceState; personal: AppearanceState | null }> {
  const company = await getCompanyAppearance();
  const personal = userId ? await getPersonalAppearance(userId) : null;
  return { effective: personal || company, company, personal };
}

export async function saveAppearance(input: {
  scope: "company" | "user";
  userId?: string;
  state: { theme: string; motion: boolean; glass: boolean };
  actorId: string;
  actorName: string;
}): Promise<AppearanceState> {
  await connectDB();
  const theme = themeByKey(input.state.theme).key;
  const key = input.scope === "company" ? "company" : `user:${input.userId}`;
  await AppearanceSetting.updateOne(
    { key },
    { $set: { theme, motion: Boolean(input.state.motion), glass: Boolean(input.state.glass), updatedBy: input.actorId, updatedByName: input.actorName } },
    { upsert: true },
  );
  return { theme, motion: Boolean(input.state.motion), glass: Boolean(input.state.glass) };
}

export function appearancePayload(appearance: AppearanceState, scope: "company" | "user", actor: "admin" | "self") {
  return { ...appearance, scope, actor };
}

/** Validate & normalise a raw override list from an API request. */
export function prepareOverrides(raw: unknown): { entries: OverrideEntry[]; error?: string } {
  if (!Array.isArray(raw)) return { entries: [], error: "invalid_overrides" };
  const entries = summarizeOverrides(raw);
  const error = validateOverrides(entries);
  return error ? { entries: [], error } : { entries };
}

export { PROTECTED_ACTIONS, PROTECTED_MODULES };
