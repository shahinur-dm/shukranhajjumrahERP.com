import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { ActivityLog, User } from "@/models";
import { AccessMeta, AccessOverride } from "@/models/access";
import {
  accessAllows,
  bumpPermissionVersion,
  currentPermissionVersion,
  ensureAccessRoles,
  getAccessRoles,
  normalizeGrants,
  prepareOverrides,
  resolveUserAccess,
  validateOverrides,
} from "@/lib/access/server";
import { DEFAULT_GRANTS, SYSTEM_ROLE_KEYS, SYSTEM_ROLE_LABELS } from "@/lib/access/defaults";
import {
  ACTION_LABELS,
  MODULE_TREE,
  PROTECTED_ACTIONS,
  PROTECTED_MODULES,
  leafModuleKeys,
  moduleNodeByKey,
  type ActionKey,
  type Grants,
} from "@/lib/access/registry";
import { writeAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const access = await resolveUserAccess(session.id);
  if (!access || !accessAllows(access, ["power-separator"], "view")) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  await ensureAccessRoles();
  await connectDB();
  const [roles, users, overrideDocs, version, audit] = await Promise.all([
    getAccessRoles(),
    User.find({}).select("name email role isActive").sort({ name: 1 }).lean(),
    AccessOverride.find({}).lean(),
    currentPermissionVersion(),
    ActivityLog.find({ action: { $regex: /^(access|role|user|appearance|branding)\./ } })
      .sort({ createdAt: -1 })
      .limit(40)
      .select("userName action entityType entityId details createdAt")
      .lean(),
  ]);
  const overrideMap = new Map(
    (overrideDocs as Array<Record<string, unknown>>).map((d) => [String(d.userId), Array.isArray(d.overrides) ? d.overrides : []]),
  );
  return NextResponse.json({
    version,
    modules: MODULE_TREE,
    actions: ACTION_LABELS,
    protectedActions: PROTECTED_ACTIONS,
    protectedModules: PROTECTED_MODULES,
    systemRoleKeys: SYSTEM_ROLE_KEYS,
    systemRoleLabels: SYSTEM_ROLE_LABELS,
    baselines: DEFAULT_GRANTS,
    roles,
    users: (users as Array<Record<string, unknown>>).map((u) => ({
      id: String(u._id),
      name: String(u.name || ""),
      email: String(u.email || ""),
      role: String(u.role || ""),
      isActive: u.isActive !== false,
      overrides: overrideMap.get(String(u._id)) || [],
    })),
    canManagePermissions: access.isAdmin,
    canManageRoles: access.isAdmin,
    audit: (audit as Array<Record<string, unknown>>).map((l) => ({
      id: String(l._id),
      userName: String(l.userName || ""),
      action: String(l.action || ""),
      entityType: String(l.entityType || ""),
      entityId: String(l.entityId || ""),
      details: String(l.details || ""),
      createdAt: l.createdAt ? new Date(String(l.createdAt)).toISOString() : null,
    })),
  });
}

type RoleUpdate = { key: string; grants: unknown };

export async function PUT(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const access = await resolveUserAccess(session.id);
  if (!access || !accessAllows(access, ["power-separator"], "manage_permissions")) {
    return NextResponse.json({ error: "forbidden", message: "Only an administrator can change role permissions." }, { status: 403 });
  }
  await ensureAccessRoles();
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  await connectDB();

  // Optimistic concurrency: the client must echo the version it loaded.
  const current = await currentPermissionVersion();
  const expected = Number(body.version);
  if (!Number.isFinite(expected) || expected !== current) {
    return NextResponse.json(
      { error: "version_conflict", message: "Permissions were changed by another administrator. Reload and try again.", currentVersion: current },
      { status: 409 },
    );
  }

  // ---- Validate role updates before claiming the version -------------------
  const roleUpdates = Array.isArray(body.roles) ? (body.roles as RoleUpdate[]) : [];
  const preparedRoles: Array<{ key: string; grants: Grants; previous: Grants }> = [];
  if (roleUpdates.length) {
    const roles = await getAccessRoles();
    const roleMap = new Map(roles.map((r) => [r.key, r]));
    for (const update of roleUpdates) {
      const key = String(update?.key || "").trim().toLowerCase();
      const existing = roleMap.get(key);
      if (!existing) return NextResponse.json({ error: "invalid_role", role: key }, { status: 400 });
      if (key === "admin") {
        return NextResponse.json({ error: "admin_role_protected", message: "The Administrator role always keeps full access." }, { status: 400 });
      }
      const raw = (update.grants && typeof update.grants === "object" ? update.grants : {}) as Record<string, unknown>;
      for (const moduleKey of Object.keys(raw)) {
        if (!leafModuleKeys().includes(moduleKey)) {
          return NextResponse.json({ error: "invalid_permission", module: moduleKey }, { status: 400 });
        }
        const node = moduleNodeByKey(moduleKey);
        const list = Array.isArray(raw[moduleKey]) ? (raw[moduleKey] as unknown[]) : [];
        for (const action of list) {
          if (!node || !node.actions.includes(String(action) as ActionKey)) {
            return NextResponse.json({ error: "invalid_permission", module: moduleKey, action: String(action) }, { status: 400 });
          }
        }
      }
      const normalized = normalizeGrants(raw);
      // Protected capabilities can never be granted to non-admin roles, and the
      // protected administrative modules are locked to their approved baseline.
      for (const moduleKey of Object.keys(normalized)) {
        normalized[moduleKey] = normalized[moduleKey].filter((a) => !PROTECTED_ACTIONS.includes(a));
        if (!normalized[moduleKey].length) delete normalized[moduleKey];
      }
      for (const protectedModule of PROTECTED_MODULES) {
        const before = existing.grants[protectedModule] || [];
        const after = normalized[protectedModule] || [];
        if (JSON.stringify([...before].sort()) !== JSON.stringify([...after].sort())) {
          return NextResponse.json(
            { error: "protected_module_locked", module: protectedModule, message: "Protected administrative modules are locked to their approved baseline." },
            { status: 400 },
          );
        }
      }
      preparedRoles.push({ key, grants: normalized, previous: existing.grants });
    }
  }

  // ---- Validate override updates ------------------------------------------
  const overrideUpdates = Array.isArray(body.overrides)
    ? (body.overrides as Array<{ userId: string; overrides: unknown }>)
    : [];
  const preparedOverrides: Array<{ userId: string; entries: ReturnType<typeof prepareOverrides>["entries"]; previous: unknown }> = [];
  for (const update of overrideUpdates) {
    const userId = String(update?.userId || "");
    const target = await User.findById(userId).select("role").lean();
    if (!target) return NextResponse.json({ error: "invalid_user", userId }, { status: 400 });
    if (String((target as { role?: string }).role || "") === "admin") {
      return NextResponse.json({ error: "admin_overrides_immutable", message: "The Administrator role cannot be overridden." }, { status: 400 });
    }
    const prepared = prepareOverrides(update.overrides);
    if (prepared.error) return NextResponse.json({ error: "invalid_overrides", detail: prepared.error }, { status: 400 });
    const previousDoc = (await AccessOverride.findOne({ userId }).lean()) as { overrides?: unknown } | null;
    preparedOverrides.push({ userId, entries: prepared.entries, previous: previousDoc?.overrides || [] });
  }

  // ---- Claim the next version atomically (conflict-safe) -------------------
  const claimed = await AccessMeta.findOneAndUpdate(
    { key: "permissionVersion", value: current },
    { $inc: { value: 1 } },
    { new: true },
  );
  if (!claimed) {
    const latest = await currentPermissionVersion();
    return NextResponse.json({ error: "version_conflict", currentVersion: latest }, { status: 409 });
  }

  for (const update of preparedRoles) {
    const changed = JSON.stringify(update.previous) !== JSON.stringify(update.grants);
    if (!changed) continue;
    await (await import("@/models/access")).AccessRole.updateOne(
      { key: update.key },
      { $set: { grants: update.grants, updatedBy: session.id, updatedByName: session.name } },
    );
    await writeAudit({
      userId: session.id,
      userName: session.name,
      action: "access.role_permissions_updated",
      entityType: "AccessRole",
      entityId: update.key,
      details: JSON.stringify({ before: update.previous, after: update.grants }),
    });
  }
  for (const update of preparedOverrides) {
    await AccessOverride.updateOne(
      { userId: update.userId },
      { $set: { overrides: update.entries, updatedBy: session.id, updatedByName: session.name } },
      { upsert: true },
    );
    await writeAudit({
      userId: session.id,
      userName: session.name,
      action: "access.user_overrides_updated",
      entityType: "User",
      entityId: update.userId,
      details: JSON.stringify({ before: update.previous, after: update.entries }),
    });
  }
  const newVersion = Number((claimed as { value?: unknown }).value || current + 1);
  return NextResponse.json({ ok: true, version: newVersion, roles: await getAccessRoles() });
}

export { validateOverrides };
