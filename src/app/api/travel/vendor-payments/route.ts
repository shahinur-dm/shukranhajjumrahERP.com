import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { calcBillStatus, roundMoney } from "@/lib/travel/money";
import { paymentAccountSnapshot, paymentErrorMessage, postAccountMovement, resolvePaymentAccount } from "@/lib/travel/payment-accounts";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { VendorBill, VendorPayment } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();

  const vendorId = req.nextUrl.searchParams.get("vendorId") || "";
  const filter: Record<string, unknown> = { isReversed: false };
  if (vendorId) filter.vendorId = vendorId;

  const rows = await VendorPayment.find(filter)
    .populate("vendorId", "name vendorCode category")
    .populate("vendorBillId", "billNo serviceType totalCost")
    .populate("passengerId", "fullName paxCode")
    .sort({ paymentDate: -1, createdAt: -1 })
    .lean();

  return NextResponse.json({ data: rows });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  const vendorBillId = String(body.vendorBillId || "");
  const amount = roundMoney(body.amount || 0);
  const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey) : undefined;

  if (!vendorBillId || amount <= 0) {
    return NextResponse.json(
      { error: "validation_error", message: "Vendor bill and positive payment amount are required." },
      { status: 400 },
    );
  }

  if (idempotencyKey) {
    const existing = await VendorPayment.findOne({ idempotencyKey }).lean();
    if (existing) {
      return NextResponse.json({ data: existing, deduplicated: true });
    }
  }

  try {
    const result = await runInTransaction(async (txSession) => {
      const bill = await VendorBill.findById(vendorBillId).session(txSession || null);
      if (!bill || bill.isVoided) throw new Error("bill_not_found");
      if (amount > roundMoney(bill.outstandingAmount) + 0.001) {
        throw new Error("payment_exceeds_outstanding");
      }

      const method = body.method === "bank" ? "bank" : "cash";
      const wallet = await resolvePaymentAccount({
        method,
        bankAccountId: method === "bank" ? String(body.bankAccountId || "") : undefined,
        session: txSession,
      });
      const paymentNo = await nextTravelCode("travel_vendor_pay_no", "SHU-VP", txSession);
      const payDate = body.paymentDate ? new Date(body.paymentDate) : new Date();
      const walletSnap = method === "bank" ? paymentAccountSnapshot(wallet) : null;

      const [payment] = await VendorPayment.create(
        [
          {
            paymentNo,
            vendorId: bill.vendorId,
            vendorBillId: bill._id,
            passengerId: bill.passengerId || undefined,
            amount,
            method,
            bankAccountId: walletSnap?.bankAccountId,
            bankName: walletSnap?.bankName || "",
            bankAccount: walletSnap?.bankAccount || "",
            transactionRef: String(body.transactionRef || "").trim(),
            paymentDate: payDate,
            note: String(body.note || "").trim(),
            idempotencyKey,
            createdBy: session.id,
          },
        ],
        txSession ? { session: txSession } : undefined,
      );

      await postAccountMovement({
        account: wallet,
        direction: "out",
        amount,
        sourceType: "travel_vendor_payment",
        sourceId: payment._id,
        sourceNo: paymentNo,
        referenceType: "vendor_bill",
        referenceId: bill._id,
        referenceNo: bill.billNo,
        note: String(body.note || "").trim() || `Payment for ${bill.billNo}`,
        actorId: session.id,
        session: txSession,
      });

      const nextState = calcBillStatus(bill.totalCost, roundMoney(bill.paidAmount) + amount);
      bill.paidAmount = nextState.paidAmount;
      bill.outstandingAmount = nextState.outstandingAmount;
      bill.status = nextState.status;
      await bill.save(txSession ? { session: txSession } : undefined);

      await recordTravelAudit({
        module: "vendor_payments",
        entityType: "VendorPayment",
        entityId: String(payment._id),
        action: "create",
        summary: `Paid ${amount} BDT (${paymentNo}) against vendor bill ${bill.billNo}`,
        meta: { vendorBillId, amount, status: nextState.status },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });

      return { payment: payment.toObject(), bill: bill.toObject() };
    });

    return NextResponse.json({ data: result }, { status: 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
