import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { AccessRole } from "@/models/access";
import {
  accessAllows,
  bumpPermissionVersion,
  getAccessRoles,
  resolveUserAccess,
} from "@/lib/access/server";
import { SYSTEM_ROLE_KEYS, defaultGrantsFor } from "@/lib/access/defaults";
import { writeAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/** Restore selected roles to the approved built-in baseline (never admin). */
export async function POST(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const access = await resolveUserAccess(session.id);
  if (!access || !accessAllows(access, ["power-separator"], "manage_permissions")) {
    return NextResponse.json({ error: "forbidden", message: "Only an administrator can restore default permissions." }, { status: 403 });
  }
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const requested = Array.isArray(body.roles) ? body.roles.map((r) => String(r).toLowerCase()) : [];
  if (!requested.length) return NextResponse.json({ error: "roles_required" }, { status: 400 });
  if (requested.includes("admin")) {
    return NextResponse.json({ error: "admin_role_protected", message: "The Administrator role is immutable." }, { status: 400 });
  }
  await connectDB();
  const roles = await getAccessRoles();
  const roleMap = new Map(roles.map((r) => [r.key, r]));
  for (const key of requested) if (!roleMap.has(key)) return NextResponse.json({ error: "invalid_role", role: key }, { status: 400 });

  const restored: Array<{ key: string; previous: unknown; after: unknown }> = [];
  for (const key of requested) {
    const role = roleMap.get(key)!;
    const isSystem = (SYSTEM_ROLE_KEYS as readonly string[]).includes(key);
    const baseline = isSystem ? defaultGrantsFor(key) : defaultGrantsFor(role.compatRole);
    await AccessRole.updateOne({ key }, { $set: { grants: baseline, updatedBy: session.id, updatedByName: session.name } });
    restored.push({ key, previous: role.grants, after: baseline });
    await writeAudit({
      userId: session.id,
      userName: session.name,
      action: "access.defaults_restored",
      entityType: "AccessRole",
      entityId: key,
      details: JSON.stringify({ baseline: isSystem ? "built-in baseline" : `compat baseline (${role.compatRole})`, before: role.grants, after: baseline }),
    });
  }
  const version = await bumpPermissionVersion();
  return NextResponse.json({ ok: true, version, restored, roles: await getAccessRoles() });
}
