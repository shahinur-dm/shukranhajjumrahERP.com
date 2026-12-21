import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { calcBillStatus, roundMoney } from "@/lib/travel/money";
import { paymentAccountSnapshot, paymentErrorMessage, postAccountMovement, resolvePaymentAccount } from "@/lib/travel/payment-accounts";
import { normalizeTravelPaymentMethod } from "@/lib/travel/payment-methods";
import { postTravelJournal } from "@/lib/travel/accounting";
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
      const existingBill = (await VendorBill.findOne({ _id: vendorBillId, isVoided: false })
        .session(txSession || null)
        .lean()) as {
        _id: unknown;
        vendorId: unknown;
        passengerId?: unknown;
        billNo: string;
        totalCost: number;
        paidAmount: number;
        outstandingAmount: number;
      } | null;
      if (!existingBill) throw new Error("bill_not_found");

      const nextState = calcBillStatus(existingBill.totalCost, roundMoney(existingBill.paidAmount) + amount);
      const bill = await VendorBill.findOneAndUpdate(
        {
          _id: vendorBillId,
          isVoided: false,
          outstandingAmount: { $gte: roundMoney(amount - 0.005) },
        },
        {
          $set: {
            paidAmount: nextState.paidAmount,
            outstandingAmount: nextState.outstandingAmount,
            status: nextState.status,
          },
        },
        { new: true, session: txSession },
      );
      if (!bill) throw new Error("payment_exceeds_outstanding");

      const method = normalizeTravelPaymentMethod(body.method);
      const wallet = await resolvePaymentAccount({
        method,
        bankAccountId: method !== "cash" ? String(body.bankAccountId || "") : undefined,
        session: txSession,
      });
      const paymentNo = await nextTravelCode("travel_vendor_pay_no", "SHU-VP", txSession);
      const payDate = body.paymentDate ? new Date(body.paymentDate) : new Date();
      const walletSnap = method !== "cash" ? paymentAccountSnapshot(wallet) : null;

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
        transactionRef: String(body.transactionRef || "").trim(),
        entryDate: payDate,
        note: String(body.note || "").trim() || `Payment for ${bill.billNo}`,
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });

      await postTravelJournal({
        postingKey: `vendor_payment:${String(payment._id)}:payment`,
        action: "payment",
        sourceType: "VendorPayment",
        sourceId: String(payment._id),
        sourceNo: paymentNo,
        entryDate: payDate,
        memo: `Vendor payment ${paymentNo} for ${bill.billNo}`,
        lines: [
          { role: "payable", debit: amount, memo: `Settle vendor bill ${bill.billNo}` },
          { walletId: String(wallet._id), credit: amount, memo: `Vendor payment ${paymentNo}` },
        ],
        meta: {
          vendorBillId: String(bill._id),
          billNo: bill.billNo,
          vendorId: String(bill.vendorId),
          method,
          amount,
        },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
        optional: true,
      });

      await recordTravelAudit({
        module: "vendor_payments",
        entityType: "VendorPayment",
        entityId: String(payment._id),
        action: "create",
        summary: `Paid ${amount} BDT (${paymentNo}) against vendor bill ${bill.billNo}`,
        meta: { vendorBillId, amount, status: nextState.status, method, accountId: String(wallet._id) },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });

      return { payment: payment.toObject(), bill: bill.toObject() };
    });

    return NextResponse.json({ data: result }, { status: 201 });
  } catch (err: unknown) {
    if (idempotencyKey && (err as { code?: number })?.code === 11000) {
      const winner = await VendorPayment.findOne({ idempotencyKey }).lean();
      if (winner) {
        return NextResponse.json({ data: winner, deduplicated: true });
      }
    }
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
