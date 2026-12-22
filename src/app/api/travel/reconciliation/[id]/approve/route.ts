import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelReconciliation } from "@/models/accounting";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const record = await TravelReconciliation.findById(id);
  if (!record) return NextResponse.json({ error: "reconciliation_not_found" }, { status: 404 });
  if (record.status === "approved") return NextResponse.json({ data: record.toObject(), deduplicated: true });
  if (record.status !== "pending_approval") {
    return NextResponse.json({ error: "reconciliation_not_pending", message: "Submit the reconciliation snapshot before approval." }, { status: 409 });
  }
  if (record.submittedBy && String(record.submittedBy) === String(session.id)) {
    return NextResponse.json(
      { error: "maker_checker_required", message: "A different authorized user must approve the reconciliation." },
      { status: 403 },
    );
  }
  const approvalReference = String(body.approvalReference || "").trim();
  if (!approvalReference) return NextResponse.json({ error: "approval_reference_required" }, { status: 400 });
  if (Math.abs(Number(record.difference || 0)) > 0.01 && !String(record.explanation || "").trim()) {
    return NextResponse.json({ error: "reconciliation_explanation_required" }, { status: 400 });
  }
  record.status = "approved";
  record.approvalReference = approvalReference;
  record.approvedBy = session.id as never;
  record.approvedAt = new Date();
  record.approvalHistory = [
    ...(record.approvalHistory || []),
    { action: "approved", by: session.id, byName: session.name, at: new Date(), reference: approvalReference, note: String(body.note || "Reconciliation snapshot approved.") },
  ] as never;
  record.updatedBy = session.id as never;
  await record.save();
  await recordTravelAudit({
    module: "reconciliation",
    entityType: "TravelReconciliation",
    entityId: String(record._id),
    action: "approve",
    summary: `Approved reconciliation ${record.reconciliationNo} with difference ${record.difference}`,
    meta: { reconciliationNo: record.reconciliationNo, approvalReference, difference: record.difference },
    actorId: session.id,
    actorName: session.name,
  });
  return NextResponse.json({ data: record.toObject() });
}
