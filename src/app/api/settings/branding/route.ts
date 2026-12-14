import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { Business } from "@/models";
import { resolveUserAccess } from "@/lib/access/server";
import { writeAudit } from "@/lib/audit";
import { validateImageDataUrl, type ImageKind } from "@/lib/image-validate";

export const dynamic = "force-dynamic";

async function requireBrandingAdmin() {
  const session = await readSession();
  if (!session) return { session: null, access: null, error: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  const access = await resolveUserAccess(session.id);
  if (!access) return { session: null, access: null, error: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  if (!access.isAdmin) {
    return { session, access, error: NextResponse.json({ error: "forbidden", message: "Only an authorised administrator can change company branding." }, { status: 403 }) };
  }
  await connectDB();
  return { session, access, error: null as NextResponse | null };
}

export async function POST(req: NextRequest) {
  const gate = await requireBrandingAdmin();
  if (gate.error || !gate.session) return gate.error!;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const kind: ImageKind = body.kind === "favicon" ? "favicon" : body.kind === "logo" ? "logo" : ("" as ImageKind);
  if (!kind) return NextResponse.json({ error: "invalid_kind" }, { status: 400 });
  const checked = validateImageDataUrl(String(body.dataUrl || ""), kind);
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
  const field = kind === "logo" ? "logoUrl" : "faviconUrl";
  const business = (await Business.findOne().lean()) as { _id?: unknown } | null;
  if (!business) return NextResponse.json({ error: "business_not_found" }, { status: 404 });
  await Business.updateOne({ _id: business._id }, { $set: { [field]: checked.dataUrl } });
  await writeAudit({
    userId: gate.session.id,
    userName: gate.session.name,
    action: kind === "logo" ? "branding.logo_updated" : "branding.favicon_updated",
    entityType: "Business",
    entityId: String(business._id),
    details: JSON.stringify({ kind, mime: checked.mime, bytes: checked.bytes, width: checked.width, height: checked.height }),
  });
  return NextResponse.json({
    ok: true,
    kind,
    [kind === "logo" ? "logoUrl" : "faviconUrl"]: checked.dataUrl,
    size: { bytes: checked.bytes, width: checked.width, height: checked.height, mime: checked.mime },
  });
}

export async function DELETE(req: NextRequest) {
  const gate = await requireBrandingAdmin();
  if (gate.error || !gate.session) return gate.error!;
  const kind = new URL(req.url).searchParams.get("kind") === "favicon" ? "favicon" : new URL(req.url).searchParams.get("kind") === "logo" ? "logo" : null;
  if (!kind) return NextResponse.json({ error: "invalid_kind" }, { status: 400 });
  const business = (await Business.findOne().lean()) as { _id?: unknown } | null;
  if (!business) return NextResponse.json({ error: "business_not_found" }, { status: 404 });
  const field = kind === "logo" ? "logoUrl" : "faviconUrl";
  await Business.updateOne({ _id: business._id }, { $set: { [field]: "" } });
  await writeAudit({
    userId: gate.session.id,
    userName: gate.session.name,
    action: kind === "logo" ? "branding.logo_restored" : "branding.favicon_restored",
    entityType: "Business",
    entityId: String(business._id),
    details: JSON.stringify({ kind, restoredTo: "official_default" }),
  });
  return NextResponse.json({ ok: true, kind, restored: true });
}
