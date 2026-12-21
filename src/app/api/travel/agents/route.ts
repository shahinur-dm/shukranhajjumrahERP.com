import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { validateAgentDocumentInput, type ValidatedAgentDocument } from "@/lib/travel/agent-documents";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { postTravelJournal } from "@/lib/travel/accounting";
import { roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { AgentDocument, AgentLedgerEntry, Passenger, TravelAgent, TravelCommission, TravelInvoice, TravelReceipt } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:agents.view");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();

  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim();
  const agentType = sp.get("agentType") || "";
  const status = sp.get("status") || "";

  const filter: Record<string, unknown> = { isDeleted: false };
  if (q) {
    filter.$or = [
      { name: { $regex: q, $options: "i" } },
      { agentCode: { $regex: q, $options: "i" } },
      { phone: { $regex: q, $options: "i" } },
      { country: { $regex: q, $options: "i" } },
    ];
  }
  if (agentType) filter.agentType = agentType;
  if (status) filter.status = status;

  const agents = await TravelAgent.find(filter).sort({ createdAt: -1 }).lean();
  const agentIds = agents.map((a) => a._id);

  const [paxCounts, ledgerAgg, docAgg, invoiceAgg, advanceAgg, commissionAgg] = await Promise.all([
    agentIds.length
      ? Passenger.aggregate([
          { $match: { isDeleted: false, agentId: { $in: agentIds } } },
          { $group: { _id: "$agentId", count: { $sum: 1 } } },
        ])
      : [],
    agentIds.length
      ? AgentLedgerEntry.aggregate([
          { $match: { agentId: { $in: agentIds }, isReversed: { $ne: true } } },
          {
            $group: {
              _id: "$agentId",
              totalBill: { $sum: "$debit" },
              totalCollected: { $sum: "$credit" },
            },
          },
        ])
      : [],
    agentIds.length
      ? AgentDocument.aggregate([
          { $match: { agentId: { $in: agentIds } } },
          {
            $group: {
              _id: "$agentId",
              totalCount: { $sum: 1 },
              types: { $addToSet: "$documentType" },
            },
          },
        ])
      : [],
    agentIds.length
      ? TravelInvoice.aggregate([
          { $match: { isVoided: false, clientType: "agent", agentId: { $in: agentIds } } },
          { $group: { _id: "$agentId", outstanding: { $sum: "$outstandingAmount" } } },
        ])
      : [],
    agentIds.length
      ? TravelReceipt.aggregate([
          { $match: { status: "posted", agentId: { $in: agentIds }, unallocatedAmount: { $gt: 0 } } },
          { $group: { _id: "$agentId", advance: { $sum: "$unallocatedAmount" } } },
        ])
      : [],
    agentIds.length
      ? TravelCommission.aggregate([
          { $match: { agentId: { $in: agentIds }, approvalStatus: "approved", status: { $in: ["payable", "partially_paid"] } } },
          { $group: { _id: "$agentId", commissionPayable: { $sum: "$outstandingAmount" } } },
        ])
      : [],
  ]);

  const paxMap = new Map<string, number>();
  for (const row of paxCounts) paxMap.set(String(row._id), Number(row.count || 0));

  const docSummaryMap = new Map<
    string,
    { totalCount: number; hasPhoto: boolean; hasIdCard: boolean; hasPassport: boolean }
  >();
  for (const row of docAgg) {
    const types = Array.isArray(row.types) ? (row.types as string[]) : [];
    docSummaryMap.set(String(row._id), {
      totalCount: Number(row.totalCount || 0),
      hasPhoto: types.includes("PHOTO"),
      hasIdCard: types.includes("ID_CARD"),
      hasPassport: types.includes("PASSPORT"),
    });
  }

  const ledgerMap = new Map<string, { totalBill: number; totalCollected: number }>();
  for (const row of ledgerAgg) {
    ledgerMap.set(String(row._id), {
      totalBill: roundMoney(row.totalBill || 0),
      totalCollected: roundMoney(row.totalCollected || 0),
    });
  }

  const receivableMap = new Map<string, number>();
  for (const row of invoiceAgg) receivableMap.set(String(row._id), roundMoney(row.outstanding || 0));
  const advanceMap = new Map<string, number>();
  for (const row of advanceAgg) advanceMap.set(String(row._id), roundMoney(row.advance || 0));
  const commissionMap = new Map<string, number>();
  for (const row of commissionAgg) commissionMap.set(String(row._id), roundMoney(row.commissionPayable || 0));

  const data = agents.map((agent) => {
    const agg = ledgerMap.get(String(agent._id)) || { totalBill: 0, totalCollected: 0 };
    const opening = roundMoney(agent.openingBalance || 0);
    const totalBilling = roundMoney(opening + agg.totalBill);
    const net = roundMoney(totalBilling - agg.totalCollected);
    const docSummary = docSummaryMap.get(String(agent._id)) || {
      totalCount: 0,
      hasPhoto: false,
      hasIdCard: false,
      hasPassport: false,
    };
    return {
      ...agent,
      totalPassengers: paxMap.get(String(agent._id)) || 0,
      totalBilling,
      totalCollected: agg.totalCollected,
      /** Open invoice balance billed to this agent (opening balance kept separate below). */
      invoiceReceivable: receivableMap.get(String(agent._id)) || 0,
      outstandingBalance: net > 0 ? net : 0,
      advanceBalance: net < 0 ? Math.abs(net) : 0,
      unallocatedAdvance: advanceMap.get(String(agent._id)) || 0,
      commissionPayable: commissionMap.get(String(agent._id)) || 0,
      openingBalanceClass: agent.openingBalanceType || (opening !== 0 ? (opening > 0 ? "legacy_agent_owes" : "legacy_advance_held") : "none"),
      documentSummary: docSummary,
    };
  });

  // Also return summary for Direct & Walk-in clients
  const [directWalkInPax, directWalkInLedger] = await Promise.all([
    Passenger.aggregate([
      { $match: { isDeleted: false, clientType: { $in: ["direct", "walk_in"] } } },
      { $group: { _id: "$clientType", count: { $sum: 1 } } },
    ]),
    AgentLedgerEntry.aggregate([
      { $match: { clientType: { $in: ["direct", "walk_in"] }, isReversed: { $ne: true } } },
      {
        $group: {
          _id: "$clientType",
          totalBill: { $sum: "$debit" },
          totalCollected: { $sum: "$credit" },
        },
      },
    ]),
  ]);

  return NextResponse.json({
    data,
    builtInClients: {
      direct: {
        passengers: directWalkInPax.find((r) => r._id === "direct")?.count || 0,
        totalBilling: roundMoney(directWalkInLedger.find((r) => r._id === "direct")?.totalBill || 0),
        totalCollected: roundMoney(directWalkInLedger.find((r) => r._id === "direct")?.totalCollected || 0),
      },
      walk_in: {
        passengers: directWalkInPax.find((r) => r._id === "walk_in")?.count || 0,
        totalBilling: roundMoney(directWalkInLedger.find((r) => r._id === "walk_in")?.totalBill || 0),
        totalCollected: roundMoney(directWalkInLedger.find((r) => r._id === "walk_in")?.totalCollected || 0),
      },
    },
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:agents.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  const name = String(body.name || "").trim();
  const phone = String(body.phone || "").trim();
  if (!name || !phone) {
    return NextResponse.json({ error: "validation_error", message: "Agent name and phone are required." }, { status: 400 });
  }

  const rawDocs = Array.isArray(body.documents) ? body.documents : [];
  if (rawDocs.length === 0) {
    return NextResponse.json(
      {
        error: "identification_document_required",
        message: "Please upload at least one agent photo, ID card, or passport copy.",
      },
      { status: 400 },
    );
  }

  const validatedDocs: ValidatedAgentDocument[] = [];
  for (const item of rawDocs) {
    if (!item || typeof item !== "object") {
      return NextResponse.json(
        {
          error: "invalid_document",
          message: "Please upload at least one agent photo, ID card, or passport copy.",
        },
        { status: 400 },
      );
    }
    try {
      const rec = item as Record<string, unknown>;
      const valid = await validateAgentDocumentInput({
        documentType: rec.documentType,
        documentSide: rec.documentSide,
        fileName: rec.originalFileName || rec.fileName,
        claimedMime: rec.mimeType || rec.claimedMime,
        dataUrl: rec.dataUrl,
      });
      validatedDocs.push(valid);
    } catch (err) {
      return NextResponse.json(
        {
          error: "invalid_document",
          message: err instanceof Error ? err.message : "Invalid identification document upload.",
        },
        { status: 400 },
      );
    }
  }

  const rawOpening = Number(body.openingBalance ?? 0);
  if (!Number.isFinite(rawOpening) || rawOpening < 0) {
    return NextResponse.json(
      { error: "invalid_opening_balance", message: "Opening balance must be a valid non-negative amount." },
      { status: 400 },
    );
  }
  const openingAmount = roundMoney(rawOpening);
  let openingBalanceType: "agent_owes" | "advance_held" | undefined;
  let openingBalanceDate: Date | undefined;
  let openingBalanceRef = "";
  let signedOpening = openingAmount;
  if (openingAmount > 0) {
    if (body.openingBalanceType !== "agent_owes" && body.openingBalanceType !== "advance_held") {
      return NextResponse.json(
        {
          error: "opening_balance_type_required",
          message: "Choose whether the opening balance is Agent Owes Us or Agent Advance Held.",
        },
        { status: 400 },
      );
    }
    openingBalanceType = body.openingBalanceType;
    if (!String(body.openingBalanceDate || "").trim()) {
      return NextResponse.json(
        { error: "opening_balance_date_required", message: "An effective date is required for a new opening balance." },
        { status: 400 },
      );
    }
    const opened = new Date(body.openingBalanceDate);
    if (Number.isNaN(opened.getTime())) {
      return NextResponse.json(
        { error: "invalid_opening_balance_date", message: "Enter a valid effective date for the opening balance." },
        { status: 400 },
      );
    }
    openingBalanceDate = opened;
    openingBalanceRef = String(body.openingBalanceRef || "").trim().slice(0, 120);
    if (!openingBalanceRef) {
      return NextResponse.json(
        { error: "opening_balance_reference_required", message: "A reference is required for a new opening balance." },
        { status: 400 },
      );
    }
    // Existing agent ledger math treats positive opening as owing and negative as an advance.
    signedOpening = openingBalanceType === "agent_owes" ? openingAmount : -openingAmount;
  }

  const agentType = body.agentType === "foreign" ? "foreign" : "local";
  const agentCode = await nextTravelCode("travel_agent_code", "AGT");

  const created = await TravelAgent.create({
    agentCode,
    name,
    agentType,
    country: String(body.country || (agentType === "local" ? "Bangladesh" : "")).trim(),
    address: String(body.address || "").trim(),
    phone,
    whatsapp: String(body.whatsapp || "").trim(),
    email: String(body.email || "").trim(),
    contactPerson: String(body.contactPerson || "").trim(),
    status: body.status === "inactive" ? "inactive" : "active",
    openingBalance: signedOpening,
    openingBalanceType: openingBalanceType || undefined,
    openingBalanceDate: openingBalanceDate || null,
    openingBalanceRef,
    notes: String(body.notes || "").trim(),
    createdBy: session.id,
    updatedBy: session.id,
  });

  try {
    await AgentDocument.insertMany(
      validatedDocs.map((doc) => ({
        agentId: created._id,
        documentType: doc.documentType,
        documentSide: doc.documentSide,
        originalFileName: doc.originalFileName,
        privateStorageKey: `agent-docs/${created._id}/${doc.documentType.toLowerCase()}-${doc.documentSide.toLowerCase()}`,
        dataUrl: doc.dataUrl,
        mimeType: doc.mimeType,
        fileSize: doc.fileSize,
        uploadedBy: session.id,
        uploadedByName: session.name,
      })),
    );
  } catch (err) {
    // Prevent orphan agents/documents if attachment persistence fails
    await Promise.allSettled([
      AgentDocument.deleteMany({ agentId: created._id }),
      TravelAgent.deleteOne({ _id: created._id }),
    ]);
    throw err;
  }

  if (openingAmount > 0 && openingBalanceType) {
    try {
      await postTravelJournal({
        postingKey: `agent-opening:${String(created._id)}:opening`,
        action: "opening_balance",
        sourceType: "TravelAgent",
        sourceId: String(created._id),
        sourceNo: openingBalanceRef,
        entryDate: openingBalanceDate || new Date(),
        memo: `Opening balance for ${created.agentCode} ${created.name} (${openingBalanceType})`,
        lines: openingBalanceType === "agent_owes"
          ? [
              { role: "receivable", debit: openingAmount, memo: `Opening receivable ${created.agentCode}` },
              { role: "openingEquity", credit: openingAmount, memo: `Opening equity ${created.agentCode}` },
            ]
          : [
              { role: "openingEquity", debit: openingAmount, memo: `Opening advance equity ${created.agentCode}` },
              { role: "advances", credit: openingAmount, memo: `Opening advance held ${created.agentCode}` },
            ],
        meta: { agentId: String(created._id), agentCode: created.agentCode, openingBalanceType, openingAmount, openingBalanceRef },
        actorId: session.id,
        actorName: session.name,
        optional: true,
      });
    } catch (err) {
      await Promise.allSettled([
        AgentDocument.deleteMany({ agentId: created._id }),
        TravelAgent.deleteOne({ _id: created._id }),
      ]);
      throw err;
    }
  }

  await recordTravelAudit({
    module: "agents",
    entityType: "TravelAgent",
    entityId: String(created._id),
    action: "create",
    summary: `Created ${agentType} agent ${name} (${agentCode}) with ${validatedDocs.length} identification document(s)`,
    meta: {
      agentCode,
      documentTypes: validatedDocs.map((d) => `${d.documentType}:${d.documentSide}`),
    },
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json(
    {
      data: {
        ...created.toObject(),
        documentSummary: {
          totalCount: validatedDocs.length,
          hasPhoto: validatedDocs.some((d) => d.documentType === "PHOTO"),
          hasIdCard: validatedDocs.some((d) => d.documentType === "ID_CARD"),
          hasPassport: validatedDocs.some((d) => d.documentType === "PASSPORT"),
        },
      },
    },
    { status: 201 },
  );
}
