import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { PassengerTask, TravelInvoice, VendorBill } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

const TASK_TO_SERVICE: Record<string, { code: string; label: string }> = {
  medical: { code: "medical", label: "Medical Processing" },
  ttc: { code: "ttc", label: "TTC Processing" },
  finger: { code: "finger", label: "Fingerprint / Biometric" },
  clearance: { code: "clearance", label: "Clearance / BMET" },
  ticket: { code: "air_ticket", label: "Air Ticket" },
};

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:passengers.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;

  const [tasks, bills, approvedInvoices] = await Promise.all([
    PassengerTask.find({ passengerId: id }).lean() as Promise<Array<Record<string, unknown>>>,
    VendorBill.find({ passengerId: id, isVoided: false })
      .populate("vendorId", "name vendorCode advanceBalance")
      .lean() as Promise<Array<Record<string, unknown>>>,
    TravelInvoice.find({
      passengerId: id,
      isVoided: false,
      $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }],
    })
      .select("_id invoiceNo")
      .lean() as Promise<Array<{ _id: unknown; invoiceNo: string }>>,
  ]);

  const approvedSet = new Set(approvedInvoices.map((i) => String(i._id)));
  const billById = new Map(bills.map((b) => [String(b._id), b]));

  const stageItems = tasks.map((t) => {
    const type = String(t.taskType || "");
    const meta = TASK_TO_SERVICE[type] || { code: type, label: type };
    const billing = (t.serviceBilling as Record<string, unknown>) || {};
    const linkedInvId = String(t.serviceInvoiceId || t.ticketInvoiceId || "");
    const isBilledApproved = Boolean(linkedInvId && approvedSet.has(linkedInvId));
    const vendorItems = (Array.isArray(billing.vendorItems) ? billing.vendorItems : []).map((v: Record<string, unknown>) => {
      const vb = v.vendorBillId ? billById.get(String(v.vendorBillId)) : undefined;
      return {
        ...v,
        vendorBillId: v.vendorBillId ? String(v.vendorBillId) : undefined,
        vendorBillNo: vb ? String(vb.billNo || "") : "",
        previouslyPaid: vb ? roundMoney(Number(vb.paidAmount || 0)) : 0,
        outstandingDue: vb ? roundMoney(Number(vb.outstandingAmount || 0)) : roundMoney(Number(v.totalCost || 0)),
      };
    });

    return {
      taskId: String(t._id),
      taskType: type,
      serviceCode: meta.code,
      label: meta.label,
      status: String(t.status || "pending"),
      clientPrice: roundMoney(Number(billing.clientPrice || 0)),
      discount: roundMoney(Number(billing.discount || 0)),
      tax: roundMoney(Number(billing.tax || 0)),
      clientPaidNow: roundMoney(Number(billing.clientPaidNow || 0)),
      serviceDate: billing.serviceDate || t.processingDate || null,
      isBilledApproved,
      linkedInvoiceId: linkedInvId || null,
      vendorItems,
    };
  });

  return NextResponse.json({
    data: {
      stageItems,
      existingBills: bills,
    },
  });
}
