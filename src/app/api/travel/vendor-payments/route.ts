import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { calcBillStatus, roundMoney } from "@/lib/travel/money";
import { paymentAccountSnapshot, paymentErrorMessage, postAccountMovement, resolvePaymentAccount } from "@/lib/travel/payment-accounts";
import { normalizeTravelPaymentMethod } from "@/lib/travel/payment-methods";
import { postTravelJournal } from "@/lib/travel/accounting";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelVendor, VendorBill, VendorPayment } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();

  const vendorId = req.nextUrl.searchParams.get("vendorId") || "";
  const filter: Record<string, unknown> = { isReversed: false };
  if (vendorId) filter.vendorId = vendorId;

  const rows = await VendorPayment.find(filter)
    .populate("vendorId", "name vendorCode category advanceBalance")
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
  const vendorBillId = String(body.vendorBillId || "").trim();
  const directVendorId = String(body.vendorId || "").trim();
  const useAdvance = Boolean(body.useAdvance) || String(body.method || "").toLowerCase() === "advance";
  const amount = roundMoney(body.amount || 0);
  const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey) : undefined;

  if ((!vendorBillId && !directVendorId) || amount <= 0) {
    return NextResponse.json(
      { error: "validation_error", message: "Vendor or vendor bill and positive payment amount are required." },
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
      const payDate = body.paymentDate ? new Date(body.paymentDate) : new Date();
      const txRef = String(body.transactionRef || "").trim();
      const note = String(body.note || "").trim();

      // Mode 1 & 2: Payment against a specific Vendor Bill
      if (vendorBillId) {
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

        if (useAdvance) {
          if (amount > roundMoney(existingBill.outstandingAmount) + 0.005) {
            throw new Error("advance_exceeds_outstanding");
          }
          const updatedVendor = await TravelVendor.findOneAndUpdate(
            {
              _id: existingBill.vendorId,
              isDeleted: false,
              advanceBalance: { $gte: roundMoney(amount - 0.005) },
            },
            { $inc: { advanceBalance: -amount } },
            { new: true, session: txSession },
          );
          if (!updatedVendor) throw new Error("insufficient_vendor_advance");

          const nextState = calcBillStatus(
            existingBill.totalCost,
            roundMoney(existingBill.paidAmount) + amount,
          );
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
          if (!bill) throw new Error("advance_exceeds_outstanding");

          const paymentNo = await nextTravelCode("travel_vendor_pay_no", "SHU-VP", txSession);
          const [payment] = await VendorPayment.create(
            [
              {
                paymentNo,
                vendorId: bill.vendorId,
                vendorBillId: bill._id,
                passengerId: bill.passengerId || undefined,
                paymentType: "advance_apply",
                amount,
                appliedBillAmount: amount,
                advanceAmount: -amount,
                method: "advance",
                transactionRef: txRef || "ADVANCE-DEPOSIT",
                paymentDate: payDate,
                note: note || `Settled ${bill.billNo} using vendor advance deposit`,
                idempotencyKey,
                createdBy: session.id,
              },
            ],
            txSession ? { session: txSession } : undefined,
          );

          await recordTravelAudit({
            module: "vendor_payments",
            entityType: "VendorPayment",
            entityId: String(payment._id),
            action: "apply_advance",
            summary: `Applied ${amount} BDT from vendor advance deposit to ${bill.billNo}`,
            meta: { vendorBillId, amount, status: nextState.status, method: "advance" },
            actorId: session.id,
            actorName: session.name,
            session: txSession,
          });

          return { payment: payment.toObject(), bill: bill.toObject(), vendor: updatedVendor.toObject() };
        }

        // Standard Cash / Bank / Mobile payment (excess over bill outstanding is saved as Vendor Advance Deposit)
        const billOutstanding = roundMoney(existingBill.outstandingAmount);
        const appliedBillAmount = roundMoney(Math.min(amount, billOutstanding));
        const excessAdvance = roundMoney(Math.max(0, amount - appliedBillAmount));
        const nextState = calcBillStatus(
          existingBill.totalCost,
          roundMoney(existingBill.paidAmount) + appliedBillAmount,
        );

        const bill =
          appliedBillAmount > 0
            ? await VendorBill.findOneAndUpdate(
                {
                  _id: vendorBillId,
                  isVoided: false,
                  outstandingAmount: { $gte: roundMoney(appliedBillAmount - 0.005) },
                },
                {
                  $set: {
                    paidAmount: nextState.paidAmount,
                    outstandingAmount: nextState.outstandingAmount,
                    status: nextState.status,
                  },
                },
                { new: true, session: txSession },
              )
            : await VendorBill.findOne({ _id: vendorBillId, isVoided: false }).session(txSession || null);
        if (!bill) throw new Error("payment_exceeds_outstanding");

        let updatedVendor = null;
        if (excessAdvance > 0) {
          updatedVendor = await TravelVendor.findOneAndUpdate(
            { _id: existingBill.vendorId, isDeleted: false },
            { $inc: { advanceBalance: excessAdvance } },
            { new: true, session: txSession },
          );
          if (!updatedVendor) throw new Error("vendor_not_found");
        }

        const method = normalizeTravelPaymentMethod(body.method);
        const wallet = await resolvePaymentAccount({
          method,
          bankAccountId: method !== "cash" ? String(body.bankAccountId || "") : undefined,
          session: txSession,
        });
        const paymentNo = await nextTravelCode("travel_vendor_pay_no", "SHU-VP", txSession);
        const walletSnap = method !== "cash" ? paymentAccountSnapshot(wallet) : null;

        const [payment] = await VendorPayment.create(
          [
            {
              paymentNo,
              vendorId: bill.vendorId,
              vendorBillId: bill._id,
              passengerId: bill.passengerId || undefined,
              paymentType: "bill_payment",
              amount,
              appliedBillAmount,
              advanceAmount: excessAdvance,
              method,
              bankAccountId: walletSnap?.bankAccountId,
              bankName: walletSnap?.bankName || "",
              bankAccount: walletSnap?.bankAccount || "",
              transactionRef: txRef,
              paymentDate: payDate,
              note:
                note ||
                (excessAdvance > 0
                  ? `Settled ${bill.billNo} (${appliedBillAmount}) + Vendor Advance Deposit (${excessAdvance})`
                  : ""),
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
          transactionRef: txRef,
          entryDate: payDate,
          note:
            note ||
            (excessAdvance > 0
              ? `Payment for ${bill.billNo} + Advance deposit ${excessAdvance}`
              : `Payment for ${bill.billNo}`),
          actorId: session.id,
          actorName: session.name,
          session: txSession,
        });

        const journalLines: Array<{ role?: "payable" | "receivable"; walletId?: string; debit?: number; credit?: number; memo?: string }> = [];
        if (appliedBillAmount > 0) {
          journalLines.push({ role: "payable", debit: appliedBillAmount, memo: `Settle vendor bill ${bill.billNo}` });
        }
        if (excessAdvance > 0) {
          journalLines.push({ role: "receivable", debit: excessAdvance, memo: `Vendor advance deposit via ${paymentNo}` });
        }
        journalLines.push({ walletId: String(wallet._id), credit: amount, memo: `Vendor payment ${paymentNo}` });

        await postTravelJournal({
          postingKey: `vendor_payment:${String(payment._id)}:payment`,
          action: "payment",
          sourceType: "VendorPayment",
          sourceId: String(payment._id),
          sourceNo: paymentNo,
          entryDate: payDate,
          memo: `Vendor payment ${paymentNo} for ${bill.billNo}`,
          lines: journalLines,
          meta: {
            vendorBillId: String(bill._id),
            billNo: bill.billNo,
            vendorId: String(bill.vendorId),
            method,
            amount,
            appliedBillAmount,
            excessAdvance,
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
          summary:
            excessAdvance > 0
              ? `Paid ${amount} BDT (${paymentNo}) for ${bill.billNo} (${appliedBillAmount} bill + ${excessAdvance} vendor advance deposit)`
              : `Paid ${amount} BDT (${paymentNo}) against vendor bill ${bill.billNo}`,
          meta: {
            vendorBillId,
            amount,
            appliedBillAmount,
            excessAdvance,
            status: nextState.status,
            method,
            accountId: String(wallet._id),
          },
          actorId: session.id,
          actorName: session.name,
          session: txSession,
        });

        return {
          payment: payment.toObject(),
          bill: bill.toObject(),
          ...(updatedVendor ? { vendor: updatedVendor.toObject() } : {}),
        };
      }

      // Mode 3: Standalone Vendor Advance Deposit (without a bill)
      if (useAdvance) throw new Error("vendor_advance_requires_cash_or_bank");

      const updatedVendor = await TravelVendor.findOneAndUpdate(
        { _id: directVendorId, isDeleted: false },
        { $inc: { advanceBalance: amount } },
        { new: true, session: txSession },
      );
      if (!updatedVendor) throw new Error("vendor_not_found");

      const method = normalizeTravelPaymentMethod(body.method);
      const wallet = await resolvePaymentAccount({
        method,
        bankAccountId: method !== "cash" ? String(body.bankAccountId || "") : undefined,
        session: txSession,
      });
      const paymentNo = await nextTravelCode("travel_vendor_pay_no", "SHU-VP", txSession);
      const walletSnap = method !== "cash" ? paymentAccountSnapshot(wallet) : null;

      const [payment] = await VendorPayment.create(
        [
          {
            paymentNo,
            vendorId: updatedVendor._id,
            paymentType: "advance_deposit",
            amount,
            appliedBillAmount: 0,
            advanceAmount: amount,
            method,
            bankAccountId: walletSnap?.bankAccountId,
            bankName: walletSnap?.bankName || "",
            bankAccount: walletSnap?.bankAccount || "",
            transactionRef: txRef,
            paymentDate: payDate,
            note: note || `Vendor advance deposit (${updatedVendor.name})`,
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
        referenceType: "vendor",
        referenceId: updatedVendor._id,
        referenceNo: updatedVendor.vendorCode,
        transactionRef: txRef,
        entryDate: payDate,
        note: note || `Advance deposit to ${updatedVendor.name}`,
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });

      await postTravelJournal({
        postingKey: `vendor_payment:${String(payment._id)}:advance`,
        action: "advance_deposit",
        sourceType: "VendorPayment",
        sourceId: String(payment._id),
        sourceNo: paymentNo,
        entryDate: payDate,
        memo: `Vendor advance deposit ${paymentNo} (${updatedVendor.name})`,
        lines: [
          { role: "receivable", debit: amount, memo: `Vendor advance deposit ${updatedVendor.vendorCode}` },
          { walletId: String(wallet._id), credit: amount, memo: `Advance payment ${paymentNo}` },
        ],
        meta: { vendorId: String(updatedVendor._id), method, amount, paymentType: "advance_deposit" },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
        optional: true,
      });

      await recordTravelAudit({
        module: "vendor_payments",
        entityType: "VendorPayment",
        entityId: String(payment._id),
        action: "advance_deposit",
        summary: `Deposited ${amount} BDT advance (${paymentNo}) to vendor ${updatedVendor.name}`,
        meta: { vendorId: directVendorId, amount, method, accountId: String(wallet._id) },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });

      return { payment: payment.toObject(), vendor: updatedVendor.toObject() };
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
