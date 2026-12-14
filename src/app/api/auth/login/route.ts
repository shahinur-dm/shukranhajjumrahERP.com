import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { createSessionToken, applySessionCookie } from "@/lib/auth";
import { resolveLoginUser } from "@/lib/demo-admin";

export async function GET() {
  return NextResponse.json({ ok: true, method: "GET" });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    if (!email || !password) {
      return NextResponse.json({ error: "missing" }, { status: 400 });
    }

    await connectDB();
    const user = await resolveLoginUser(email, password);

    if (!user) {
      return NextResponse.json({ error: "invalid" }, { status: 401 });
    }

    if (!user.isActive) {
      return NextResponse.json({ error: "inactive" }, { status: 403 });
    }

    const userLocale = "en";
    const token = await createSessionToken({
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      roleKey: user.role,
      sessionVersion: Number((user as { sessionVersion?: number }).sessionVersion || 0),
      locale: userLocale,
    });

    const res = NextResponse.json({
      ok: true,
      user: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        roleKey: user.role,
        sessionVersion: Number((user as { sessionVersion?: number }).sessionVersion || 0),
        locale: userLocale,
      },
    });
    applySessionCookie(res, token);
    const localeCookie = "en";
    res.cookies.set("NEXT_LOCALE", localeCookie, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
    });
    return res;
  } catch (e) {
    console.error(e);
    const msg = e instanceof Error ? e.message : String(e);
    if (
      /ENOTFOUND|querySrv|ECONNREFUSED|MongoServerSelection|authentication failed|bad auth|MONGODB_URI is required|MongoMemory|ENOENT/i.test(
        msg,
      )
    ) {
      return NextResponse.json({ error: "db" }, { status: 503 });
    }
    return NextResponse.json({ error: "server" }, { status: 500 });
  }
}
