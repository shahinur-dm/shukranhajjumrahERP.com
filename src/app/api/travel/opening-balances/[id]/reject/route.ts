import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelOpeningBalance } from "@/models/accounting";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const batch = await TravelOpeningBalance.findById(id);
  if (!batch) return NextResponse.json({ error: "opening_batch_not_found" }, { status: 404 });
  if (batch.status !== "pending_approval") {
    return NextResponse.json({ error: "opening_batch_not_pending", message: "Only a pending opening batch can be rejected." }, { status: 409 });
  }
  if (batch.submittedBy && String(batch.submittedBy) === String(session.id)) {
    return NextResponse.json(
      { error: "maker_checker_required", message: "A different authorized user must review the submitted opening balance batch." },
      { status: 403 },
    );
  }
  const reason = String(body.reason || "").trim();
  if (!reason) return NextResponse.json({ error: "rejection_reason_required" }, { status: 400 });
  batch.status = "rejected";
  batch.rejectedBy = session.id as never;
  batch.rejectedAt = new Date();
  batch.rejectionReason = reason;
  batch.approvalHistory = [
    ...(batch.approvalHistory || []),
    { action: "rejected", by: session.id, byName: session.name, at: new Date(), note: reason },
  ] as never;
  batch.updatedBy = session.id as never;
  await batch.save();
  await recordTravelAudit({
    module: "opening_balances",
    entityType: "TravelOpeningBalance",
    entityId: String(batch._id),
    action: "reject",
    summary: `Rejected opening balance batch ${batch.batchNo}: ${reason}`,
    meta: { batchNo: batch.batchNo, reason },
    actorId: session.id,
    actorName: session.name,
  });
  return NextResponse.json({ data: batch.toObject() });
}
