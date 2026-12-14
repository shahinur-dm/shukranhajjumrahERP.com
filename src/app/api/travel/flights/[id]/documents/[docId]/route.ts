import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { FlightDocument, FlightSegment } from "@/models/travel";

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string; docId: string }> },
) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  const { id, docId } = await ctx.params;
  if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(docId)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const doc = await FlightDocument.findOne({ _id: docId, flightId: id }).select("originalFileName");
  if (!doc) return NextResponse.json({ error: "not_found" }, { status: 404 });

  await FlightDocument.deleteOne({ _id: docId, flightId: id });
  await FlightSegment.updateOne(
    { _id: id },
    {
      $push: {
        history: {
          action: "Document removed",
          summary: `Removed document ${doc.originalFileName}`,
          changedBy: session.id,
          changedByName: session.name,
          changedAt: new Date(),
          meta: { documentId: docId },
        },
      },
    },
  );

  return NextResponse.json({ ok: true });
}
