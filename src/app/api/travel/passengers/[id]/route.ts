import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, recordTravelAudit } from "@/lib/travel/defaults";
import { canonicalDestination } from "@/lib/travel/country-utils";
import { passportExpiryStatus, resolveAgeCategory, roundMoney } from "@/lib/travel/money";
import { extractOptionalPassportPayload } from "@/lib/travel/passport-ocr/payload";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  HajjRegistration,
  Passenger,
  PassengerTask,
  TravelAuditLog,
  TravelInvoice,
  TravelPayment,
  TravelReceipt,
  TravelSettings,
  VendorBill,
} from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

function agentLabel(agent: unknown): string {
  if (agent && typeof agent === "object") {
    const a = agent as { name?: string; agentCode?: string };
    if (a.name) return a.agentCode ? `${a.name} (${a.agentCode})` : a.name;
  }
  return "";
}

function billedToLabel(invoice: { clientType?: string; agentId?: unknown }): string {
  if (invoice.clientType === "agent") return agentLabel(invoice.agentId) || "Agent";
  if (invoice.clientType === "walk_in") return "Walk-in client";
  return "Direct client";
}

function referralLabel(pax: { clientType?: string; agentId?: unknown }): string {
  if (pax.clientType === "agent") return agentLabel(pax.agentId) || "Agent";
  if (pax.clientType === "walk_in") return "Walk-in passenger";
  return "Direct passenger";
}

const SERVICE_LABELS: Record<string, string> = {
  ticket: "Air Ticket",
  umrah: "Umrah Package",
  hajj: "Hajj Package",
  medical: "Medical",
  visa: "Visa",
  stamping: "Stamping",
  manpower: "Manpower / BMET",
  ttc: "TTC",
  finger: "Fingerprint",
  clearance: "Clearance",
  hotel: "Hotel",
  transport: "Transportation",
  other: "Other",
};

function normalizeServiceKey(value: unknown): string {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "other";
  if (raw === "air_ticket" || raw === "airline" || raw === "ticket") return "ticket";
  if (raw === "bmet" || raw === "manpower") return "manpower";
  if (raw === "umrah" || raw.includes("umrah")) return "umrah";
  if (raw === "hajj" || raw.includes("hajj")) return "hajj";
  if (["medical", "visa", "stamping", "ttc", "finger", "clearance", "hotel", "transport"].includes(raw)) return raw;
  return "other";
}

function serviceLabel(key: string) {
  return SERVICE_LABELS[key] || key;
}

type ServiceSummaryRow = {
  key: string;
  label: string;
  invoiceCount: number;
  invoiceIds: string[];
  invoiceNos: string[];
  invoiced: number;
  discount: number;
  received: number;
  due: number;
  vendorBillCount: number;
  vendorBillIds: string[];
  vendorBillNos: string[];
  vendorCost: number;
  vendorPaid: number;
  vendorDue: number;
  receiptNos: string[];
  tasks: Array<{ taskType: string; status: string; includedInPackage: boolean }>;
};

function paidByLabel(payment: {
  payerAgentId?: unknown;
  clientType?: string;
  agentId?: unknown;
  invoiceId?: unknown;
}): string {
  const independentPayer = agentLabel(payment.payerAgentId);
  if (independentPayer) return `Agent: ${independentPayer}`;
  const invoice =
    payment.invoiceId && typeof payment.invoiceId === "object"
      ? (payment.invoiceId as { clientType?: string; agentId?: unknown })
      : null;
  if (invoice?.clientType === "agent") {
    const billed = agentLabel(invoice.agentId) || agentLabel(payment.agentId);
    if (billed) return `Billed client: ${billed}`;
  }
  if ((invoice?.clientType || payment.clientType) === "walk_in") return "Walk-in client";
  return "Direct client / passenger";
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:passengers.view");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();
  const { id } = await ctx.params;

  const pax = await Passenger.findOne({ _id: id, isDeleted: false })
    .select("-photoDataUrl -passportCopyDataUrl")
    .populate("agentId", "name agentCode agentType")
    .lean();
  if (!pax) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const [docMeta, tasks, invoices, vendorBills, payments, agentReceipts, hajjRegistrations, audits] = await Promise.all([
    Passenger.findById(id)
      .select("photoName photoMime passportCopyName passportCopyMime")
      .lean() as Promise<{
      photoName?: string;
      photoMime?: string;
      passportCopyName?: string;
      passportCopyMime?: string;
    } | null>,
    PassengerTask.find({ passengerId: id }).sort({ taskType: 1 }).lean(),
    TravelInvoice.find({ passengerId: id, isVoided: false })
      .populate("agentId", "name agentCode")
      .sort({ invoiceDate: -1 })
      .lean(),
    VendorBill.find({ passengerId: id, isVoided: false })
      .populate("vendorId", "name category")
      .populate("invoiceId", "invoiceNo")
      .sort({ billDate: -1 })
      .lean(),
    TravelPayment.find({ passengerId: id, isReversed: false })
      .populate({
        path: "invoiceId",
        select: "invoiceNo purposeName purposeCode clientType agentId",
        populate: { path: "agentId", select: "name agentCode" },
      })
      .populate("payerAgentId", "name agentCode")
      .sort({ paymentDate: -1, createdAt: -1 })
      .lean(),
    TravelReceipt.find({ status: "posted", "allocations.passengerId": id })
      .populate("agentId", "name agentCode")
      .sort({ paymentDate: -1, createdAt: -1 })
      .lean(),
    HajjRegistration.find({ passengerId: id })
      .select("seasonId groupName packageName totalPackagePrice paidAmount remainingAmount status invoiceId installments")
      .populate("invoiceId", "invoiceNo")
      .sort({ createdAt: -1 })
      .lean(),
    TravelAuditLog.find({ entityId: id }).sort({ createdAt: -1 }).limit(30).lean(),
  ]);

  const exp = passportExpiryStatus(new Date(pax.passportExpiryDate as string | Date));
  const invoiceRows = invoices.map((inv) => {
    const serviceKey = normalizeServiceKey((inv as { purposeCode?: unknown }).purposeCode || inv.purposeName);
    return {
      ...inv,
      billedTo: billedToLabel(inv as { clientType?: string; agentId?: unknown }),
      serviceKey,
      serviceLabel: serviceLabel(serviceKey),
    };
  });
  const paymentRows = payments.map((pay) => ({
    ...pay,
    paidBy: paidByLabel(pay as { payerAgentId?: unknown; clientType?: string; agentId?: unknown; invoiceId?: unknown }),
  }));
  const invoiceMap = new Map(invoiceRows.map((inv) => [String(inv._id), inv]));
  const receiptRows = agentReceipts.flatMap((receipt) =>
    ((receipt.allocations as Array<{
      invoiceId?: unknown;
      passengerId?: unknown;
      amount?: number;
      source?: string;
      appliedAt?: Date | string;
    }>) || [])
      .filter((alloc) => String(alloc.passengerId) === id)
      .map((alloc) => {
        const inv = invoiceMap.get(String(alloc.invoiceId));
        return {
          _id: `${String(receipt._id)}-${String(alloc.invoiceId)}-${alloc.source || "receipt"}`,
          receiptNo: receipt.receiptNo,
          receiptId: receipt._id,
          invoiceId: inv || alloc.invoiceId,
          passengerId: alloc.passengerId,
          clientType: inv?.clientType || receipt.payerType,
          agentId: inv?.agentId,
          payerAgentId: receipt.agentId,
          amount: alloc.amount,
          method: receipt.method,
          bankName: receipt.bankName,
          bankAccount: receipt.bankAccount,
          transactionRef: receipt.transactionRef,
          paymentDate: alloc.source === "advance" && alloc.appliedAt ? alloc.appliedAt : receipt.paymentDate,
          note: alloc.source === "advance"
            ? `Advance applied from ${receipt.receiptNo}`
            : receipt.note,
          paidBy: paidByLabel({
            payerAgentId: receipt.agentId,
            invoiceId: inv,
            clientType: receipt.payerType,
          }),
          source: alloc.source === "advance" ? "agent_advance_application" : "agent_receipt",
        };
      }),
  );
  const allPaymentRows = [...paymentRows, ...receiptRows].sort(
    (a, b) => new Date((b as { paymentDate?: Date | string }).paymentDate || 0).getTime() - new Date((a as { paymentDate?: Date | string }).paymentDate || 0).getTime(),
  );
  const receiptNos = new Set(
    [...paymentRows.map((p) => String((p as { receiptNo?: string }).receiptNo || "")), ...receiptRows.map((r) => String(r.receiptNo || ""))].filter(Boolean),
  );
  const billing = {
    referralAgent: referralLabel(pax as { clientType?: string; agentId?: unknown }),
    invoiceCount: invoiceRows.length,
    receiptCount: receiptNos.size,
    invoiced: roundMoney(invoiceRows.reduce((sum, inv) => sum + Number(inv.totalAmount || 0), 0)),
    discount: roundMoney(invoiceRows.reduce((sum, inv) => sum + Number(inv.discount || 0), 0)),
    received: roundMoney(allPaymentRows.reduce((sum, pay) => sum + Number((pay as { amount?: number }).amount || 0), 0)),
    due: roundMoney(invoiceRows.reduce((sum, inv) => sum + Number(inv.outstandingAmount || 0), 0)),
    advanceApplied: roundMoney(receiptRows.filter((r) => r.source === "agent_advance_application").reduce((sum, r) => sum + Number(r.amount || 0), 0)),
    agentReceiptPaid: roundMoney(receiptRows.filter((r) => r.source === "agent_receipt").reduce((sum, r) => sum + Number(r.amount || 0), 0)),
    vendorCost: roundMoney(vendorBills.reduce((sum, bill) => sum + Number(bill.totalCost || 0), 0)),
    vendorPaid: roundMoney(vendorBills.reduce((sum, bill) => sum + Number(bill.paidAmount || 0), 0)),
    vendorDue: roundMoney(vendorBills.reduce((sum, bill) => sum + Number(bill.outstandingAmount || 0), 0)),
  };

  const serviceMap = new Map<string, ServiceSummaryRow>();
  const ensureService = (key: string) => {
    let row = serviceMap.get(key);
    if (!row) {
      row = {
        key,
        label: serviceLabel(key),
        invoiceCount: 0,
        invoiceIds: [],
        invoiceNos: [],
        invoiced: 0,
        discount: 0,
        received: 0,
        due: 0,
        vendorBillCount: 0,
        vendorBillIds: [],
        vendorBillNos: [],
        vendorCost: 0,
        vendorPaid: 0,
        vendorDue: 0,
        receiptNos: [],
        tasks: [],
      };
      serviceMap.set(key, row);
    }
    return row;
  };
  for (const inv of invoiceRows) {
    const row = ensureService(String((inv as { serviceKey?: string }).serviceKey || normalizeServiceKey(inv.purposeName)));
    row.invoiceCount += 1;
    row.invoiceIds.push(String(inv._id));
    row.invoiceNos.push(String(inv.invoiceNo || ""));
    row.invoiced = roundMoney(row.invoiced + Number(inv.totalAmount || 0));
    row.discount = roundMoney(row.discount + Number(inv.discount || 0));
    row.received = roundMoney(row.received + Number(inv.paidAmount || 0));
    row.due = roundMoney(row.due + Number(inv.outstandingAmount || 0));
  }
  const invoiceServiceKeyById = new Map(
    invoiceRows.map((inv) => [String(inv._id), String((inv as { serviceKey?: string }).serviceKey || "other")]),
  );
  for (const bill of vendorBills) {
    const populatedInvoice = (bill as { invoiceId?: unknown }).invoiceId;
    const linkedId = populatedInvoice && typeof populatedInvoice === "object"
      ? String((populatedInvoice as { _id?: unknown })._id || "")
      : String(populatedInvoice || "");
    const key = invoiceServiceKeyById.get(linkedId) || normalizeServiceKey((bill as { serviceType?: unknown }).serviceType);
    const row = ensureService(key);
    row.vendorBillCount += 1;
    row.vendorBillIds.push(String((bill as { _id?: unknown })._id || ""));
    row.vendorBillNos.push(String((bill as { billNo?: string }).billNo || ""));
    row.vendorCost = roundMoney(row.vendorCost + Number((bill as { totalCost?: number }).totalCost || 0));
    row.vendorPaid = roundMoney(row.vendorPaid + Number((bill as { paidAmount?: number }).paidAmount || 0));
    row.vendorDue = roundMoney(row.vendorDue + Number((bill as { outstandingAmount?: number }).outstandingAmount || 0));
  }
  let legacyMedicalFeeTotal = 0;
  let legacyMedicalTaskCount = 0;
  let legacyTaskCountWithoutFee = 0;
  for (const task of tasks) {
    const typed = task as {
      taskType: string;
      status?: string;
      ticketMode?: string | null;
      ticketInvoiceId?: unknown;
      medicalFee?: number;
      medicalVendorName?: string;
    };
    let key = normalizeServiceKey(typed.taskType);
    let includedInPackage = false;
    if (typed.taskType === "ticket" && typed.ticketMode === "package_included") {
      includedInPackage = true;
      const linkedKey = typed.ticketInvoiceId ? invoiceServiceKeyById.get(String(typed.ticketInvoiceId)) : "";
      if (linkedKey) key = linkedKey;
    }
    const row = ensureService(key);
    row.tasks.push({ taskType: typed.taskType, status: String(typed.status || "pending"), includedInPackage });
    if (typed.taskType === "medical") {
      legacyTaskCountWithoutFee += 1;
      if (Number(typed.medicalFee || 0) > 0) {
        legacyMedicalTaskCount += 1;
        legacyMedicalFeeTotal = roundMoney(legacyMedicalFeeTotal + Number(typed.medicalFee || 0));
      }
    }
  }
  for (const pay of allPaymentRows) {
    const invoice = (pay as { invoiceId?: unknown }).invoiceId;
    const linkedId = invoice && typeof invoice === "object"
      ? String((invoice as { _id?: unknown })._id || "")
      : String(invoice || "");
    const key = invoiceServiceKeyById.get(linkedId);
    if (!key) continue;
    const row = serviceMap.get(key);
    const receiptNo = String((pay as { receiptNo?: string }).receiptNo || "");
    if (row && receiptNo && !row.receiptNos.includes(receiptNo)) row.receiptNos.push(receiptNo);
  }
  const serviceSummary = [...serviceMap.values()].sort((a, b) => a.label.localeCompare(b.label));

  return NextResponse.json({
    data: {
      ...pax,
      expiryStatus: exp.status,
      daysRemaining: exp.daysRemaining,
      hasPhoto: Boolean(docMeta?.photoMime),
      hasPassportCopy: Boolean(docMeta?.passportCopyMime),
      photoName: docMeta?.photoName || "",
      passportCopyName: docMeta?.passportCopyName || "",
      tasks,
      invoices: invoiceRows,
      vendorBills,
      payments: allPaymentRows,
      agentReceipts,
      serviceSummary,
      hajjRegistrations,
      legacyMedical: {
        preserved: true,
        taskCount: legacyTaskCountWithoutFee,
        feeTaskCount: legacyMedicalTaskCount,
        totalFee: legacyMedicalFeeTotal,
        note: "Legacy medicalFee is preserved as-is. Its classification as customer charge or vendor cost is pending confirmation; it is not included in serviceSummary customer charges or vendor costs.",
      },
      billing,
      audits,
    },
  });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const { id } = await ctx.params;
  const body = await req.json();

  const existing = await Passenger.findOne({ _id: id, isDeleted: false });
  if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const passportNumber = String(body.passportNumber || existing.passportNumber).trim().toUpperCase();
  if (passportNumber !== existing.passportNumber) {
    const dup = await Passenger.findOne({
      passportNumber,
      isDeleted: false,
      _id: { $ne: id },
    }).lean();
    if (dup) {
      return NextResponse.json(
        { error: "duplicate_passport", message: `Passport number ${passportNumber} already exists.` },
        { status: 409 },
      );
    }
  }

  const dob = body.dateOfBirth ? new Date(body.dateOfBirth) : new Date(existing.dateOfBirth);
  const settings = await TravelSettings.findOne({ key: "default" }).lean() as {
    adultMinAge?: number;
    childMinAge?: number;
  } | null;
  const ageCategory = resolveAgeCategory(dob, settings || undefined);

  const clientType = body.clientType || existing.clientType || "direct";
  const oldPassport = existing.passportNumber;

  existing.fullName = String(body.fullName ?? existing.fullName).trim();
  existing.passportNumber = passportNumber;
  existing.dateOfBirth = dob;
  existing.ageCategory = ageCategory;
  existing.gender = body.gender || existing.gender;
  existing.nationality = String(body.nationality ?? existing.nationality).trim();
  if (body.destinationCountry !== undefined) {
    existing.destinationCountry = canonicalDestination(body.destinationCountry)?.countryKey || "";
  }
  existing.mobile = String(body.mobile ?? existing.mobile).trim();
  existing.address = String(body.address ?? existing.address).trim();
  if (body.passportIssueDate) existing.passportIssueDate = new Date(body.passportIssueDate);
  if (body.passportExpiryDate) existing.passportExpiryDate = new Date(body.passportExpiryDate);
  if (body.originalPassportStatus) existing.originalPassportStatus = body.originalPassportStatus;
  existing.clientType = clientType;
  existing.agentId = clientType === "agent" ? body.agentId : undefined;
  const optionalUpdates = extractOptionalPassportPayload(body, { partial: true });
  Object.assign(existing, optionalUpdates);

  if (body.notes !== undefined) existing.notes = String(body.notes).trim();
  existing.updatedBy = session.id as never;
  await existing.save();

  await recordTravelAudit({
    module: "passengers",
    entityType: "Passenger",
    entityId: String(existing._id),
    action: "update",
    summary: `Updated passenger ${existing.fullName} (${existing.paxCode})${oldPassport !== passportNumber ? ` [Passport ${oldPassport} → ${passportNumber}]` : ""}`,
    actorId: session.id,
    actorName: session.name,
  });

  const plain = existing.toObject();
  delete plain.photoDataUrl;
  delete plain.passportCopyDataUrl;
  return NextResponse.json({ data: plain });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  const invCount = await TravelInvoice.countDocuments({ passengerId: id, isVoided: false });
  if (invCount > 0) {
    return NextResponse.json(
      { error: "in_use", message: "Cannot delete passenger with active invoices." },
      { status: 409 },
    );
  }

  const updated = await Passenger.findOneAndUpdate(
    { _id: id, isDeleted: false },
    { $set: { isDeleted: true, updatedBy: session.id } },
    { new: true },
  );
  if (!updated) return NextResponse.json({ error: "not_found" }, { status: 404 });

  await recordTravelAudit({
    module: "passengers",
    entityType: "Passenger",
    entityId: id,
    action: "soft_delete",
    summary: `Archived passenger ${updated.fullName} (${updated.paxCode})`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ ok: true });
}
