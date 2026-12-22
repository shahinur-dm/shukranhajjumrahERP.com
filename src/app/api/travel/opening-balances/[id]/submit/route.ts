import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { roundMoney } from "@/lib/travel/money";
import { TravelOpeningBalance } from "@/models/accounting";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const batch = await TravelOpeningBalance.findById(id);
  if (!batch) return NextResponse.json({ error: "opening_batch_not_found" }, { status: 404 });
  if (batch.status !== "draft") {
    return NextResponse.json({ error: "opening_batch_not_draft", message: "Only a draft opening batch can be submitted." }, { status: 409 });
  }
  const totalDebit = roundMoney((batch.lines || []).reduce((sum: number, line: { debit?: number }) => sum + Number(line.debit || 0), 0));
  const totalCredit = roundMoney((batch.lines || []).reduce((sum: number, line: { credit?: number }) => sum + Number(line.credit || 0), 0));
  if (Math.abs(totalDebit - totalCredit) > 0.01) {
    return NextResponse.json(
      { error: "opening_balance_not_balanced", message: `Opening debit ${totalDebit} must equal opening credit ${totalCredit} before submission.` },
      { status: 400 },
    );
  }
  batch.totalDebit = totalDebit;
  batch.totalCredit = totalCredit;
  batch.difference = roundMoney(totalDebit - totalCredit);
  batch.status = "pending_approval";
  batch.submittedBy = session.id as never;
  batch.submittedAt = new Date();
  batch.approvalHistory = [
    ...(batch.approvalHistory || []),
    { action: "submitted", by: session.id, byName: session.name, at: new Date(), note: "Submitted for independent approval" },
  ] as never;
  batch.updatedBy = session.id as never;
  await batch.save();
  await recordTravelAudit({
    module: "opening_balances",
    entityType: "TravelOpeningBalance",
    entityId: String(batch._id),
    action: "submit",
    summary: `Submitted opening balance batch ${batch.batchNo} for approval`,
    meta: { batchNo: batch.batchNo, totalDebit, totalCredit },
    actorId: session.id,
    actorName: session.name,
  });
  return NextResponse.json({ data: batch.toObject() });
}
