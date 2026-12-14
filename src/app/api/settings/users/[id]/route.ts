import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { readSession } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { User } from "@/models";
import { accessAllows, getAccessRoles, resolveUserAccess } from "@/lib/access/server";
import { writeAudit } from "@/lib/audit";
import { isValidEmail, safeUser } from "@/lib/access/password-policy";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const access = await resolveUserAccess(session.id);
  if (!access || !accessAllows(access, ["user-management"], "manage_users")) {
    return NextResponse.json({ error: "forbidden", message: "Only an administrator can edit users." }, { status: 403 });
  }
  const { id } = await ctx.params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  await connectDB();
  const user = await User.findById(id);
  if (!user) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const before = {
    name: String(user.name || ""),
    email: String(user.email || ""),
    role: String(user.role || ""),
    isActive: user.isActive !== false,
  };
  const updates: Record<string, unknown> = {};

  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (name.length < 2) return NextResponse.json({ error: "name_required" }, { status: 400 });
    updates.name = name;
  }
  if (body.email !== undefined) {
    const email = String(body.email).trim().toLowerCase();
    if (!isValidEmail(email)) return NextResponse.json({ error: "invalid_email" }, { status: 400 });
    const clash = await User.findOne({ email, _id: { $ne: user._id } }).select("_id").lean();
    if (clash) return NextResponse.json({ error: "email_exists" }, { status: 409 });
    updates.email = email;
  }
  if (body.phone !== undefined) updates.phone = String(body.phone || "").trim();
  if (body.avatarUrl !== undefined && String(body.avatarUrl).length < 1_200_000) {
    updates.avatarUrl = String(body.avatarUrl || "");
  }
  if (body.locationIds !== undefined) {
    updates.locationIds = Array.isArray(body.locationIds) ? body.locationIds.map((v) => String(v)).filter(Boolean) : [];
  }
  if (body.role !== undefined) {
    const role = String(body.role).trim().toLowerCase();
    const roles = await getAccessRoles();
    if (!roles.some((r) => r.key === role)) return NextResponse.json({ error: "invalid_role" }, { status: 400 });
    updates.role = role;
  }
  if (body.isActive !== undefined) updates.isActive = body.isActive === true;

  // ---- Administrator recovery protection ------------------------------------
  const currentRole = String(user.role || "").toLowerCase();
  const nextRole = updates.role !== undefined ? String(updates.role) : currentRole;
  const nextActive = updates.isActive !== undefined ? Boolean(updates.isActive) : user.isActive !== false;
  const losesAdmin = currentRole === "admin" && (nextRole !== "admin" || !nextActive);
  if (losesAdmin) {
    const otherAdmins = await User.countDocuments({ role: "admin", isActive: true, _id: { $ne: user._id } });
    if (otherAdmins === 0) {
      return NextResponse.json(
        { error: "last_admin_protected", message: "The last active administrator cannot be deactivated or demoted." },
        { status: 400 },
      );
    }
  }
  if (String(user._id) === session.id && updates.isActive === false) {
    return NextResponse.json({ error: "cannot_deactivate_self", message: "You cannot deactivate your own account." }, { status: 400 });
  }

  if (!Object.keys(updates).length) return NextResponse.json({ error: "nothing_to_update" }, { status: 400 });
  Object.assign(user, updates);
  if (updates.isActive === false) {
    // Inactive accounts are rejected on every request; also move the session
    // generation so a later reactivation never resurrects an old token.
    user.sessionVersion = Number((user as { sessionVersion?: number }).sessionVersion || 0) + 1;
  }
  await user.save();

  await writeAudit({
    userId: session.id,
    userName: session.name,
    action: "user.updated",
    entityType: "User",
    entityId: String(user._id),
    details: JSON.stringify({
      before,
      after: {
        name: String(user.name || ""),
        email: String(user.email || ""),
        role: String(user.role || ""),
        isActive: user.isActive !== false,
      },
      fields: Object.keys(updates),
    }),
  });
  return NextResponse.json({ data: safeUser(user.toObject() as Record<string, unknown>) });
}
