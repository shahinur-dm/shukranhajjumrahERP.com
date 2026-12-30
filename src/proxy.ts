import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { seedBootstrapHeaderOk } from "@/lib/seed-guard";
import { accessAllows, resolveUserAccess } from "@/lib/access/server";
import { apiRequirement, pageRequirement } from "@/lib/access/registry";

const PUBLIC = [
  "/login",
  "/inquiry",
  "/api/auth/login",
  "/api/locale",
  "/api/favicon",
  "/api/crm/webhooks/facebook",
  "/api/crm/webhooks/website",
  "/api/crm/webhooks/whatsapp",
  "/api/crm/public-inquiry",
];

function unauthorized(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", req.url));
}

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
  if (!token) return unauthorized(req);

  try {
    const secret = process.env.AUTH_SECRET;
    if (!secret) throw new Error("no secret");
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret));
    if (REMOVED_STANDALONE_ROUTE) {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }

    // Central, live permission enforcement (proxy runs on the Node.js runtime).
    // Role grants and user overrides are read from MongoDB for every request, so
    // permission changes and deactivations take effect on the very next request.
    const userId = String((payload as { id?: unknown })?.id || "");
    const sessionVersion = Number((payload as { sessionVersion?: unknown })?.sessionVersion || 0);
    let access = null;
    try {
      access = userId ? await resolveUserAccess(userId, sessionVersion) : null;
    } catch (err) {
      console.error("[proxy:access]", err instanceof Error ? err.message : err);
      access = null;
    }
    if (!access || !access.isActive) return unauthorized(req);

    if (pathname.startsWith("/api/")) {
      const need = apiRequirement(req.method, pathname, req.nextUrl.searchParams);
      if (need && !accessAllows(access, need.modules, need.action)) {
        return NextResponse.json(
          {
            error: "forbidden",
            module: need.modules[0] || "",
            action: need.action,
            message: "You do not have permission to perform this action.",
          },
          { status: 403 },
        );
      }
    } else {
      const modules = pageRequirement(pathname);
      if (modules && !accessAllows(access, modules, "view")) {
        const url = req.nextUrl.clone();
        const from = `${pathname}${req.nextUrl.search || ""}`;
        url.pathname = "/access-denied";
        url.search = `?from=${encodeURIComponent(from)}`;
        return NextResponse.rewrite(url);
      }
    }

    return NextResponse.next();
  } catch {
    return unauthorized(req);
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
