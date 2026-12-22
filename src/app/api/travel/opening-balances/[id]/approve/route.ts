import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { roundMoney } from "@/lib/travel/money";
import { LedgerAccount } from "@/models";
import { TravelOpeningBalance } from "@/models/accounting";

type Ctx = { params: Promise<{ id: string }> };
type AccountDoc = {
  _id: unknown;
  code: string;
  name: string;
  type: string;
  openingBalance?: number;
  openingBalanceDate?: Date | null;
  balance?: number;
};

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const batch = await TravelOpeningBalance.findById(id);
  if (!batch) return NextResponse.json({ error: "opening_batch_not_found" }, { status: 404 });
  if (batch.status === "approved") {
    return NextResponse.json({ data: batch.toObject(), deduplicated: true });
  }
  if (batch.status !== "pending_approval") {
    return NextResponse.json({ error: "opening_batch_not_pending", message: "Submit the opening batch before approval." }, { status: 409 });
  }
  if (!batch.submittedBy) {
    return NextResponse.json({ error: "opening_batch_not_submitted" }, { status: 409 });
  }
  if (String(batch.submittedBy) === String(session.id)) {
    return NextResponse.json(
      { error: "maker_checker_required", message: "A different authorized user must approve the submitted opening balance batch." },
      { status: 403 },
    );
  }
  const approvalReference = String(body.approvalReference || batch.approvalReference || "").trim();
  if (!approvalReference) {
    return NextResponse.json({ error: "approval_reference_required", message: "Provide the approval reference before approving opening balances." }, { status: 400 });
  }
  const totalDebit = roundMoney((batch.lines || []).reduce((sum: number, line: { debit?: number }) => sum + Number(line.debit || 0), 0));
  const totalCredit = roundMoney((batch.lines || []).reduce((sum: number, line: { credit?: number }) => sum + Number(line.credit || 0), 0));
  if (Math.abs(totalDebit - totalCredit) > 0.01) {
    return NextResponse.json({ error: "opening_balance_not_balanced", message: `Opening debit ${totalDebit} must equal opening credit ${totalCredit}.` }, { status: 400 });
  }

  try {
    const result = await runInTransaction(async (txSession) => {
      const accounts = await LedgerAccount.find({}).sort({ code: 1 }).session(txSession || null) as unknown as AccountDoc[];
      const lineByAccount = new Map((batch.lines || []).map((line: { accountId: unknown }) => [String(line.accountId), line]));
      const missing = accounts.filter((account) => Math.abs(Number(account.openingBalance || 0)) > 0.005 && !lineByAccount.has(String(account._id)));
      if (missing.length) {
        throw new Error(`opening_existing_account_missing:${missing.map((account) => account.code).join(",")}`);
      }
      const previousOpenings = accounts.map((account) => ({
        accountId: account._id,
        code: account.code,
        name: account.name,
        openingBalance: Number(account.openingBalance || 0),
        openingBalanceDate: account.openingBalanceDate || null,
        cachedBalance: Number(account.balance || 0),
      }));
      for (const account of accounts) {
        const line = lineByAccount.get(String(account._id)) as { debit?: number; credit?: number } | undefined;
        if (!line) continue;
        const newOpening = roundMoney(Number(line.debit || 0) - Number(line.credit || 0));
        const delta = roundMoney(newOpening - Number(account.openingBalance || 0));
        await LedgerAccount.updateOne(
          { _id: account._id },
          {
            $set: { openingBalance: newOpening, openingBalanceDate: batch.asOfDate, updatedBy: session.id },
            ...(Math.abs(delta) > 0.005 ? { $inc: { balance: delta } } : {}),
          },
          txSession ? { session: txSession } : undefined,
        );
      }
      const otherApproved = await TravelOpeningBalance.find({ _id: { $ne: batch._id }, status: "approved" }).select("_id batchNo").session(txSession || null).lean();
      if (otherApproved.length) {
        await TravelOpeningBalance.updateMany(
          { _id: { $in: otherApproved.map((row) => row._id) } },
          { $set: { status: "superseded" } },
          txSession ? { session: txSession } : undefined,
        );
      }
      batch.status = "approved";
      batch.approvalReference = approvalReference;
      batch.approvedBy = session.id as never;
      batch.approvedAt = new Date();
      batch.totalDebit = totalDebit;
      batch.totalCredit = totalCredit;
      batch.difference = roundMoney(totalDebit - totalCredit);
      batch.previousOpenings = previousOpenings as never;
      batch.approvalHistory = [
        ...(batch.approvalHistory || []),
        {
          action: "approved",
          by: session.id,
          byName: session.name,
          at: new Date(),
          reference: approvalReference,
          note: String(body.note || "Opening balances approved and applied to the general ledger."),
          supersededBatches: otherApproved.map((row) => row.batchNo),
        },
      ] as never;
      batch.updatedBy = session.id as never;
      await batch.save(txSession ? { session: txSession } : undefined);
      await recordTravelAudit({
        module: "opening_balances",
        entityType: "TravelOpeningBalance",
        entityId: String(batch._id),
        action: "approve",
        summary: `Approved and applied opening balance batch ${batch.batchNo} (${batch.name})`,
        meta: { batchNo: batch.batchNo, totalDebit, totalCredit, approvalReference, superseded: otherApproved.map((row) => row.batchNo) },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });
      return batch.toObject();
    });
    return NextResponse.json({ data: result });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "failed" }, { status: 400 });
  }
}
