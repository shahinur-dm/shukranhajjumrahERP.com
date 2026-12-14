import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { readSession } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { User } from "@/models";
import { ActivityLog } from "@/models";
import { accessAllows, resolveUserAccess } from "@/lib/access/server";
import { safeUser } from "@/lib/access/password-policy";

export const dynamic = "force-dynamic";

/** Effective permissions (role grants + overrides) and recorded activity of a user. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const actor = await resolveUserAccess(session.id);
  if (!actor || (!accessAllows(actor, ["user-management"], "view") && !accessAllows(actor, ["power-separator"], "view"))) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const { id } = await ctx.params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await connectDB();
  const target = (await User.findById(id).select("name email role phone isActive avatarUrl locationIds createdAt updatedAt").lean()) as Record<string, unknown> | null;
  if (!target) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const access = await resolveUserAccess(id);
  if (!access) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const logs = (await ActivityLog.find({ $or: [{ userId: target._id }, { entityType: "User", entityId: String(target._id) }] })
    .sort({ createdAt: -1 })
    .limit(20)
    .select("userName action entityType details createdAt")
    .lean()) as Array<Record<string, unknown>>;
  return NextResponse.json({
    user: safeUser(target),
    access: {
      roleKey: access.roleKey,
      roleName: access.roleName,
      compatRole: access.compatRole,
      isAdmin: access.isAdmin,
      permissions: access.grants,
      overrides: access.overrides,
      source: access.isAdmin ? "Administrator (immutable full access)" : "Role grants + user overrides",
    },
    activity: logs.map((l) => ({
      userName: String(l.userName || ""),
      action: String(l.action || ""),
      entityType: String(l.entityType || ""),
      details: String(l.details || ""),
      createdAt: l.createdAt ? new Date(String(l.createdAt)).toISOString() : null,
    })),
    lastLogin: null,
  });
}
