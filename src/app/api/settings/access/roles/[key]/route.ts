import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { User } from "@/models";
import { AccessRole } from "@/models/access";
import {
  accessAllows,
  bumpPermissionVersion,
  getAccessRoles,
  resolveUserAccess,
} from "@/lib/access/server";
import { writeAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

const ALLOWED_COMPAT = ["viewer", "cashier", "accountant", "manager"];

type Ctx = { params: Promise<{ key: string }> };

async function gate(sessionId: string, sessionName: string) {
  const access = await resolveUserAccess(sessionId);
  if (!access || !accessAllows(access, ["power-separator"], "manage_roles")) {
    return { error: NextResponse.json({ error: "forbidden", message: "Only an administrator can manage roles." }, { status: 403 }) };
  }
  return { access, error: null as NextResponse | null };
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const g = await gate(session.id, session.name);
  if (g.error) return g.error;
  const { key: rawKey } = await ctx.params;
  const key = String(rawKey || "").toLowerCase();
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  await connectDB();
  const role = await AccessRole.findOne({ key });
  if (!role) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (role.isSystem) {
    return NextResponse.json({ error: "system_role_protected", message: "Built-in roles keep their identifiers and names." }, { status: 400 });
  }
  const updates: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = String(body.name || "").trim();
    if (name.length < 2 || name.length > 60) return NextResponse.json({ error: "invalid_role_name" }, { status: 400 });
    const roles = await getAccessRoles();
    if (roles.some((r) => r.key !== key && r.name.toLowerCase() === name.toLowerCase())) {
      return NextResponse.json({ error: "role_name_exists" }, { status: 409 });
    }
    updates.name = name;
  }
  if (body.description !== undefined) updates.description = String(body.description || "").trim().slice(0, 400);
  if (body.compatRole !== undefined) {
    const compat = String(body.compatRole || "").trim().toLowerCase();
    if (!ALLOWED_COMPAT.includes(compat)) return NextResponse.json({ error: "invalid_compat_role" }, { status: 400 });
    updates.compatRole = compat;
  }
  if (!Object.keys(updates).length) return NextResponse.json({ error: "nothing_to_update" }, { status: 400 });
  const before = { name: role.name, description: role.description, compatRole: role.compatRole };
  Object.assign(role, updates);
  role.updatedBy = session.id;
  role.updatedByName = session.name;
  await role.save();
  await bumpPermissionVersion();
  await writeAudit({
    userId: session.id,
    userName: session.name,
    action: "role.updated",
    entityType: "AccessRole",
    entityId: key,
    details: JSON.stringify({ before, after: updates }),
  });
  return NextResponse.json({ ok: true, role: { key, name: role.name, description: role.description, compatRole: role.compatRole } });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const g = await gate(session.id, session.name);
  if (g.error) return g.error;
  const { key: rawKey } = await ctx.params;
  const key = String(rawKey || "").toLowerCase();
  await connectDB();
  const role = await AccessRole.findOne({ key });
  if (!role) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (role.isSystem) {
    return NextResponse.json({ error: "system_role_protected", message: "Built-in roles cannot be deleted." }, { status: 400 });
  }
  const userCount = await User.countDocuments({ role: key });
  if (userCount > 0) {
    return NextResponse.json(
      { error: "role_in_use", message: "Reassign all users of this role before deleting it.", userCount },
      { status: 409 },
    );
  }
  await AccessRole.deleteOne({ key });
  await bumpPermissionVersion();
  await writeAudit({
    userId: session.id,
    userName: session.name,
    action: "role.deleted",
    entityType: "AccessRole",
    entityId: key,
    details: JSON.stringify({ name: role.name, compatRole: role.compatRole }),
  });
  return NextResponse.json({ ok: true });
}
