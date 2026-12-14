import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { Location, User } from "@/models";
import { accessAllows, resolveUserAccess } from "@/lib/access/server";
import { getAccessRoles } from "@/lib/access/server";
import { hashPassword } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { isValidEmail, safeUser, validateNewPassword } from "@/lib/access/password-policy";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const access = await resolveUserAccess(session.id);
  if (!access || !accessAllows(access, ["user-management"], "view")) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  await connectDB();
  const sp = new URL(req.url).searchParams;
  const q = String(sp.get("q") || "").trim().slice(0, 80);
  const role = String(sp.get("role") || "").trim().toLowerCase();
  const status = String(sp.get("status") || "").trim().toLowerCase();
  const page = Math.max(1, Number(sp.get("page") || 1) || 1);
  const limit = Math.min(50, Math.max(5, Number(sp.get("limit") || 10) || 10));

  const filter: Record<string, unknown> = {};
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ name: rx }, { email: rx }, { phone: rx }];
  }
  if (role) filter.role = role;
  if (status === "active") filter.isActive = true;
  if (status === "inactive") filter.isActive = false;

  const [docs, total, activeCount, inactiveCount, roles, locations, roleCounts] = await Promise.all([
    User.find(filter)
      .select("name email role phone isActive avatarUrl locationIds createdAt updatedAt")
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
    User.countDocuments({ isActive: { $ne: false } }),
    User.countDocuments({ isActive: false }),
    getAccessRoles(),
    Location.find({}).select("name code").sort({ name: 1 }).lean(),
    User.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]),
  ]);
  const countMap = new Map(roleCounts.map((r) => [String(r._id), Number(r.count || 0)]));

  return NextResponse.json({
    data: (docs as Array<Record<string, unknown>>).map(safeUser),
    total,
    page,
    limit,
    summary: {
      totalUsers: await User.countDocuments({}),
      activeUsers: activeCount,
      inactiveUsers: inactiveCount,
      availableRoles: roles.length,
    },
    roleCounts: Object.fromEntries(roles.map((r) => [r.key, countMap.get(r.key) || 0])),
    roles: roles.map((r) => ({ key: r.key, name: r.name, isSystem: r.isSystem, compatRole: r.compatRole, userCount: r.userNameCount || 0 })),
    locations: (locations as Array<Record<string, unknown>>).map((l) => ({ id: String(l._id), name: String(l.name || ""), code: String(l.code || "") })),
    canManage: Boolean(access.isAdmin),
  });
}

export async function POST(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const access = await resolveUserAccess(session.id);
  if (!access || !accessAllows(access, ["user-management"], "manage_users")) {
    return NextResponse.json({ error: "forbidden", message: "Only an administrator can create users." }, { status: 403 });
  }
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const role = String(body.role || "cashier").trim().toLowerCase();
  const phone = String(body.phone || "").trim();
  const isActive = body.isActive !== false;
  if (name.length < 2) return NextResponse.json({ error: "name_required" }, { status: 400 });
  if (!isValidEmail(email)) return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  if (body.confirmPassword !== undefined && String(body.confirmPassword) !== password) {
    return NextResponse.json({ error: "password_mismatch" }, { status: 400 });
  }
  const pwdError = validateNewPassword(password);
  if (pwdError) return NextResponse.json({ error: pwdError }, { status: 400 });

  await connectDB();
  const roleDoc = await getAccessRoles();
  if (!roleDoc.some((r) => r.key === role)) return NextResponse.json({ error: "invalid_role" }, { status: 400 });
  const existing = await User.findOne({ email }).select("_id").lean();
  if (existing) return NextResponse.json({ error: "email_exists" }, { status: 409 });

  const passwordHash = await hashPassword(password);
  const locationIds = Array.isArray(body.locationIds) ? body.locationIds.map((v) => String(v)).filter(Boolean) : [];
  const created = await User.create({
    name,
    email,
    passwordHash,
    role,
    phone,
    isActive,
    locale: "en",
    locationIds,
  });
  await writeAudit({
    userId: session.id,
    userName: session.name,
    action: "user.created",
    entityType: "User",
    entityId: String(created._id),
    details: JSON.stringify({ name, email, role, isActive }),
  });
  return NextResponse.json({ data: safeUser(created.toObject() as Record<string, unknown>) }, { status: 201 });
}
