import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { validateAgentDocumentInput } from "@/lib/travel/agent-documents";
import { applyAgentOpeningBalanceDelta } from "@/lib/travel/agent-opening-balance";
import { roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { AgentDocument, TravelAgent } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:agents.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;

  const agent = await TravelAgent.findOne({ _id: id, isDeleted: false }).select("_id name").lean();
  if (!agent) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const docId = req.nextUrl.searchParams.get("docId");
  const download = req.nextUrl.searchParams.get("download") === "1";

  if (docId) {
    const doc = await AgentDocument.findOne({ _id: docId, agentId: id }).lean() as {
      _id: unknown;
      documentType: string;
      documentSide: string;
      originalFileName: string;
      mimeType: string;
      fileSize: number;
      dataUrl: string;
      createdAt?: Date;
      updatedAt?: Date;
    } | null;
    if (!doc) return NextResponse.json({ error: "document_not_found" }, { status: 404 });

    if (download) {
      const m = doc.dataUrl.match(/^data:([^;,]+);base64,(.+)$/);
      if (!m) return NextResponse.json({ error: "invalid_document" }, { status: 400 });
      const buf = Buffer.from(m[2], "base64");
      const safeName = doc.originalFileName.replace(/[^a-zA-Z0-9._-]/g, "_");
      return new NextResponse(buf, {
        headers: {
          "Content-Type": doc.mimeType || m[1] || "application/octet-stream",
          "Content-Disposition": `attachment; filename="${safeName}"`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    return NextResponse.json({ data: doc });
  }

  const list = await AgentDocument.find({ agentId: id })
    .select("_id documentType documentSide originalFileName mimeType fileSize amount balanceDirection referenceNo documentDate notes uploadedByName createdAt updatedAt")
    .sort({ documentType: 1, createdAt: 1 })
    .lean();

  return NextResponse.json({ data: list });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:agents.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  const agent = await TravelAgent.findOne({ _id: id, isDeleted: false }).select("_id name agentCode").lean() as {
    _id: unknown;
    name: string;
    agentCode: string;
  } | null;
  if (!agent) return NextResponse.json({ error: "not_found" }, { status: 404 });

  try {
    const contentType = req.headers.get("content-type") || "";
    let documentType: unknown;
    let documentSide: unknown;
    let fileName: unknown;
    let claimedMime: unknown;
    let rawBuffer: Buffer | undefined;
    let dataUrl: unknown;
    let replaceDocId = "";

    if (contentType.includes("multipart/form-data")) {
      const fd = await req.formData();
      const file = fd.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "missing_file", message: "Please select a file." }, { status: 400 });
      }
      documentType = fd.get("documentType");
      documentSide = fd.get("documentSide");
      replaceDocId = String(fd.get("replaceDocId") || "");
      fileName = file.name;
      claimedMime = file.type;
      rawBuffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = await req.json();
      documentType = body.documentType;
      documentSide = body.documentSide;
      replaceDocId = String(body.replaceDocId || "");
      fileName = body.fileName;
      claimedMime = body.claimedMime;
      dataUrl = body.dataUrl;
    }

    const validated = await validateAgentDocumentInput({
      documentType,
      documentSide,
      fileName,
      claimedMime,
      rawBuffer,
      dataUrl,
    });

    let saved;
    if (replaceDocId) {
      saved = await AgentDocument.findOneAndUpdate(
        { _id: replaceDocId, agentId: id },
        {
          $set: {
            documentType: validated.documentType,
            documentSide: validated.documentSide,
            originalFileName: validated.originalFileName,
            mimeType: validated.mimeType,
            fileSize: validated.fileSize,
            dataUrl: validated.dataUrl,
            uploadedBy: session.id,
            uploadedByName: session.name,
          },
        },
        { new: true },
      );
      if (!saved) {
        return NextResponse.json({ error: "document_not_found" }, { status: 404 });
      }
    } else if (validated.documentType === "PREVIOUS_LEDGER") {
      saved = await AgentDocument.create({
        agentId: id,
        documentType: validated.documentType,
        documentSide: validated.documentSide,
        originalFileName: validated.originalFileName,
        privateStorageKey: `agent-docs/${id}/previous-ledger-${Date.now()}`,
        mimeType: validated.mimeType,
        fileSize: validated.fileSize,
        dataUrl: validated.dataUrl,
        uploadedBy: session.id,
        uploadedByName: session.name,
      });
    } else {
      // Replace existing same-slot KYC document (e.g., PHOTO or ID_CARD FRONT) cleanly without duplicate clutter
      saved = await AgentDocument.findOneAndUpdate(
        {
          agentId: id,
          documentType: validated.documentType,
          documentSide: validated.documentSide,
        },
        {
          $set: {
            originalFileName: validated.originalFileName,
            privateStorageKey: `agent-docs/${id}/${validated.documentType.toLowerCase()}-${validated.documentSide.toLowerCase()}`,
            mimeType: validated.mimeType,
            fileSize: validated.fileSize,
            dataUrl: validated.dataUrl,
            uploadedBy: session.id,
            uploadedByName: session.name,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
    }

    await recordTravelAudit({
      module: "agents",
      entityType: "AgentDocument",
      entityId: String(saved._id),
      action: replaceDocId ? "replace_document" : "upload_document",
      summary: `${replaceDocId ? "Replaced" : "Attached"} ${validated.documentType} (${validated.documentSide}) for agent ${agent.agentCode}`,
      meta: {
        agentId: id,
        documentType: validated.documentType,
        documentSide: validated.documentSide,
        mimeType: validated.mimeType,
        fileSize: validated.fileSize,
      },
      actorId: session.id,
      actorName: session.name,
    });

    return NextResponse.json(
      {
        ok: true,
        message: "Identification document attached.",
        data: {
          _id: saved._id,
          agentId: id,
          documentType: saved.documentType,
          documentSide: saved.documentSide,
          originalFileName: saved.originalFileName,
          mimeType: saved.mimeType,
          fileSize: saved.fileSize,
          uploadedByName: saved.uploadedByName,
          createdAt: saved.createdAt,
          updatedAt: saved.updatedAt,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save identification document.";
    return NextResponse.json({ error: "invalid_document", message }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:agents.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  const docId = req.nextUrl.searchParams.get("docId");
  const recalculate = req.nextUrl.searchParams.get("recalculate") === "1";
  if (!docId) {
    return NextResponse.json({ error: "docId_required" }, { status: 400 });
  }

  const deleted = await AgentDocument.findOneAndDelete({ _id: docId, agentId: id }).lean() as {
    _id: unknown;
    documentType: string;
    documentSide: string;
    amount?: number | null;
    balanceDirection?: string | null;
    originalFileName?: string;
  } | null;
  if (!deleted) {
    return NextResponse.json({ error: "document_not_found" }, { status: 404 });
  }

  if (recalculate && deleted.documentType === "PREVIOUS_LEDGER" && Number(deleted.amount || 0) > 0) {
    const agentRow = (await TravelAgent.findOne({ _id: id, isDeleted: false })
      .select("openingBalance")
      .lean()) as { openingBalance?: number } | null;
    if (agentRow) {
      const docSigned =
        deleted.balanceDirection === "advance_held"
          ? -roundMoney(Number(deleted.amount || 0))
          : roundMoney(Number(deleted.amount || 0));
      const nextSigned = roundMoney(roundMoney(agentRow.openingBalance || 0) - docSigned);
      await applyAgentOpeningBalanceDelta({
        agentId: id,
        targetSignedBalance: nextSigned,
        actorId: session.id,
        actorName: session.name,
        reasonMemo: `Reversed opening balance contribution from removed previous document ${deleted.originalFileName || docId}`,
      });
    }
  }

  await recordTravelAudit({
    module: "agents",
    entityType: "AgentDocument",
    entityId: String(docId),
    action: "delete_document",
    summary: `Removed ${deleted.documentType} (${deleted.documentSide}) from agent ${id}`,
    meta: { agentId: id, documentType: deleted.documentType, documentSide: deleted.documentSide },
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ ok: true });
}
