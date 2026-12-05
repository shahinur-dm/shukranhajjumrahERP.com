import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  AgentLedgerEntry,
  TravelInvoice,
  TravelRefund,
} from "@/models/travel";

export async function GET() {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();

  const rows = await TravelRefund.find()
    .populate("passengerId", "fullName paxCode")
    .populate("agentId", "name agentCode")
    .populate("vendorId", "name vendorCode")
    .populate("invoiceId", "invoiceNo")
    .sort({ refundDate: -1, createdAt: -1 })
    .lean();

  return NextResponse.json({ data: rows });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  const amount = roundMoney(body.amount || 0);
  const refundType = body.refundType === "vendor_refund" ? "vendor_refund" : "customer_refund";
  if (amount <= 0) {
    return NextResponse.json({ error: "invalid_amount" }, { status: 400 });
  }
  if (body.idempotencyKey) {
    const existing = await TravelRefund.findOne({ idempotencyKey: String(body.idempotencyKey) }).lean();
    if (existing) return NextResponse.json({ data: existing, deduplicated: true });
  }

  const result = await runInTransaction(async (txSession) => {
    const refundNo = await nextTravelCode("travel_refund_no", "SHU-RFD", txSession);
    let passengerId = body.passengerId || undefined;
    let agentId = body.agentId || undefined;

    if (refundType === "customer_refund" && body.invoiceId) {
      const inv = await TravelInvoice.findById(body.invoiceId).session(txSession || null);
      if (!inv) throw new Error("invoice_not_found");
      passengerId = inv.passengerId;
      agentId = inv.agentId;
      await AgentLedgerEntry.create(
        [
          {
            agentId: inv.agentId || undefined,
            clientType: inv.clientType,
            passengerId: inv.passengerId,
            invoiceId: inv._id,
            entryType: "refund",
            debit: amount,
            credit: 0,
            referenceNo: refundNo,
            note: String(body.reason || "Customer refund"),
            refundDate: body.refundDate ? new Date(body.refundDate) : new Date(),
            idempotencyKey: `rfd-ledger-${refundNo}`,
            createdBy: session.id,
          },
        ],
        txSession ? { session: txSession } : undefined,
      );
    }

    const [created] = await TravelRefund.create(
      [
        {
          refundNo,
          refundType,
          invoiceId: body.invoiceId || undefined,
          vendorBillId: body.vendorBillId || undefined,
          passengerId,
          agentId,
          vendorId: body.vendorId || undefined,
          amount,
          method: body.method === "bank" ? "bank" : "cash",
          referenceNo: String(body.referenceNo || "").trim(),
          reason: String(body.reason || "").trim(),
          refundDate: body.refundDate ? new Date(body.refundDate) : new Date(),
          idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
          createdBy: session.id,
        },
      ],
      txSession ? { session: txSession } : undefined,
    );

    await recordTravelAudit({
      module: "refunds",
      entityType: "TravelRefund",
      entityId: String(created._id),
      action: "create",
      summary: `Recorded ${refundType} ${refundNo} (${amount} BDT)`,
      actorId: session.id,
      actorName: session.name,
      session: txSession,
    });

    return created.toObject();
  });

  return NextResponse.json({ data: result }, { status: 201 });
}
