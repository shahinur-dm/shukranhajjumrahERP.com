import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { validateAgentDocumentInput, type ValidatedAgentDocument } from "@/lib/travel/agent-documents";
import { applyAgentOpeningBalanceDelta, type OpeningBalanceDirection } from "@/lib/travel/agent-opening-balance";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { AgentDocument, TravelAgent } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:agents.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  const existingAgent = (await TravelAgent.findOne({ _id: id, isDeleted: false })
    .select("_id agentCode name openingBalance")
    .lean()) as { _id: unknown; agentCode: string; name: string; openingBalance?: number } | null;
  if (!existingAgent) {
    return NextResponse.json({ error: "not_found", message: "Agent not found." }, { status: 404 });
  }

  try {
    const contentType = req.headers.get("content-type") || "";
    let rawAmount: unknown = 0;
    let rawDirection: unknown = "agent_owes";
    let rawMode: unknown = "set";
    let rawDate: unknown = "";
    let rawReference: unknown = "";
    let rawNotes: unknown = "";
    let fileEntry: File | null = null;
    let jsonDoc: { fileName?: unknown; claimedMime?: unknown; dataUrl?: unknown } | null = null;

    if (contentType.includes("multipart/form-data")) {
      const fd = await req.formData();
      rawAmount = fd.get("amount");
      rawDirection = fd.get("direction");
      rawMode = fd.get("mode");
      rawDate = fd.get("effectiveDate");
      rawReference = fd.get("reference");
      rawNotes = fd.get("notes");
      const f = fd.get("file");
      if (f instanceof File && f.size > 0) fileEntry = f;
    } else {
      const body = await req.json();
      rawAmount = body.amount;
      rawDirection = body.direction;
      rawMode = body.mode;
      rawDate = body.effectiveDate;
      rawReference = body.reference;
      rawNotes = body.notes;
      if (body.dataUrl) {
        jsonDoc = {
          fileName: body.fileName || body.originalFileName,
          claimedMime: body.mimeType || body.claimedMime,
          dataUrl: body.dataUrl,
        };
      }
    }

    const amountNum = Number(rawAmount ?? 0);
    if (!Number.isFinite(amountNum) || amountNum < 0) {
      return NextResponse.json(
        { error: "invalid_amount", message: "Opening balance amount must be 0 or greater." },
        { status: 400 },
      );
    }
    const amount = roundMoney(amountNum);
    const direction: OpeningBalanceDirection =
      String(rawDirection || "agent_owes") === "advance_held" ? "advance_held" : "agent_owes";
    const mode = String(rawMode || "set") === "add" ? "add" : "set";
    const notes = String(rawNotes || "").trim().slice(0, 500);
    const reference =
      String(rawReference || "").trim().slice(0, 120) ||
      (amount > 0 ? `OB-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}` : "");

    const dateStr = String(rawDate || "").trim();
    const effectiveDate = dateStr ? new Date(dateStr) : new Date();
    if (Number.isNaN(effectiveDate.getTime())) {
      return NextResponse.json(
        { error: "invalid_date", message: "Please provide a valid effective date." },
        { status: 400 },
      );
    }

    let validatedDoc: ValidatedAgentDocument | null = null;
    if (fileEntry) {
      validatedDoc = await validateAgentDocumentInput({
        documentType: "PREVIOUS_LEDGER",
        documentSide: "COMBINED",
        fileName: fileEntry.name,
        claimedMime: fileEntry.type,
        rawBuffer: Buffer.from(await fileEntry.arrayBuffer()),
      });
    } else if (jsonDoc?.dataUrl) {
      validatedDoc = await validateAgentDocumentInput({
        documentType: "PREVIOUS_LEDGER",
        documentSide: "COMBINED",
        fileName: jsonDoc.fileName,
        claimedMime: jsonDoc.claimedMime,
        dataUrl: jsonDoc.dataUrl,
      });
    }

    if (mode === "add" && amount === 0 && !validatedDoc) {
      return NextResponse.json(
        { error: "nothing_to_add", message: "Enter an amount or attach a previous statement document." },
        { status: 400 },
      );
    }

    const signedInput = amount === 0 ? 0 : direction === "agent_owes" ? amount : -amount;
    const currentOpening = roundMoney(existingAgent.openingBalance || 0);
    const targetSignedBalance = mode === "add" ? roundMoney(currentOpening + signedInput) : signedInput;

    const result = await applyAgentOpeningBalanceDelta({
      agentId: id,
      targetSignedBalance,
      effectiveDate,
      referenceNo: reference,
      actorId: session.id,
      actorName: session.name,
      reasonMemo: `${mode === "add" ? "Added to" : "Updated"} opening balance for ${existingAgent.agentCode} ${existingAgent.name}${reference ? ` (${reference})` : ""}`,
    });

    let createdDoc: Record<string, unknown> | null = null;
    if (validatedDoc) {
      const saved = await AgentDocument.create({
        agentId: id,
        documentType: validatedDoc.documentType,
        documentSide: validatedDoc.documentSide,
        originalFileName: validatedDoc.originalFileName,
        privateStorageKey: `agent-docs/${id}/previous-ledger-${Date.now()}`,
        mimeType: validatedDoc.mimeType,
        fileSize: validatedDoc.fileSize,
        dataUrl: validatedDoc.dataUrl,
        amount: amount > 0 ? amount : null,
        balanceDirection: amount > 0 ? direction : null,
        referenceNo: reference,
        documentDate: effectiveDate,
        notes,
        uploadedBy: session.id,
        uploadedByName: session.name,
      });
      createdDoc = {
        _id: saved._id,
        documentType: saved.documentType,
        documentSide: saved.documentSide,
        originalFileName: saved.originalFileName,
        mimeType: saved.mimeType,
        fileSize: saved.fileSize,
        amount: saved.amount,
        balanceDirection: saved.balanceDirection,
        referenceNo: saved.referenceNo,
        documentDate: saved.documentDate,
        notes: saved.notes,
        uploadedByName: saved.uploadedByName,
        createdAt: saved.createdAt,
      };
    }

    await recordTravelAudit({
      module: "agents",
      entityType: "TravelAgent",
      entityId: id,
      action: "update_opening_balance",
      summary: `Opening balance ${mode === "add" ? "adjusted" : "set"} for ${existingAgent.agentCode}: ${result.prevSigned} -> ${result.nextSigned} BDT${validatedDoc ? ` with proof ${validatedDoc.originalFileName}` : ""}`,
      meta: {
        mode,
        direction,
        amount,
        prevSigned: result.prevSigned,
        nextSigned: result.nextSigned,
        delta: result.delta,
        reference,
        documentAttached: Boolean(validatedDoc),
      },
      actorId: session.id,
      actorName: session.name,
    });

    return NextResponse.json({
      ok: true,
      data: {
        openingBalance: result.nextSigned,
        openingBalanceType: result.nextType,
        delta: result.delta,
        document: createdDoc,
      },
    });
  } catch (err) {
    const code = err instanceof Error ? err.message : "opening_balance_failed";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) || code }, { status: 400 });
  }
}
