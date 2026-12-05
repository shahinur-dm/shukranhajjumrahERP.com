import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { Passenger } from "@/models/travel";

const ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const MAX_DATA_URL_CHARS = 2_200_000; // ~1.6MB binary

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { error } = await requireTravelPermission("travel:passengers.documents");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;
  const kind = req.nextUrl.searchParams.get("kind") === "photo" ? "photo" : "passport";

  const pax = await Passenger.findOne({ _id: id, isDeleted: false })
    .select("photoDataUrl photoMime photoName passportCopyDataUrl passportCopyMime passportCopyName")
    .lean() as {
    photoDataUrl?: string;
    photoMime?: string;
    photoName?: string;
    passportCopyDataUrl?: string;
    passportCopyMime?: string;
    passportCopyName?: string;
  } | null;

  if (!pax) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const dataUrl = kind === "photo" ? pax.photoDataUrl : pax.passportCopyDataUrl;
  const mime = kind === "photo" ? pax.photoMime : pax.passportCopyMime;
  const fileName = kind === "photo" ? pax.photoName || "photo" : pax.passportCopyName || "passport";

  if (!dataUrl) {
    return NextResponse.json({ error: "document_not_uploaded" }, { status: 404 });
  }

  const download = req.nextUrl.searchParams.get("download") === "1";
  if (download) {
    const m = dataUrl.match(/^data:([^;,]+);base64,(.+)$/);
    if (!m) return NextResponse.json({ error: "invalid_document" }, { status: 400 });
    const buf = Buffer.from(m[2], "base64");
    return new NextResponse(buf, {
      headers: {
        "Content-Type": mime || m[1] || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${fileName.replace(/[^a-zA-Z0-9._-]/g, "_")}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json({ data: { dataUrl, mime, fileName } });
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  const kind = body.kind === "photo" ? "photo" : "passport";
  const dataUrl = String(body.dataUrl || "");
  const fileName = String(body.fileName || kind).slice(0, 120);

  const m = dataUrl.match(/^data:([^;,]+);base64,(.+)$/);
  if (!m) {
    return NextResponse.json({ error: "invalid_file_format" }, { status: 400 });
  }
  const mime = m[1];
  if (!ALLOWED_MIMES.has(mime)) {
    return NextResponse.json(
      { error: "unsupported_file_type", message: "Allowed types: JPEG, PNG, WebP, PDF." },
      { status: 400 },
    );
  }
  if (kind === "photo" && mime === "application/pdf") {
    return NextResponse.json({ error: "photo_must_be_image" }, { status: 400 });
  }
  if (dataUrl.length > MAX_DATA_URL_CHARS) {
    return NextResponse.json({ error: "file_too_large", message: "Document must be under 1.5MB." }, { status: 400 });
  }

  const update =
    kind === "photo"
      ? { photoDataUrl: dataUrl, photoMime: mime, photoName: fileName, updatedBy: session.id }
      : { passportCopyDataUrl: dataUrl, passportCopyMime: mime, passportCopyName: fileName, updatedBy: session.id };

  const updated = await Passenger.findOneAndUpdate(
    { _id: id, isDeleted: false },
    { $set: update },
    { new: true },
  );
  if (!updated) return NextResponse.json({ error: "not_found" }, { status: 404 });

  await recordTravelAudit({
    module: "passengers",
    entityType: "Passenger",
    entityId: id,
    action: "upload_document",
    summary: `Uploaded ${kind} document (${fileName})`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ ok: true, kind, fileName, mime });
}
