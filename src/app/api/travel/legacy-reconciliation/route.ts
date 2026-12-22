import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { computeLegacyIssues } from "@/lib/travel/legacy-reconciliation";
import { TravelLegacyReconciliation } from "@/models/accounting";

export async function GET() {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const issues = await computeLegacyIssues();
  return NextResponse.json({ data: issues });
}

/** Submit a legacy issue with a selected treatment for independent approval. No financial write occurs here. */
export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const body = await req.json().catch(() => ({}));
  const issueKey = String(body.issueKey || "").trim();
  const treatment = String(body.treatment || "").trim();
  if (!issueKey || !treatment) return NextResponse.json({ error: "issue_and_treatment_required" }, { status: 400 });
  const issues = await computeLegacyIssues();
  const issue = issues.find((row) => row.issueKey === issueKey);
  if (!issue) return NextResponse.json({ error: "legacy_issue_not_found" }, { status: 404 });
  const allowed = (issue.proposedTreatments || []).map((row) => String(row.code));
  if (!allowed.includes(treatment)) {
    return NextResponse.json({ error: "invalid_treatment", message: `Allowed treatments: ${allowed.join(", ")}` }, { status: 400 });
  }
  const existing = await TravelLegacyReconciliation.findOne({ issueKey });
  if (existing && ["approved", "resolved"].includes(String(existing.status))) {
    return NextResponse.json({ error: "legacy_issue_already_resolved", message: "This issue is already resolved. Use the audit record or a verified reversal workflow." }, { status: 409 });
  }
  const agentClassifications = Array.isArray(body.agentClassifications) ? body.agentClassifications : undefined;
  if (issueKey === "agent-openings") {
    const issueAgents = issue.originalRecords as Array<{ agentId?: string }>;
    const allowedAgents = new Set(issueAgents.map((row) => String(row.agentId || "")));
    if (agentClassifications) {
      const seen = new Set<string>();
      for (const row of agentClassifications as Array<{ agentId?: string; type?: string }>) {
        const agentId = String(row.agentId || "");
        if (!allowedAgents.has(agentId)) return NextResponse.json({ error: "legacy_agent_not_in_issue" }, { status: 400 });
        if (seen.has(agentId)) return NextResponse.json({ error: "duplicate_agent_classification" }, { status: 400 });
        seen.add(agentId);
        if (!["agent_owes", "advance_held"].includes(String(row.type || ""))) return NextResponse.json({ error: "invalid_agent_classification" }, { status: 400 });
      }
      if (seen.size !== allowedAgents.size) return NextResponse.json({ error: "agent_classification_incomplete", message: "Classify every legacy agent before submitting." }, { status: 400 });
    }
  }
  if (issueKey === "medical-fees") {
    const issueTasks = issue.originalRecords as Array<{ medicalVendorId?: string | null }>;
    if (["vendor_direct_cost", "pass_through"].includes(treatment) && issueTasks.some((task) => !task.medicalVendorId)) {
      return NextResponse.json({ error: "medical_vendor_required", message: "One or more legacy medical tasks have no identified vendor. Use customer_revenue or resolve vendor mapping first." }, { status: 400 });
    }
  }
  const submission = {
    treatment,
    agentClassifications: agentClassifications || undefined,
    effectiveDate: body.effectiveDate || undefined,
    note: String(body.note || "").trim(),
  };
  const payload = {
    issueKey,
    issueType: issue.issueType,
    title: issue.title,
    status: "pending_approval",
    originalRecords: issue.originalRecords,
    proposedTreatments: issue.proposedTreatments,
    selectedTreatment: treatment,
    evidenceReference: String(body.evidenceReference || "").trim(),
    notes: String(body.notes || "").trim(),
    approvalReference: "",
    submittedBy: session.id,
    submittedAt: new Date(),
    actionSummary: { submission, amount: issue.amount, recordCount: issue.recordCount },
  };
  let doc;
  if (existing) {
    existing.set({
      ...payload,
      approvalHistory: [
        ...(existing.approvalHistory || []),
        { action: "submitted", by: session.id, byName: session.name, at: new Date(), treatment, note: String(body.note || "") },
      ],
      updatedBy: session.id,
      rejectedBy: undefined,
      rejectedAt: null,
      rejectionReason: "",
    });
    doc = await existing.save();
  } else {
    const [created] = await TravelLegacyReconciliation.create([{
      ...payload,
      approvalHistory: [{ action: "submitted", by: session.id, byName: session.name, at: new Date(), treatment, note: String(body.note || "") }],
      createdBy: session.id,
      updatedBy: session.id,
    }]);
    doc = created;
  }
  await recordTravelAudit({
    module: "legacy_reconciliation",
    entityType: "TravelLegacyReconciliation",
    entityId: String(doc._id),
    action: "submit",
    summary: `Submitted legacy reconciliation issue ${issueKey} with treatment ${treatment}`,
    meta: { issueKey, treatment, amount: issue.amount, recordCount: issue.recordCount },
    actorId: session.id,
    actorName: session.name,
  });
  return NextResponse.json({ data: doc.toObject() }, { status: existing ? 200 : 201 });
}
