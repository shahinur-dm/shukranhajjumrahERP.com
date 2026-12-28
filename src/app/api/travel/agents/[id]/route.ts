import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { computeAgentReceivablesMap } from "@/lib/travel/agent-balance";
import { roundMoney } from "@/lib/travel/money";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import { AirTicket } from "@/models/air-tickets";
import { AgentDocument, AgentLedgerEntry, Passenger, TravelAgent, TravelCommission, TravelCommissionPayout, TravelInvoice, TravelReceipt } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:agents.view");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  const sp = req.nextUrl.searchParams;
  const from = sp.get("from");
  const to = sp.get("to");

  const agent = await TravelAgent.findOne({ _id: id, isDeleted: false }).lean() as {
    _id: unknown;
    openingBalance?: number;
    openingBalanceType?: string;
  } | null;
  if (!agent) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const ledgerFilter: Record<string, unknown> = { agentId: id, isReversed: { $ne: true } };
  if (from || to) {
    const range: Record<string, Date> = {};
    if (from) range.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) range.$lte = new Date(`${to}T23:59:59.999Z`);
    ledgerFilter.entryDate = range;
  }

  const [passengers, invoices, ledgerEntries, documents, receipts, commissions, commissionPayouts, receivablesMap, airTickets] = await Promise.all([
    Passenger.find({ agentId: id, isDeleted: false })
      .select("-photoDataUrl -passportCopyDataUrl")
      .sort({ createdAt: -1 })
      .lean(),
    TravelInvoice.find({ agentId: id, isVoided: false })
      .populate("passengerId", "fullName passportNumber paxCode")
      .sort({ invoiceDate: -1 })
      .lean(),
    AgentLedgerEntry.find(ledgerFilter)
      .populate("passengerId", "fullName passportNumber paxCode")
      .populate("invoiceId", "invoiceNo purposeName")
      .sort({ entryDate: 1, createdAt: 1 })
      .lean(),
    AgentDocument.find({ agentId: id })
      .select("_id documentType documentSide originalFileName mimeType fileSize amount balanceDirection referenceNo documentDate notes uploadedByName createdAt updatedAt")
      .sort({ documentType: 1, createdAt: 1 })
      .lean(),
    TravelReceipt.find({ agentId: id })
      .populate("allocations.invoiceId", "invoiceNo purposeName passengerId totalAmount outstandingAmount paymentStatus clientType")
      .populate("allocations.passengerId", "fullName paxCode")
      .sort({ paymentDate: -1, createdAt: -1 })
      .lean(),
    TravelCommission.find({ agentId: id })
      .populate("invoiceId", "invoiceNo purposeName totalAmount paidAmount outstandingAmount purposeCode")
      .populate("passengerId", "fullName paxCode")
      .sort({ createdAt: -1 })
      .lean(),
    TravelCommissionPayout.find({ agentId: id }).sort({ paymentDate: -1 }).lean(),
    computeAgentReceivablesMap([id]),
    AirTicket.find({ agentId: id, isDeleted: false, status: { $nin: ["cancelled", "refunded"] } })
      .select("ticketCode passengerId passengerName passportNumber route airline flightNumber flightDate pnr gdsPnr airlinesPnr billingMode customerTotalAmount customerPaidAmount customerDueAmount customerPaymentStatus status")
      .sort({ flightDate: 1 })
      .lean(),
  ]);

  let running = roundMoney(agent.openingBalance || 0);
  const statement = ledgerEntries.map((row) => {
    running = roundMoney(running + roundMoney(row.debit) - roundMoney(row.credit));
    return { ...row, runningBalance: running };
  });

  const snap = receivablesMap.get(String(id));
  const totalBilling = snap?.totalBilling ?? roundMoney(roundMoney(agent.openingBalance || 0) + ledgerEntries.reduce((s, r) => s + roundMoney(r.debit), 0));
  const totalCollected = snap?.totalCollected ?? roundMoney(ledgerEntries.reduce((s, r) => s + roundMoney(r.credit), 0));
  const invoiceReceivable = snap?.invoiceReceivable ?? roundMoney(invoices.reduce((sum, inv) => sum + roundMoney((inv as { outstandingAmount?: number }).outstandingAmount || 0), 0));
  const opening = roundMoney(agent.openingBalance || 0);
  const unallocatedAdvance = roundMoney(
    receipts
      .filter((r) => r.status === "posted")
      .reduce((sum, r) => sum + roundMoney((r as { unallocatedAmount?: number }).unallocatedAmount || 0), 0),
  );
  const commissionPayable = roundMoney(
    commissions
      .filter((c) => c.approvalStatus === "approved" && ["payable", "partially_paid"].includes(String(c.status)))
      .reduce((sum, c) => sum + roundMoney((c as { outstandingAmount?: number }).outstandingAmount || 0), 0),
  );
  const commissionPaid = roundMoney(
    commissions
      .filter((c) => c.approvalStatus === "approved")
      .reduce((sum, c) => sum + roundMoney((c as { paidAmount?: number }).paidAmount || 0), 0),
  );

  return NextResponse.json({
    data: {
      agent,
      summary: {
        totalPassengers: passengers.length,
        totalBilling,
        totalCollected,
        invoiceReceivable,
        airTicketTotal: snap?.airTicketTotal || 0,
        airTicketPaid: snap?.airTicketPaid || 0,
        airTicketDue: snap?.airTicketDue || 0,
        previousDocsCount: documents.filter((d) => (d as { documentType?: string }).documentType === "PREVIOUS_LEDGER").length,
        outstandingBalance: snap?.outstandingBalance ?? 0,
        advanceBalance: snap?.advanceBalance ?? 0,
        unallocatedAdvance,
        commissionPayable,
        commissionPaid,
        commissionAccrued: roundMoney(
          commissions
            .filter((c) => c.approvalStatus === "approved" && c.status !== "reversed")
            .reduce((sum, c) => sum + roundMoney((c as { amount?: number }).amount || 0), 0),
        ),
        commissionEstimated: roundMoney(
          commissions
            .filter((c) => c.approvalStatus !== "rejected" && c.status !== "reversed")
            .reduce((sum, c) => sum + roundMoney((c as { amount?: number }).amount || 0), 0),
        ),
        totalBookings: invoices.length,
        openingBalanceClass: agent.openingBalanceType || (opening !== 0 ? (opening > 0 ? "legacy_agent_owes" : "legacy_advance_held") : "none"),
      },
      passengers,
      invoices,
      statement,
      documents,
      receipts,
      commissions,
      commissionPayouts,
      airTickets,
      canManageDocuments: hasTravelPermission(session.role, "travel:agents.manage"),
      canManageFinance: hasTravelPermission(session.role, "travel:finance.manage"),
    },
  });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:agents.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  const updated = await TravelAgent.findOneAndUpdate(
    { _id: id, isDeleted: false },
    {
      $set: {
        ...(body.name !== undefined ? { name: String(body.name).trim() } : {}),
        ...(body.agentType !== undefined ? { agentType: body.agentType === "foreign" ? "foreign" : "local" } : {}),
        ...(body.country !== undefined ? { country: String(body.country).trim() } : {}),
        ...(body.address !== undefined ? { address: String(body.address).trim() } : {}),
        ...(body.phone !== undefined ? { phone: String(body.phone).trim() } : {}),
        ...(body.whatsapp !== undefined ? { whatsapp: String(body.whatsapp).trim() } : {}),
        ...(body.email !== undefined ? { email: String(body.email).trim() } : {}),
        ...(body.contactPerson !== undefined ? { contactPerson: String(body.contactPerson).trim() } : {}),
        ...(body.status !== undefined ? { status: body.status === "inactive" ? "inactive" : "active" } : {}),
        ...(body.notes !== undefined ? { notes: String(body.notes).trim() } : {}),
        updatedBy: session.id,
      },
    },
    { new: true },
  );
  if (!updated) return NextResponse.json({ error: "not_found" }, { status: 404 });

  await recordTravelAudit({
    module: "agents",
    entityType: "TravelAgent",
    entityId: id,
    action: "update",
    summary: `Updated agent ${updated.name}`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: updated });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:agents.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  const hasEntries = await AgentLedgerEntry.countDocuments({ agentId: id });
  if (hasEntries > 0) {
    return NextResponse.json(
      { error: "in_use", message: "Cannot delete agent with financial ledger history." },
      { status: 409 },
    );
  }

  const deleted = await TravelAgent.findOneAndUpdate(
    { _id: id, isDeleted: false },
    { $set: { isDeleted: true, updatedBy: session.id } },
    { new: true },
  );
  if (!deleted) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
