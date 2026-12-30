import { runInTransaction } from "@/lib/db";
import { postTravelJournal } from "@/lib/travel/accounting";
import { nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { calcBillStatus, roundMoney } from "@/lib/travel/money";
import { vendorCostTotal } from "@/lib/travel/profit-engine";
import { lookupVendorRate } from "@/lib/travel/vendor-rates";
import { Passenger, PassengerServiceCost, TravelInvoice, TravelVendor, VendorBill } from "@/models/travel";

export async function listServiceCosts(passengerId: string) {
  return PassengerServiceCost.find({ passengerId, isVoided: { $ne: true } })
    .populate("vendorId", "name vendorCode category isSystem")
    .populate("vendorBillId", "billNo totalCost paidAmount outstandingAmount status")
    .sort({ createdAt: -1 })
    .lean();
}

export async function createServiceCost(input: {
  passengerId: string;
  service: string;
  vendorId?: string;
  agentId?: string;
  invoiceId?: string;
  bookingRef?: string;
  estimatedCost?: number;
  actualCost?: number | null;
  additionalFee?: number;
  feeIncludedInCost?: boolean;
  commissionAmount?: number;
  notes?: string;
  createBill?: boolean;
  actorId: string;
  actorName: string;
}) {
  const passenger = await Passenger.findOne({ _id: input.passengerId, isDeleted: false }).lean();
  if (!passenger) throw new Error("passenger_not_found");
  const vendor = input.vendorId
    ? await TravelVendor.findOne({ _id: input.vendorId, isDeleted: false }).lean()
    : null;
  if (input.vendorId && !vendor) throw new Error("vendor_not_found");

  let estimated = input.estimatedCost === undefined ? 0 : roundMoney(input.estimatedCost);
  let additional = roundMoney(input.additionalFee || 0);
  let feeIncluded = Boolean(input.feeIncludedInCost);
  if (vendor && input.estimatedCost === undefined) {
    const looked = await lookupVendorRate({ vendorId: String(input.vendorId), service: input.service });
    if (looked) {
      estimated = looked.baseVendorCost;
      additional = looked.additionalVendorFee;
      feeIncluded = looked.feeAlreadyIncluded;
    }
  }
  const actualProvided = input.actualCost !== undefined && input.actualCost !== null && String(input.actualCost) !== "";
  const actual = actualProvided ? roundMoney(input.actualCost) : null;
  const totals = vendorCostTotal({
    baseCost: actual ?? estimated,
    additionalFee: additional,
    feeIncludedInCost: feeIncluded,
  });
  const costStatus = actualProvided ? "verified" : "missing";

  const existingOpen = await PassengerServiceCost.findOne({
    passengerId: input.passengerId,
    service: String(input.service || "other"),
    vendorId: input.vendorId || null,
    invoiceId: input.invoiceId || null,
    isVoided: { $ne: true },
    totalDirectCost: totals.totalVendorBill,
  });
  if (existingOpen) {
    if (actualProvided && existingOpen.costStatus !== "verified") {
      existingOpen.actualCost = actual;
      existingOpen.costStatus = "verified";
      existingOpen.estimatedCost = estimated;
      existingOpen.additionalFee = additional;
      existingOpen.feeIncludedInCost = feeIncluded;
      existingOpen.totalDirectCost = totals.totalVendorBill;
      existingOpen.outstandingAmount = roundMoney(totals.totalVendorBill - Number(existingOpen.paidAmount || 0));
      await existingOpen.save();
    }
    if (
      input.createBill &&
      actualProvided &&
      vendor &&
      !(vendor as { isSystem?: boolean }).isSystem &&
      totals.totalVendorBill > 0 &&
      !existingOpen.vendorBillId
    ) {
      const bill = await createLinkedVendorBill({
        costId: String(existingOpen._id),
        vendorId: String(input.vendorId),
        vendorName: String((vendor as { name?: string }).name || ""),
        passengerId: input.passengerId,
        invoiceId: input.invoiceId,
        service: input.service,
        totalCost: totals.totalVendorBill,
        actorId: input.actorId,
        actorName: input.actorName,
      });
      existingOpen.vendorBillId = bill._id;
      await existingOpen.save();
    }
    return existingOpen.toObject();
  }

  const created = await PassengerServiceCost.create({
    passengerId: input.passengerId,
    service: String(input.service || "other"),
    vendorId: input.vendorId || null,
    agentId: input.agentId || null,
    invoiceId: input.invoiceId || null,
    bookingRef: String(input.bookingRef || ""),
    estimatedCost: estimated,
    actualCost: actual,
    additionalFee: additional,
    feeIncludedInCost: feeIncluded,
    totalDirectCost: totals.totalVendorBill,
    commissionAmount: roundMoney(input.commissionAmount || 0),
    paidAmount: 0,
    outstandingAmount: totals.totalVendorBill,
    paymentStatus: "unpaid",
    costStatus,
    notes: String(input.notes || "").trim(),
    createdBy: input.actorId,
  });

  if (input.createBill && actualProvided && vendor && !(vendor as { isSystem?: boolean }).isSystem && totals.totalVendorBill > 0) {
    const bill = await createLinkedVendorBill({
      costId: String(created._id),
      vendorId: String(input.vendorId),
      vendorName: String((vendor as { name?: string }).name || ""),
      passengerId: input.passengerId,
      invoiceId: input.invoiceId,
      service: input.service,
      totalCost: totals.totalVendorBill,
      actorId: input.actorId,
      actorName: input.actorName,
    });
    created.vendorBillId = bill._id;
    await created.save();
  }

  await recordTravelAudit({
    module: "service_costs",
    entityType: "PassengerServiceCost",
    entityId: String(created._id),
    action: "create",
    summary: `Recorded ${input.service} cost for passenger ${input.passengerId} (${costStatus})`,
    actorId: input.actorId,
    actorName: input.actorName,
  });
  return created.toObject();
}

export async function createLinkedVendorBill(input: {
  costId: string;
  vendorId: string;
  vendorName: string;
  passengerId: string;
  invoiceId?: string;
  service: string;
  totalCost: number;
  actorId: string;
  actorName: string;
}) {
  const existing = await PassengerServiceCost.findById(input.costId).lean();
  if (existing && (existing as { vendorBillId?: unknown }).vendorBillId) {
    const bill = await VendorBill.findById((existing as { vendorBillId: unknown }).vendorBillId);
    if (bill) return bill;
  }
  return runInTransaction(async (session) => {
    const billNo = await nextTravelCode("travel_vendor_bill_no", "SHU-VB", session);
    const calc = calcBillStatus(input.totalCost, 0);
    const [bill] = await VendorBill.create(
      [{
        billNo,
        vendorId: input.vendorId,
        passengerId: input.passengerId,
        invoiceId: input.invoiceId || undefined,
        serviceType: input.service,
        description: `Service cost ${input.service}`,
        totalCost: calc.totalCost,
        paidAmount: 0,
        outstandingAmount: calc.outstandingAmount,
        status: "unpaid",
        billDate: new Date(),
        createdBy: input.actorId,
      }],
      session ? { session } : undefined,
    );
    const linkedInvoice = input.invoiceId
      ? await TravelInvoice.findById(input.invoiceId).select("purposeCode").lean() as { purposeCode?: string } | null
      : null;
    await postTravelJournal({
      postingKey: `vendor_bill:${String(bill._id)}:issue`,
      action: "issue",
      sourceType: "VendorBill",
      sourceId: String(bill._id),
      sourceNo: billNo,
      entryDate: new Date(),
      memo: `Vendor bill ${billNo} — ${input.vendorName}`,
      lines: [
        { role: "directCost", debit: calc.totalCost, memo: `Vendor cost ${billNo}` },
        { role: "payable", credit: calc.totalCost, memo: `Vendor payable ${billNo}` },
      ],
      meta: {
        billNo,
        vendorId: input.vendorId,
        passengerId: input.passengerId,
        invoiceId: input.invoiceId || null,
        serviceType: input.service,
        purposeCode: linkedInvoice?.purposeCode || "",
        serviceCostId: input.costId,
      },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
      optional: true,
    });
    await PassengerServiceCost.updateOne({ _id: input.costId }, { $set: { vendorBillId: bill._id } }, session ? { session } : undefined);
    await recordTravelAudit({
      module: "vendor_bills",
      entityType: "VendorBill",
      entityId: String(bill._id),
      action: "create",
      summary: `Created vendor bill ${billNo} from service cost`,
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });
    return bill;
  });
}
