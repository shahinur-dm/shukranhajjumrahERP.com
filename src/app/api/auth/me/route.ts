import { NextResponse } from "next/server";
import { readSession } from "@/lib/auth";
import { currentPermissionVersion, resolveUserAccess } from "@/lib/access/server";

export const dynamic = "force-dynamic";

/** Authoritative effective permissions for the signed-in user (used by navigation). */
export async function GET() {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const access = await resolveUserAccess(session.id);
  if (!access || !access.isActive) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const version = await currentPermissionVersion();
  return NextResponse.json({
    user: {
      id: session.id,
      name: session.name,
      email: session.email,
      role: access.roleKey,
      roleLabel: access.roleName,
      compatRole: access.compatRole,
      isAdmin: access.isAdmin,
    },
    permissions: access.grants,
    overrides: access.overrides,
    version,
  });
}
