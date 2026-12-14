import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { AccessRole } from "@/models/access";
import {
  accessAllows,
  ensureAccessRoles,
  getAccessRoles,
  normalizeGrants,
  resolveUserAccess,
} from "@/lib/access/server";
import { PROTECTED_ACTIONS, PROTECTED_MODULES, type ActionKey, type Grants } from "@/lib/access/registry";
import { bumpPermissionVersion } from "@/lib/access/server";
import { writeAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

const ALLOWED_COMPAT = ["viewer", "cashier", "accountant", "manager"];

export async function POST(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const access = await resolveUserAccess(session.id);
  if (!access || !accessAllows(access, ["power-separator"], "manage_roles")) {
    return NextResponse.json({ error: "forbidden", message: "Only an administrator can manage roles." }, { status: 403 });
  }
  await ensureAccessRoles();
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const name = String(body.name || "").trim();
  const description = String(body.description || "").trim().slice(0, 400);
  const compatRole = String(body.compatRole || "viewer").trim().toLowerCase();
  if (name.length < 2 || name.length > 60) return NextResponse.json({ error: "invalid_role_name" }, { status: 400 });
  if (!ALLOWED_COMPAT.includes(compatRole)) return NextResponse.json({ error: "invalid_compat_role" }, { status: 400 });
  await connectDB();
  const roles = await getAccessRoles();
  if (roles.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
    return NextResponse.json({ error: "role_name_exists" }, { status: 409 });
  }
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || "role";
  let key = `custom_${base}`;
  let n = 1;
  while (roles.some((r) => r.key === key)) {
    n += 1;
    key = `custom_${base}_${n}`;
  }
  const cloneFrom = String(body.cloneFrom || "").trim().toLowerCase();
  let grants: Grants = {};
  if (cloneFrom) {
    const source = roles.find((r) => r.key === cloneFrom);
    if (source) {
      // Custom roles never inherit protected modules or capabilities.
      const raw: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(source.grants)) {
        if (PROTECTED_MODULES.includes(k)) continue;
        raw[k] = v;
      }
      grants = normalizeGrants(raw);
    }
  } else {
    grants = normalizeGrants({ dashboard: ["view"], profile: ["view", "edit"] });
  }
  // Never keep protected actions on a custom role.
  const cleaned: Record<string, ActionKey[]> = {};
  for (const [k, v] of Object.entries(grants)) {
    const list = (v || []).filter((a) => !PROTECTED_ACTIONS.includes(a));
    if (list.length) cleaned[k] = list;
  }
  const created = await AccessRole.create({
    key,
    name,
    description,
    isSystem: false,
    compatRole,
    grants: cleaned,
    createdBy: session.id,
    createdByName: session.name,
    updatedBy: session.id,
    updatedByName: session.name,
  });
  const version = await bumpPermissionVersion();
  await writeAudit({
    userId: session.id,
    userName: session.name,
    action: "role.created",
    entityType: "AccessRole",
    entityId: key,
    details: JSON.stringify({ name, description, compatRole, cloneFrom: cloneFrom || null }),
  });
  return NextResponse.json({ ok: true, key: created.key, name, version }, { status: 201 });
}
