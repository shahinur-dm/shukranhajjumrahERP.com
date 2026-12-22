import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { postAccountMovement } from "@/lib/travel/payment-accounts";
import { postTravelJournal } from "@/lib/travel/accounting";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { roundMoney } from "@/lib/travel/money";
import { Account } from "@/models";
import { TravelPaymentTransfer } from "@/models/accounting";

export async function GET() {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const rows = await TravelPaymentTransfer.find({})
    .populate("fromAccountId", "name type")
    .populate("toAccountId", "name type")
    .sort({ transferDate: -1, createdAt: -1 })
    .limit(200)
    .lean();
  return NextResponse.json({ data: rows });
}

/** Internal transfer between cash/bank/mobile wallets. Requires enabled wallet-to-GL mapping. */
export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const body = await req.json().catch(() => ({}));
  const amount = roundMoney(body.amount || 0);
  const fromId = String(body.fromAccountId || "").trim();
  const toId = String(body.toAccountId || "").trim();
  if (!(amount > 0)) return NextResponse.json({ error: "invalid_amount" }, { status: 400 });
  if (!fromId || !toId) return NextResponse.json({ error: "from_and_to_account_required" }, { status: 400 });
  if (fromId === toId) return NextResponse.json({ error: "same_wallet_not_allowed" }, { status: 400 });
  const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey) : "";
  if (idempotencyKey) {
    const existing = await TravelPaymentTransfer.findOne({ idempotencyKey }).lean();
    if (existing) return NextResponse.json({ data: existing, deduplicated: true });
  }
  const transferDate = body.transferDate ? new Date(body.transferDate) : new Date();
  if (Number.isNaN(transferDate.getTime())) return NextResponse.json({ error: "invalid_transfer_date" }, { status: 400 });
  try {
    const created = await runInTransaction(async (txSession) => {
      let step = "load_accounts";
      try {
        const fromAccount = await Account.findOne({ _id: fromId, isActive: { $ne: false } }).session(txSession || null);
        const toAccount = await Account.findOne({ _id: toId, isActive: { $ne: false } }).session(txSession || null);
        if (!fromAccount || !toAccount) throw new Error("wallet_account_not_found");
        const allowed = new Set(["cash", "bank", "bkash", "nagad", "rocket"]);
        if (!allowed.has(String(fromAccount.type)) || !allowed.has(String(toAccount.type))) throw new Error("wallet_account_type_not_allowed");
        step = "create_transfer";
        const transferNo = await nextTravelCode("travel_payment_transfer_no", "SHU-IT", txSession);
        const [transfer] = await TravelPaymentTransfer.create([{
          transferNo,
          fromAccountId: fromAccount._id,
          toAccountId: toAccount._id,
          amount,
          transferDate,
          referenceNo: String(body.referenceNo || "").trim(),
          note: String(body.note || "").trim(),
          idempotencyKey: idempotencyKey || undefined,
          createdBy: session.id,
        }], txSession ? { session: txSession } : undefined);

        step = "post_wallet_out";
        await postAccountMovement({
          account: fromAccount.toObject() as never,
          direction: "out",
          amount,
          sourceType: "travel_internal_transfer_out",
          sourceId: transfer._id,
          sourceNo: transferNo,
          referenceType: "transfer",
          referenceId: transfer._id,
          referenceNo: transferNo,
          note: String(body.note || "").trim() || `Internal transfer to ${toAccount.name}`,
          entryDate: transferDate,
          actorId: session.id,
          actorName: session.name,
          session: txSession,
        });
        step = "post_wallet_in";
        await postAccountMovement({
          account: toAccount.toObject() as never,
          direction: "in",
          amount,
          sourceType: "travel_internal_transfer_in",
          sourceId: transfer._id,
          sourceNo: transferNo,
          referenceType: "transfer",
          referenceId: transfer._id,
          referenceNo: transferNo,
          note: String(body.note || "").trim() || `Internal transfer from ${fromAccount.name}`,
          entryDate: transferDate,
          actorId: session.id,
          actorName: session.name,
          session: txSession,
        });
        step = "post_journal";
        const journalKey = `internal_transfer:${String(transfer._id)}:post`;
        await postTravelJournal({
          postingKey: journalKey,
          action: "internal_transfer",
          sourceType: "TravelPaymentTransfer",
          sourceId: String(transfer._id),
          sourceNo: transferNo,
          entryDate: transferDate,
          memo: `Internal transfer ${transferNo}: ${fromAccount.name} → ${toAccount.name}`,
          lines: [
            { walletId: String(toAccount._id), debit: amount, memo: `Transfer in ${transferNo}` },
            { walletId: String(fromAccount._id), credit: amount, memo: `Transfer out ${transferNo}` },
          ],
          meta: { transferId: String(transfer._id), transferNo, fromAccountId: String(fromAccount._id), fromAccountName: fromAccount.name, toAccountId: String(toAccount._id), toAccountName: toAccount.name },
          actorId: session.id,
          actorName: session.name,
          session: txSession,
          optional: false,
        });
        transfer.journalKey = journalKey;
        await transfer.save(txSession ? { session: txSession } : undefined);
        await recordTravelAudit({
          module: "internal_transfers",
          entityType: "TravelPaymentTransfer",
          entityId: String(transfer._id),
          action: "create",
          summary: `Internal transfer ${transferNo}: ${amount} BDT from ${fromAccount.name} to ${toAccount.name}`,
          meta: { transferNo, fromAccountId: String(fromAccount._id), toAccountId: String(toAccount._id), amount, journalKey },
          actorId: session.id,
          actorName: session.name,
          session: txSession,
        });
        return transfer.toObject();
      } catch (err: unknown) {
        console.error(`[internal-transfer] failed at ${step}`, err);
        throw new Error(`internal_transfer_failed:${step}:${err instanceof Error ? err.message : String(err)}`);
      }
    });
    return NextResponse.json({ data: created }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "failed" }, { status: 400 });
  }
}
