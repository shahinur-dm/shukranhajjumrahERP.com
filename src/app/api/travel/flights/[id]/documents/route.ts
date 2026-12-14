import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { validateFlightDocumentInput } from "@/lib/travel/flight-docs";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { FlightDocument, FlightSegment } from "@/models/travel";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const flight = await FlightSegment.findById(id).select("flightReference");
  if (!flight) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const body = (await req.json()) as { fileName?: unknown; claimedMime?: unknown; dataUrl?: unknown };
  let validated;
  try {
    validated = validateFlightDocumentInput({
      fileName: body.fileName,
      claimedMime: body.claimedMime,
      dataUrl: body.dataUrl,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "invalid_document", message: err instanceof Error ? err.message : "Invalid flight document." },
      { status: 400 },
    );
  }

  const doc = await FlightDocument.create({
    flightId: id,
    originalFileName: validated.originalFileName,
    privateStorageKey: `flight-docs/${id}/${Date.now()}-${validated.originalFileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`,
    dataUrl: validated.dataUrl,
    mimeType: validated.mimeType,
    fileSize: validated.fileSize,
    uploadedBy: session.id,
    uploadedByName: session.name,
  });

  await FlightSegment.updateOne(
    { _id: id },
    {
      $push: {
        history: {
          action: "Document attached",
          summary: `Attached document ${validated.originalFileName}`,
          changedBy: session.id,
          changedByName: session.name,
          changedAt: new Date(),
          meta: { documentId: String(doc._id) },
        },
      },
    },
  );

  return NextResponse.json(
    {
      data: {
        _id: String(doc._id),
        originalFileName: doc.originalFileName,
        mimeType: doc.mimeType,
        fileSize: doc.fileSize,
        uploadedByName: doc.uploadedByName,
        createdAt: doc.createdAt,
      },
    },
    { status: 201 },
  );
}
