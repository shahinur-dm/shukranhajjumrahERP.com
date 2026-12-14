import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { seedBootstrapHeaderOk } from "@/lib/seed-guard";

const PUBLIC = ["/login", "/api/auth/login", "/api/locale", "/api/favicon"];

export default async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  if (
    pathname === "/api/seed" &&
    req.method === "POST" &&
    seedBootstrapHeaderOk(req.headers.get("x-seed-bootstrap-secret"))
  ) {
    return NextResponse.next();
  }

  if (
    PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"))
  ) {
    return NextResponse.next();
  }

  // Server-side scheduler endpoint for flight SMS reminders. It performs its own
  // authorisation: the Vercel Cron secret (Authorization: Bearer <CRON_SECRET>)
  // or an authenticated administrator session. Without either it refuses to run.
  if (pathname === "/api/travel/sms/cron") {
    return NextResponse.next();
  }

  const REMOVED_STANDALONE_ROUTE =
    /^\/(services|products|stock\/adjustments|reports\/service|reports\/stock-adjustment)(\/.*)?$/.test(
      pathname,
    );

  const token = req.cookies.get("gp_erp_session")?.value;
  if (!token) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", req.url));
  }

  try {
    const secret = process.env.AUTH_SECRET;
    if (!secret) throw new Error("no secret");
    await jwtVerify(token, new TextEncoder().encode(secret));
    if (REMOVED_STANDALONE_ROUTE) {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }
    return NextResponse.next();
  } catch {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", req.url));
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
