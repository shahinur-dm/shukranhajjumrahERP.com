import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelLegacyReconciliation } from "@/models/accounting";

type Ctx = { params: Promise<{ issueKey: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { issueKey: rawIssueKey } = await ctx.params;
  const issueKey = decodeURIComponent(rawIssueKey || "");
  const body = await req.json().catch(() => ({}));
  const reason = String(body.reason || "").trim();
  if (!reason) return NextResponse.json({ error: "rejection_reason_required" }, { status: 400 });
  const doc = await TravelLegacyReconciliation.findOne({ issueKey });
  if (!doc) return NextResponse.json({ error: "legacy_issue_not_found" }, { status: 404 });
  if (doc.status !== "pending_approval") {
    return NextResponse.json({ error: "legacy_issue_not_pending" }, { status: 409 });
  }
  if (doc.submittedBy && String(doc.submittedBy) === String(session.id)) {
    return NextResponse.json({ error: "maker_checker_required", message: "A different authorized user must review the submitted legacy issue." }, { status: 403 });
  }
  doc.status = "rejected";
  doc.rejectedBy = session.id as never;
  doc.rejectedAt = new Date();
  doc.rejectionReason = reason;
  doc.approvalHistory = [
    ...(doc.approvalHistory || []),
    { action: "rejected", by: session.id, byName: session.name, at: new Date(), note: reason },
  ] as never;
  doc.updatedBy = session.id as never;
  await doc.save();
  await recordTravelAudit({
    module: "legacy_reconciliation",
    entityType: "TravelLegacyReconciliation",
    entityId: String(doc._id),
    action: "reject",
    summary: `Rejected legacy issue ${issueKey}: ${reason}`,
    meta: { issueKey, reason },
    actorId: session.id,
    actorName: session.name,
  });
  return NextResponse.json({ data: doc.toObject() });
}
