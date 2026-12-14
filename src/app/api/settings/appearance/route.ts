import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { Business } from "@/models";
import { appearancePayload, accessAllows, getCompanyAppearance, getPersonalAppearance, resolveAppearance, resolveUserAccess, saveAppearance } from "@/lib/access/server";
import { writeAudit } from "@/lib/audit";
import { THEME_PRESETS, themeByKey } from "@/lib/themes";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const access = await resolveUserAccess(session.id);
  if (!access) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await connectDB();
  const [resolved, business] = await Promise.all([
    resolveAppearance(session.id),
    Business.findOne().select("logoUrl faviconUrl").lean(),
  ]);
  const canManageCompany = accessAllows(access, ["theme-background"], "edit");
  return NextResponse.json({
    company: resolved.company,
    personal: resolved.personal,
    effective: resolved.effective,
    presets: THEME_PRESETS,
    canManageCompany,
    canManageBranding: access.isAdmin,
    editableScopes: { company: canManageCompany, user: true },
    branding: {
      logoUrl: String((business as { logoUrl?: string } | null)?.logoUrl || ""),
      faviconUrl: String((business as { faviconUrl?: string } | null)?.faviconUrl || ""),
    },
    roleKey: access.roleKey,
    roleName: access.roleName,
  });
}

export async function PUT(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const access = await resolveUserAccess(session.id);
  if (!access) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const scope = body.scope === "company" ? "company" : body.scope === "user" ? "user" : null;
  if (!scope) return NextResponse.json({ error: "invalid_scope" }, { status: 400 });
  if (scope === "company" && !accessAllows(access, ["theme-background"], "edit")) {
    return NextResponse.json({ error: "forbidden", message: "Only an authorised administrator can change the company theme." }, { status: 403 });
  }
  const themeRaw = String(body.theme || "");
  const preset = THEME_PRESETS.find((p) => p.key === themeRaw);
  if (!preset) return NextResponse.json({ error: "invalid_theme" }, { status: 400 });

  const previous = scope === "company" ? await getCompanyAppearance() : await getPersonalAppearance(session.id);
  const saved = await saveAppearance({
    scope,
    userId: scope === "user" ? session.id : undefined,
    state: { theme: preset.key, motion: body.motion === true, glass: body.glass === true },
    actorId: session.id,
    actorName: session.name,
  });
  await writeAudit({
    userId: session.id,
    userName: session.name,
    action: scope === "company" ? "appearance.company_updated" : "appearance.personal_updated",
    entityType: scope === "company" ? "Appearance" : "User",
    entityId: scope === "company" ? "company" : session.id,
    details: JSON.stringify({
      scope,
      theme: { from: previous?.theme || "unset", to: saved.theme },
      motion: { from: previous?.motion ?? null, to: saved.motion },
      glass: { from: previous?.glass ?? null, to: saved.glass },
    }),
  });
  const resolved = await resolveAppearance(session.id);
  return NextResponse.json({
    ...resolved,
    ...appearancePayload(resolved.effective, scope, scope === "company" ? "admin" : "self"),
    themeName: themeByKey(saved.theme).name,
  });
}
