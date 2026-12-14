import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { readSession, hashPassword } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { User } from "@/models";
import { accessAllows, resolveUserAccess } from "@/lib/access/server";
import { writeAudit } from "@/lib/audit";
import { validateNewPassword } from "@/lib/access/password-policy";

export const dynamic = "force-dynamic";

/** Administrator-initiated password reset. Never reads or returns password data. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const access = await resolveUserAccess(session.id);
  if (!access || !accessAllows(access, ["user-management"], "manage_users")) {
    return NextResponse.json({ error: "forbidden", message: "Only an administrator can reset passwords." }, { status: 403 });
  }
  const { id } = await ctx.params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const password = String(body.password || "");
  const confirm = body.confirmPassword !== undefined ? String(body.confirmPassword || "") : password;
  if (password !== confirm) return NextResponse.json({ error: "password_mismatch" }, { status: 400 });
  const policyError = validateNewPassword(password);
  if (policyError) return NextResponse.json({ error: policyError }, { status: 400 });

  await connectDB();
  const user = await User.findById(id).select("_id name email role");
  if (!user) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const passwordHash = await hashPassword(password);
  await User.updateOne(
    { _id: user._id },
    { $set: { passwordHash }, $inc: { sessionVersion: 1 } },
  );
  await writeAudit({
    userId: session.id,
    userName: session.name,
    action: "user.password_reset",
    entityType: "User",
    entityId: String(user._id),
    details: JSON.stringify({ targetEmail: String(user.email || ""), sessionsInvalidated: true }),
  });
  return NextResponse.json({ ok: true, sessionsInvalidated: true, selfReset: String(user._id) === session.id });
}
