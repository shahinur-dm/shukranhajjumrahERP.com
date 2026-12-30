import mongoose, { type ClientSession } from "mongoose";
import { nextUniqueTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { computeVendorBalances } from "@/lib/travel/vendor-opening-balance";
import { computeAgentReceivablesMap } from "@/lib/travel/agent-balance";
import {
  Passenger,
  TravelAgent,
  TravelCommission,
  TravelInvoice,
  TravelSettlementDocument,
  TravelVendor,
  VendorBill,
  VendorPayment,
} from "@/models/travel";

export type SettlementPeriodType = "invoice_auto" | "individual" | "weekly" | "monthly" | "custom";
export type SettlementApprovalStatus = "draft" | "pending_approval" | "approved" | "rejected";

function toIdList(values?: unknown[]): string[] {
  if (!Array.isArray(values)) return [];
  return Array.from(
    new Set(
      values
        .map((v) => String(v || "").trim())
        .filter((v) => mongoose.isValidObjectId(v)),
    ),
  );
}

export async function nextSettlementNo(type: "agent" | "vendor", session?: ClientSession): Promise<string> {
  if (type === "agent") {
    return nextUniqueTravelCode(
      TravelSettlementDocument,
      "settlementNo",
      "travel_agent_settlement_no",
      "SHU-AST",
      session,
    );
  }
  return nextUniqueTravelCode(
    TravelSettlementDocument,
    "settlementNo",
    "travel_vendor_settlement_no",
    "SHU-VST",
    session,
  );
}

/**
 * Automatically creates draft Agent & Vendor settlement documents when an approved
 * client Smart Invoice is posted. Idempotent per invoice + party.
 */
export async function autoGenerateSettlementsForApprovedInvoice(params: {
  invoiceId: string;
  actorId: string;
  actorName: string;
  session?: ClientSession;
}) {
  const { invoiceId, actorId, actorName, session } = params;
  const inv = (await TravelInvoice.findById(invoiceId)
    .session(session || null)
    .lean()) as {
    _id: unknown;
    invoiceNo: string;
    purposeCode: string;
    purposeName: string;
    passengerId: unknown;
    clientType: string;
    agentId?: unknown;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    invoiceDate: Date;
    approvalStatus?: string;
    serviceItems?: Array<{ serviceType?: string; description?: string; netAmount?: number }>;
  } | null;

  if (!inv || inv.approvalStatus === "draft" || inv.approvalStatus === "pending_approval") {
    return { agentSettlement: null, vendorSettlements: [] };
  }

  const pax = (await Passenger.findById(inv.passengerId)
    .select("fullName paxCode passportNumber")
    .session(session || null)
    .lean()) as { _id: unknown; fullName?: string; paxCode?: string; passportNumber?: string } | null;

  const bills = (await VendorBill.find({ invoiceId: inv._id, isVoided: false })
    .session(session || null)
    .lean()) as Array<{
    _id: unknown;
    billNo: string;
    vendorId: unknown;
    passengerId?: unknown;
    serviceType: string;
    description: string;
    totalCost: number;
    paidAmount: number;
    outstandingAmount: number;
    billDate: Date;
  }>;

  const comms = (await TravelCommission.find({
    invoiceId: inv._id,
    approvalStatus: { $ne: "rejected" },
    status: { $ne: "reversed" },
  })
    .session(session || null)
    .lean()) as Array<{
    _id: unknown;
    commissionNo: string;
    amount: number;
    paidAmount: number;
    outstandingAmount: number;
  }>;

  const createdVendorSettlements: Array<Record<string, unknown>> = [];
  let createdAgentSettlement: Record<string, unknown> | null = null;

  // 1. Vendor Settlement Documents (1 draft per vendor on this invoice)
  const billsByVendor = new Map<string, typeof bills>();
  for (const b of bills) {
    const vid = String(b.vendorId || "");
    if (!vid) continue;
    const arr = billsByVendor.get(vid) || [];
    arr.push(b);
    billsByVendor.set(vid, arr);
  }

  for (const [vendorId, vBills] of billsByVendor.entries()) {
    const existing = await TravelSettlementDocument.findOne({
      settlementType: "vendor",
      vendorId,
      periodType: "invoice_auto",
      sourceInvoiceIds: inv._id,
    })
      .session(session || null)
      .lean();
    if (existing) {
      createdVendorSettlements.push(existing as Record<string, unknown>);
      continue;
    }

    const vendor = (await TravelVendor.findById(vendorId)
      .select("name vendorCode advanceBalance")
      .session(session || null)
      .lean()) as { _id: unknown; name?: string; vendorCode?: string; advanceBalance?: number } | null;
    if (!vendor) continue;

    const totalBilled = roundMoney(vBills.reduce((s, b) => s + Number(b.totalCost || 0), 0));
    const totalPaid = roundMoney(vBills.reduce((s, b) => s + Number(b.paidAmount || 0), 0));
    const outstandingBalance = roundMoney(vBills.reduce((s, b) => s + Number(b.outstandingAmount || 0), 0));
    const settlementNo = await nextSettlementNo("vendor", session);

    const [doc] = await TravelSettlementDocument.create(
      [
        {
          settlementNo,
          settlementType: "vendor",
          periodType: "invoice_auto",
          approvalStatus: "draft",
          vendorId: vendor._id,
          partyName: String(vendor.name || ""),
          partyCode: String(vendor.vendorCode || ""),
          startDate: inv.invoiceDate,
          endDate: inv.invoiceDate,
          sourceInvoiceIds: [inv._id],
          vendorBillIds: vBills.map((b) => b._id),
          passengerIds: inv.passengerId ? [inv.passengerId] : [],
          openingBalance: 0,
          totalBilled,
          totalPaid,
          adjustments: 0,
          commissionTotal: 0,
          outstandingBalance,
          closingBalance: outstandingBalance,
          lineItems: vBills.map((b) => ({
            refNo: b.billNo,
            date: b.billDate,
            passengerId: inv.passengerId,
            passengerName: pax?.fullName || "",
            paxCode: pax?.paxCode || "",
            passportNumber: pax?.passportNumber || "",
            serviceType: b.serviceType,
            description: b.description || `${b.serviceType} (${inv.invoiceNo})`,
            invoiceId: inv._id,
            invoiceNo: inv.invoiceNo,
            billId: b._id,
            billNo: b.billNo,
            totalAmount: roundMoney(b.totalCost),
            paidAmount: roundMoney(b.paidAmount),
            outstandingAmount: roundMoney(b.outstandingAmount),
          })),
          notes: `Auto-prepared settlement draft for ${inv.invoiceNo}`,
          history: [
            {
              action: "auto_draft",
              toStatus: "draft",
              by: actorId,
              byName: actorName,
              at: new Date(),
              note: `Generated from approved invoice ${inv.invoiceNo}`,
            },
          ],
          createdBy: actorId,
          createdByName: actorName,
        },
      ],
      session ? { session } : undefined,
    );

    createdVendorSettlements.push(doc.toObject());
  }

  // 2. Agent Settlement Document (if clientType === "agent")
  if (inv.clientType === "agent" && inv.agentId) {
    const agentId = String(inv.agentId);
    const existingAgentDoc = await TravelSettlementDocument.findOne({
      settlementType: "agent",
      agentId,
      periodType: "invoice_auto",
      sourceInvoiceIds: inv._id,
    })
      .session(session || null)
      .lean();
    if (existingAgentDoc) {
      createdAgentSettlement = existingAgentDoc as Record<string, unknown>;
    } else {
      const agent = (await TravelAgent.findById(agentId)
        .select("name agentCode")
        .session(session || null)
        .lean()) as { _id: unknown; name?: string; agentCode?: string } | null;
      if (agent) {
        const commissionTotal = roundMoney(comms.reduce((s, c) => s + Number(c.amount || 0), 0));
        const totalBilled = roundMoney(inv.totalAmount);
        const totalPaid = roundMoney(inv.paidAmount);
        const outstandingBalance = roundMoney(inv.outstandingAmount);
        const closingBalance = roundMoney(outstandingBalance - commissionTotal);
        const settlementNo = await nextSettlementNo("agent", session);

        const [doc] = await TravelSettlementDocument.create(
          [
            {
              settlementNo,
              settlementType: "agent",
              periodType: "invoice_auto",
              approvalStatus: "draft",
              agentId: agent._id,
              partyName: String(agent.name || ""),
              partyCode: String(agent.agentCode || ""),
              startDate: inv.invoiceDate,
              endDate: inv.invoiceDate,
              sourceInvoiceIds: [inv._id],
              commissionIds: comms.map((c) => c._id),
              passengerIds: inv.passengerId ? [inv.passengerId] : [],
              openingBalance: 0,
              totalBilled,
              totalPaid,
              adjustments: 0,
              commissionTotal,
              outstandingBalance,
              closingBalance,
              lineItems: [
                {
                  refNo: inv.invoiceNo,
                  date: inv.invoiceDate,
                  passengerId: inv.passengerId,
                  passengerName: pax?.fullName || "",
                  paxCode: pax?.paxCode || "",
                  passportNumber: pax?.passportNumber || "",
                  serviceType: inv.purposeCode,
                  description: `${inv.purposeName} (${inv.invoiceNo})`,
                  invoiceId: inv._id,
                  invoiceNo: inv.invoiceNo,
                  totalAmount: totalBilled,
                  paidAmount: totalPaid,
                  outstandingAmount: outstandingBalance,
                  commissionAmount: commissionTotal,
                },
              ],
              notes: `Auto-prepared agent settlement draft for ${inv.invoiceNo}`,
              history: [
                {
                  action: "auto_draft",
                  toStatus: "draft",
                  by: actorId,
                  byName: actorName,
                  at: new Date(),
                  note: `Generated from approved invoice ${inv.invoiceNo}`,
                },
              ],
              createdBy: actorId,
              createdByName: actorName,
            },
          ],
          session ? { session } : undefined,
        );
        createdAgentSettlement = doc.toObject();
      }
    }
  }

  return { agentSettlement: createdAgentSettlement, vendorSettlements: createdVendorSettlements };
}

export async function generateConsolidatedSettlement(input: {
  settlementType: "agent" | "vendor";
  partyId: string;
  periodType: SettlementPeriodType;
  startDate?: string;
  endDate?: string;
  invoiceIds?: string[];
  vendorBillIds?: string[];
  passengerId?: string;
  serviceType?: string;
  onlyOutstanding?: boolean;
  approvalStatus?: "draft" | "pending_approval";
  adjustments?: number;
  notes?: string;
  actorId: string;
  actorName: string;
}) {
  if (!mongoose.isValidObjectId(input.partyId)) throw new Error("invalid_party_id");
  const start = input.startDate ? new Date(`${input.startDate.slice(0, 10)}T00:00:00.000Z`) : null;
  const end = input.endDate ? new Date(`${input.endDate.slice(0, 10)}T23:59:59.999Z`) : null;
  const adjustments = roundMoney(input.adjustments || 0);
  const initialApproval = input.approvalStatus === "pending_approval" ? "pending_approval" : "draft";

  if (input.settlementType === "vendor") {
    const vendor = (await TravelVendor.findOne({ _id: input.partyId, isDeleted: false }).lean()) as {
      _id: unknown;
      name?: string;
      vendorCode?: string;
      openingBalance?: number;
      advanceBalance?: number;
    } | null;
    if (!vendor) throw new Error("vendor_not_found");

    const selectedBillIds = toIdList(input.vendorBillIds);
    const filter: Record<string, unknown> = { vendorId: vendor._id, isVoided: false };
    if (selectedBillIds.length) {
      filter._id = { $in: selectedBillIds };
    } else {
      if (start || end) {
        filter.billDate = {
          ...(start ? { $gte: start } : {}),
          ...(end ? { $lte: end } : {}),
        };
      }
      if (input.passengerId && mongoose.isValidObjectId(input.passengerId)) {
        filter.passengerId = input.passengerId;
      }
      if (input.serviceType) filter.serviceType = input.serviceType;
      if (input.onlyOutstanding) filter.outstandingAmount = { $gt: 0 };
    }

    const bills = (await VendorBill.find(filter)
      .populate("passengerId", "fullName paxCode passportNumber")
      .populate("invoiceId", "invoiceNo purposeName")
      .sort({ billDate: 1 })
      .lean()) as Array<{
      _id: unknown;
      billNo: string;
      serviceType: string;
      description: string;
      totalCost: number;
      paidAmount: number;
      outstandingAmount: number;
      billDate: Date;
      passengerId?: { _id?: unknown; fullName?: string; paxCode?: string; passportNumber?: string } | null;
      invoiceId?: { _id?: unknown; invoiceNo?: string } | null;
    }>;

    if (!bills.length) throw new Error("no_matching_vendor_bills");

    // Check historical payment totals
    const payAgg = await VendorPayment.aggregate([
      { $match: { vendorId: vendor._id, isReversed: false, paymentType: { $ne: "advance_apply" } } },
      { $group: { _id: null, cashPaid: { $sum: "$amount" } } },
    ]);
    const vBal = computeVendorBalances({
      openingBalance: Number(vendor.openingBalance || 0),
      advanceBalance: Number(vendor.advanceBalance || 0),
      billBilled: bills.reduce((s, b) => s + Number(b.totalCost || 0), 0),
      billPaid: bills.reduce((s, b) => s + Number(b.paidAmount || 0), 0),
      billOutstanding: bills.reduce((s, b) => s + Number(b.outstandingAmount || 0), 0),
      totalCashPaid: payAgg[0] ? Number(payAgg[0].cashPaid || 0) : undefined,
    });

    const totalBilled = roundMoney(bills.reduce((s, b) => s + Number(b.totalCost || 0), 0));
    const totalPaid = roundMoney(bills.reduce((s, b) => s + Number(b.paidAmount || 0), 0));
    const outstandingBalance = roundMoney(bills.reduce((s, b) => s + Number(b.outstandingAmount || 0), 0));
    const openingBalance = roundMoney(Number(vendor.openingBalance || 0) - Number(vendor.advanceBalance || 0));
    const closingBalance = roundMoney(openingBalance + outstandingBalance + adjustments);
    const settlementNo = await nextSettlementNo("vendor");

    const invoiceIds = Array.from(new Set(bills.map((b) => String(b.invoiceId?._id || "")).filter(Boolean)));
    const passengerIds = Array.from(new Set(bills.map((b) => String(b.passengerId?._id || "")).filter(Boolean)));

    const doc = await TravelSettlementDocument.create({
      settlementNo,
      settlementType: "vendor",
      periodType: input.periodType || "custom",
      approvalStatus: initialApproval,
      vendorId: vendor._id,
      partyName: String(vendor.name || ""),
      partyCode: String(vendor.vendorCode || ""),
      startDate: start,
      endDate: end,
      sourceInvoiceIds: invoiceIds,
      vendorBillIds: bills.map((b) => b._id),
      passengerIds,
      openingBalance,
      totalBilled,
      totalPaid,
      adjustments,
      commissionTotal: 0,
      outstandingBalance,
      closingBalance,
      lineItems: bills.map((b) => ({
        refNo: b.billNo,
        date: b.billDate,
        passengerId: b.passengerId?._id || null,
        passengerName: b.passengerId?.fullName || "General",
        paxCode: b.passengerId?.paxCode || "",
        passportNumber: b.passengerId?.passportNumber || "",
        serviceType: b.serviceType,
        description: b.description || `${b.serviceType} (${b.billNo})`,
        invoiceId: b.invoiceId?._id || null,
        invoiceNo: b.invoiceId?.invoiceNo || "",
        billId: b._id,
        billNo: b.billNo,
        totalAmount: roundMoney(b.totalCost),
        paidAmount: roundMoney(b.paidAmount),
        outstandingAmount: roundMoney(b.outstandingAmount),
      })),
      notes: String(input.notes || "").trim() || `Vendor statement (${vBal.advanceBalance > 0 ? `Advance held ${vBal.advanceBalance} BDT` : "Payable summary"})`,
      submittedAt: initialApproval === "pending_approval" ? new Date() : null,
      history: [
        {
          action: "create_statement",
          toStatus: initialApproval,
          by: input.actorId,
          byName: input.actorName,
          at: new Date(),
          note: `Consolidated ${bills.length} vendor bills`,
        },
      ],
      createdBy: input.actorId,
      createdByName: input.actorName,
    });

    await recordTravelAudit({
      module: "settlements",
      entityType: "TravelSettlementDocument",
      entityId: String(doc._id),
      action: "create",
      summary: `Generated vendor settlement ${settlementNo} (${bills.length} bills, net closing ${closingBalance} BDT)`,
      actorId: input.actorId,
      actorName: input.actorName,
    });

    return doc.toObject();
  }

  // Agent Consolidated Settlement Statement
  const agent = (await TravelAgent.findOne({ _id: input.partyId, isDeleted: false }).lean()) as {
    _id: unknown;
    name?: string;
    agentCode?: string;
    openingBalance?: number;
  } | null;
  if (!agent) throw new Error("agent_not_found");

  const selectedInvIds = toIdList(input.invoiceIds);
  const filter: Record<string, unknown> = {
    clientType: "agent",
    agentId: agent._id,
    isVoided: false,
    $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }],
  };
  if (selectedInvIds.length) {
    filter._id = { $in: selectedInvIds };
  } else {
    if (start || end) {
      filter.invoiceDate = {
        ...(start ? { $gte: start } : {}),
        ...(end ? { $lte: end } : {}),
      };
    }
    if (input.passengerId && mongoose.isValidObjectId(input.passengerId)) {
      filter.passengerId = input.passengerId;
    }
    if (input.serviceType) filter.purposeCode = input.serviceType;
    if (input.onlyOutstanding) filter.outstandingAmount = { $gt: 0 };
  }

  const invoices = (await TravelInvoice.find(filter)
    .populate("passengerId", "fullName paxCode passportNumber")
    .sort({ invoiceDate: 1 })
    .lean()) as Array<{
    _id: unknown;
    invoiceNo: string;
    purposeCode: string;
    purposeName: string;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    invoiceDate: Date;
    passengerId?: { _id?: unknown; fullName?: string; paxCode?: string; passportNumber?: string } | null;
  }>;

  if (!invoices.length) throw new Error("no_matching_agent_invoices");

  const comms = (await TravelCommission.find({
    agentId: agent._id,
    invoiceId: { $in: invoices.map((i) => i._id) },
    approvalStatus: { $ne: "rejected" },
    status: { $ne: "reversed" },
  }).lean()) as Array<{ _id: unknown; invoiceId: unknown; amount: number; paidAmount: number; outstandingAmount: number }>;

  const commByInv = new Map<string, number>();
  for (const c of comms) {
    const key = String(c.invoiceId);
    commByInv.set(key, roundMoney((commByInv.get(key) || 0) + Number(c.amount || 0)));
  }

  const receivablesMap = await computeAgentReceivablesMap([String(agent._id)]);
  const agRec = receivablesMap.get(String(agent._id));
  const openingBalance = roundMoney(agRec?.openingBalance ?? agent.openingBalance ?? 0);
  const totalBilled = roundMoney(invoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0));
  const totalPaid = roundMoney(invoices.reduce((s, i) => s + Number(i.paidAmount || 0), 0));
  const outstandingBalance = roundMoney(invoices.reduce((s, i) => s + Number(i.outstandingAmount || 0), 0));
  const commissionTotal = roundMoney(comms.reduce((s, c) => s + Number(c.amount || 0), 0));
  const commissionOutstanding = roundMoney(comms.reduce((s, c) => s + Number(c.outstandingAmount || 0), 0));
  const closingBalance = roundMoney(openingBalance + outstandingBalance - commissionOutstanding + adjustments);
  const settlementNo = await nextSettlementNo("agent");

  const doc = await TravelSettlementDocument.create({
    settlementNo,
    settlementType: "agent",
    periodType: input.periodType || "custom",
    approvalStatus: initialApproval,
    agentId: agent._id,
    partyName: String(agent.name || ""),
    partyCode: String(agent.agentCode || ""),
    startDate: start,
    endDate: end,
    sourceInvoiceIds: invoices.map((i) => i._id),
    commissionIds: comms.map((c) => c._id),
    passengerIds: Array.from(new Set(invoices.map((i) => String(i.passengerId?._id || "")).filter(Boolean))),
    openingBalance,
    totalBilled,
    totalPaid,
    adjustments,
    commissionTotal,
    outstandingBalance,
    closingBalance,
    lineItems: invoices.map((i) => ({
      refNo: i.invoiceNo,
      date: i.invoiceDate,
      passengerId: i.passengerId?._id || null,
      passengerName: i.passengerId?.fullName || "",
      paxCode: i.passengerId?.paxCode || "",
      passportNumber: i.passengerId?.passportNumber || "",
      serviceType: i.purposeCode,
      description: `${i.purposeName} (${i.invoiceNo})`,
      invoiceId: i._id,
      invoiceNo: i.invoiceNo,
      totalAmount: roundMoney(i.totalAmount),
      paidAmount: roundMoney(i.paidAmount),
      outstandingAmount: roundMoney(i.outstandingAmount),
      commissionAmount: commByInv.get(String(i._id)) || 0,
    })),
    notes: String(input.notes || "").trim(),
    submittedAt: initialApproval === "pending_approval" ? new Date() : null,
    history: [
      {
        action: "create_statement",
        toStatus: initialApproval,
        by: input.actorId,
        byName: input.actorName,
        at: new Date(),
        note: `Consolidated ${invoices.length} client invoices`,
      },
    ],
    createdBy: input.actorId,
    createdByName: input.actorName,
  });

  await recordTravelAudit({
    module: "settlements",
    entityType: "TravelSettlementDocument",
    entityId: String(doc._id),
    action: "create",
    summary: `Generated agent settlement ${settlementNo} (${invoices.length} invoices, closing ${closingBalance} BDT)`,
    actorId: input.actorId,
    actorName: input.actorName,
  });

  return doc.toObject();
}

export async function transitionSettlementApproval(input: {
  settlementId: string;
  action: "submit" | "approve" | "reject";
  reason?: string;
  actorId: string;
  actorName: string;
}) {
  if (!mongoose.isValidObjectId(input.settlementId)) throw new Error("settlement_not_found");
  const doc = await TravelSettlementDocument.findById(input.settlementId);
  if (!doc) throw new Error("settlement_not_found");

  const prevStatus = String(doc.approvalStatus || "draft");
  if (input.action === "submit") {
    if (prevStatus === "approved") throw new Error("settlement_already_approved");
    doc.approvalStatus = "pending_approval";
    doc.submittedAt = new Date();
  } else if (input.action === "approve") {
    if (prevStatus === "approved") {
      return { settlement: doc.toObject(), deduplicated: true };
    }
    doc.approvalStatus = "approved";
    doc.approvedBy = input.actorId as never;
    doc.approvedByName = input.actorName;
    doc.approvedAt = new Date();
  } else if (input.action === "reject") {
    if (prevStatus === "approved") throw new Error("settlement_already_approved");
    doc.approvalStatus = "rejected";
    doc.rejectedBy = input.actorId as never;
    doc.rejectionReason = String(input.reason || "").trim();
  }

  doc.history = [
    ...(Array.isArray(doc.history) ? doc.history : []),
    {
      action: input.action,
      fromStatus: prevStatus,
      toStatus: doc.approvalStatus,
      by: input.actorId,
      byName: input.actorName,
      at: new Date(),
      note: String(input.reason || "").trim(),
    },
  ];
  await doc.save();

  await recordTravelAudit({
    module: "settlements",
    entityType: "TravelSettlementDocument",
    entityId: String(doc._id),
    action: input.action,
    summary: `Settlement ${doc.settlementNo} ${prevStatus} → ${doc.approvalStatus}`,
    actorId: input.actorId,
    actorName: input.actorName,
  });

  return { settlement: doc.toObject(), deduplicated: false };
}
