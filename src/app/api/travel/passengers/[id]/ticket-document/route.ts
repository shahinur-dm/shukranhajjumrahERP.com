import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { validateTicketDocumentInput } from "@/lib/travel/ticket-documents";
import { Passenger, PassengerTask, TicketDocument } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

type LeanTicketDoc = {
  _id: unknown;
  passengerId: unknown;
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
  uploadedByName?: string;
  createdAt?: Date;
  updatedAt?: Date;
};

export async function GET(req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:passengers.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;

  const pax = await Passenger.findOne({ _id: id, isDeleted: false }).select("_id paxCode").lean();
  if (!pax) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const requestedDocId = req.nextUrl.searchParams.get("docId");
  const download = req.nextUrl.searchParams.get("download") === "1";
  const inline = req.nextUrl.searchParams.get("inline") === "1";
  const mode = req.nextUrl.searchParams.get("mode") || "";

  let targetDocId = requestedDocId || "";
  if (!targetDocId) {
    const task = (await PassengerTask.findOne({ passengerId: id, taskType: "ticket" })
      .select("ticketDocumentId")
      .lean()) as { ticketDocumentId?: unknown } | null;
    if (task?.ticketDocumentId) {
      targetDocId = String(task.ticketDocumentId);
    }
  }

  if (!targetDocId) {
    return NextResponse.json({ error: "document_not_found" }, { status: 404 });
  }

  const doc = (await TicketDocument.findOne({ _id: targetDocId, passengerId: id }).lean()) as LeanTicketDoc | null;
  if (!doc) {
    return NextResponse.json({ error: "document_not_found" }, { status: 404 });
  }

  if (mode === "meta") {
    return NextResponse.json({
      data: {
        _id: String(doc._id),
        passengerId: String(doc.passengerId),
        originalFileName: doc.originalFileName,
        mimeType: doc.mimeType,
        fileSize: doc.fileSize,
        uploadedByName: doc.uploadedByName || "",
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      },
    });
  }

  if (download || inline) {
    const m = doc.dataUrl.match(/^data:([^;,]+);base64,(.+)$/);
    if (!m) return NextResponse.json({ error: "invalid_document" }, { status: 400 });
    const buf = Buffer.from(m[2], "base64");
    const safeName = doc.originalFileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const disposition = download ? "attachment" : "inline";
    return new NextResponse(buf, {
      headers: {
        "Content-Type": doc.mimeType || m[1] || "application/octet-stream",
        "Content-Disposition": `${disposition}; filename="${safeName}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  return NextResponse.json({
    data: {
      _id: String(doc._id),
      passengerId: String(doc.passengerId),
      originalFileName: doc.originalFileName,
      mimeType: doc.mimeType,
      fileSize: doc.fileSize,
      dataUrl: doc.dataUrl,
      uploadedByName: doc.uploadedByName || "",
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    },
  });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  const pax = (await Passenger.findOne({ _id: id, isDeleted: false })
    .select("_id paxCode")
    .lean()) as { _id: unknown; paxCode: string } | null;
  if (!pax) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const validateOnly = req.nextUrl.searchParams.get("validateOnly") === "1";

  try {
    const contentType = req.headers.get("content-type") || "";
    let fileName: unknown;
    let claimedMime: unknown;
    let rawBuffer: Buffer | undefined;
    let dataUrl: unknown;

    if (contentType.includes("multipart/form-data")) {
      const fd = await req.formData();
      const file = fd.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "missing_file", message: "Please select a ticket file." },
          { status: 400 },
        );
      }
      fileName = file.name;
      claimedMime = file.type;
      rawBuffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = await req.json();
      fileName = body.fileName;
      claimedMime = body.claimedMime;
      dataUrl = body.dataUrl;
    }

    const validated = await validateTicketDocumentInput({
      fileName,
      claimedMime,
      rawBuffer,
      dataUrl,
    });

    if (validateOnly) {
      return NextResponse.json({
        ok: true,
        validated: {
          originalFileName: validated.originalFileName,
          mimeType: validated.mimeType,
          fileSize: validated.fileSize,
          dataUrl: validated.dataUrl,
        },
      });
    }

    let task = await PassengerTask.findOne({ passengerId: id, taskType: "ticket" });
    if (!task) {
      task = new PassengerTask({ passengerId: id, taskType: "ticket", status: "pending" });
    }
    const previousDocId = task.ticketDocumentId ? String(task.ticketDocumentId) : "";

    const createdDoc = await TicketDocument.create({
      passengerId: id,
      taskId: task._id,
      originalFileName: validated.originalFileName,
      privateStorageKey: `ticket-docs/${id}/${Date.now()}-${validated.originalFileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`,
      mimeType: validated.mimeType,
      fileSize: validated.fileSize,
      dataUrl: validated.dataUrl,
      uploadedBy: session.id,
      uploadedByName: session.name,
    });

    try {
      task.ticketDocumentId = createdDoc._id;
      task.ticketDocumentMeta = {
        fileName: validated.originalFileName,
        mimeType: validated.mimeType,
        fileSize: validated.fileSize,
        uploadedAt: new Date(),
      };
      await task.save();
    } catch (saveErr) {
      await TicketDocument.deleteOne({ _id: createdDoc._id }).catch(() => undefined);
      throw saveErr;
    }

    if (previousDocId && previousDocId !== String(createdDoc._id)) {
      await TicketDocument.deleteOne({ _id: previousDocId, passengerId: id }).catch(() => undefined);
    }

    await recordTravelAudit({
      module: "passengers",
      entityType: "TicketDocument",
      entityId: String(createdDoc._id),
      action: previousDocId ? "replace_ticket_document" : "upload_ticket_document",
      summary: `${previousDocId ? "Replaced" : "Attached"} ticket document (${validated.mimeType}) for passenger ${pax.paxCode}`,
      meta: {
        passengerId: id,
        mimeType: validated.mimeType,
        fileSize: validated.fileSize,
      },
      actorId: session.id,
      actorName: session.name,
    });

    return NextResponse.json(
      {
        ok: true,
        data: {
          _id: String(createdDoc._id),
          passengerId: id,
          originalFileName: createdDoc.originalFileName,
          mimeType: createdDoc.mimeType,
          fileSize: createdDoc.fileSize,
          uploadedByName: createdDoc.uploadedByName,
          createdAt: createdDoc.createdAt,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid ticket document upload.";
    return NextResponse.json({ error: "invalid_document", message }, { status: 400 });
  }
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  const task = await PassengerTask.findOne({ passengerId: id, taskType: "ticket" });
  if (!task || !task.ticketDocumentId) {
    return NextResponse.json({ error: "document_not_found" }, { status: 404 });
  }

  const deletedId = String(task.ticketDocumentId);
  task.ticketDocumentId = null;
  task.ticketDocumentMeta = { fileName: "", mimeType: "", fileSize: 0, uploadedAt: null };
  await task.save();
  await TicketDocument.deleteOne({ _id: deletedId, passengerId: id }).catch(() => undefined);

  await recordTravelAudit({
    module: "passengers",
    entityType: "TicketDocument",
    entityId: deletedId,
    action: "delete_ticket_document",
    summary: `Removed ticket document from passenger ${id}`,
    meta: { passengerId: id, ticketDocumentId: deletedId },
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ ok: true });
}
