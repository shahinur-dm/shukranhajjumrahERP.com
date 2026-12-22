import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { computeAccountingReadiness } from "@/lib/travel/accounting-readiness";
import { AccountingReadinessPackage } from "@/models/accounting-readiness";

type StoredDecision = "pending" | "approved" | "rejected";

type StoredPackageItem = {
  key: string;
  title?: string;
  currentStatus?: string;
  actualResult?: string;
  difference?: number;
  decision?: StoredDecision | string;
  decidedBy?: unknown;
  decidedByName?: string;
  decidedAt?: Date | string | null;
  decisionNote?: string;
  decisionHistory?: unknown[];
  decisionSnapshot?: {
    currentStatus?: string;
    difference?: number;
    actualResult?: string;
  } | null;
  decisionStale?: boolean;
  [key: string]: unknown;
};

type StoredPackage = {
  _id?: unknown;
  key?: string;
  status?: string;
  generatedBy?: unknown;
  generatedByName?: string;
  generatedAt?: Date | string | null;
  items?: StoredPackageItem[];
  approvalHistory?: unknown[];
  [key: string]: unknown;
};

function derivePackageStatus(
  items: Array<{ decision?: string; decisionStale?: boolean }>,
): "pending" | "partially_approved" | "approved" | "rejected" {
  if (!items.length) return "pending";
  const effective = (decision: string) =>
    items.filter((item) => item.decision === decision && !item.decisionStale).length;
  const approved = effective("approved");
  const rejected = effective("rejected");
  if (approved === items.length) return "approved";
  if (rejected === items.length) return "rejected";
  if (approved + rejected > 0) return "partially_approved";
  return "pending";
}

export async function GET() {
  const { session, error } = await requireTravelPermission("travel:finance.view");
  if (error || !session) return error!;
  try {
    await connectDB();
    const [readiness, latestPackage] = await Promise.all([
      computeAccountingReadiness(),
      AccountingReadinessPackage.findOne({ key: "default" }).lean(),
    ]);
    return NextResponse.json({
      data: {
        readiness,
        package: latestPackage || null,
        canManage: hasTravelPermission(session.role, "travel:finance.manage"),
      },
    });
  } catch (err) {
    console.error("accounting_readiness_get_failed", err);
    return NextResponse.json(
      {
        error: "readiness_unavailable",
        message: "The accounting readiness data could not be computed from the current database.",
      },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || "refresh");
  if (action !== "refresh") {
    return NextResponse.json(
      { error: "invalid_action", message: "Only the refresh action is supported for the read-only approval package." },
      { status: 400 },
    );
  }

  try {
    const [computed, existingRaw] = await Promise.all([
      computeAccountingReadiness(),
      AccountingReadinessPackage.findOne({ key: "default" }).lean(),
    ]);
    const existing = existingRaw as unknown as StoredPackage | null;
    const priorItems = new Map((existing?.items || []).map((item) => [item.key, item]));
    const now = new Date();
    let preservedDecisions = 0;
    let staleDecisions = 0;

    const items = computed.items.map((item) => {
      const prior = priorItems.get(item.key);
      if (!prior || !prior.decision || prior.decision === "pending") {
        return {
          ...item,
          decision: "pending" as const,
          decidedBy: null,
          decidedByName: "",
          decidedAt: null,
          decisionNote: "",
          decisionHistory: prior?.decisionHistory || [],
          decisionSnapshot: prior?.decisionSnapshot || null,
          decisionStale: false,
          lastComputedAt: now,
        };
      }

      preservedDecisions += 1;
      const snapshot = prior.decisionSnapshot || null;
      const snapshotChanged = Boolean(
        snapshot &&
          (String(snapshot.currentStatus || "") !== item.currentStatus ||
            Number(snapshot.difference || 0) !== Number(item.difference) ||
            String(snapshot.actualResult || "") !== item.actualResult),
      );
      // If the previous approver becomes the current package generator, treat the
      // preserved approval as stale so independent approval remains meaningful.
      const decidedByCurrentGenerator = Boolean(
        prior.decidedBy && String(prior.decidedBy) === String(session.id),
      );
      const decisionStale = snapshotChanged || decidedByCurrentGenerator;
      if (decisionStale) staleDecisions += 1;

      return {
        ...item,
        decision: prior.decision,
        decidedBy: prior.decidedBy || null,
        decidedByName: prior.decidedByName || "",
        decidedAt: prior.decidedAt || null,
        decisionNote: prior.decisionNote || "",
        decisionHistory: prior.decisionHistory || [],
        decisionSnapshot: snapshot,
        decisionStale,
        lastComputedAt: now,
      };
    });

    const status = derivePackageStatus(items);
    const saved = await AccountingReadinessPackage.findOneAndUpdate(
      { key: "default" },
      {
        $set: {
          key: "default",
          title: "Travel Accounting Financial Approval Package",
          status,
          generatedBy: session.id,
          generatedByName: session.name,
          generatedAt: now,
          items,
          summary: computed.summary,
          activationReady: computed.activation.ready,
          blockerCount: computed.activation.blockerCount,
          policyGapCount: computed.activation.policyGaps.length,
          updatedBy: session.id,
        },
        $setOnInsert: { createdBy: session.id },
      },
      { upsert: true, new: true, runValidators: true },
    ).lean();

    await recordTravelAudit({
      module: "accounting",
      entityType: "AccountingReadinessPackage",
      entityId: "default",
      action: "refresh_approval_package",
      summary: `Refreshed accounting readiness approval package: ${items.length} item(s), ${computed.activation.blockerCount} blocker(s), package status ${status}`,
      meta: {
        itemCount: items.length,
        blockerCount: computed.activation.blockerCount,
        policyGapCount: computed.activation.policyGaps.length,
        activationReady: computed.activation.ready,
        packageStatus: status,
        preservedDecisions,
        staleDecisions,
        generatedAt: now.toISOString(),
        blockerKeys: computed.activation.blockers.map((blocker) => blocker.key),
      },
      actorId: session.id,
      actorName: session.name,
    });

    return NextResponse.json({
      data: {
        package: saved,
        readiness: computed,
        preservedDecisions,
        staleDecisions,
      },
    });
  } catch (err) {
    console.error("accounting_readiness_refresh_failed", err);
    return NextResponse.json(
      {
        error: "readiness_refresh_failed",
        message: "The approval package could not be refreshed. No financial records were changed.",
      },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const itemKey = String(body.itemKey || body.key || "").trim();
  if (!itemKey) {
    return NextResponse.json({ error: "item_key_required", message: "Provide the package item key." }, { status: 400 });
  }
  const rawDecision = String(body.decision || "").toLowerCase();
  const rawAction = String(body.action || "").toLowerCase();
  const decision = ["approved", "approve"].includes(rawDecision) || rawAction === "approve"
    ? "approved"
    : ["rejected", "reject"].includes(rawDecision) || rawAction === "reject"
      ? "rejected"
      : "";
  if (!decision) {
    return NextResponse.json(
      { error: "invalid_decision", message: "Decision must be approved or rejected." },
      { status: 400 },
    );
  }
  const note = String(body.note || body.decisionNote || "").trim().slice(0, 1000);

  try {
    const existingRaw = await AccountingReadinessPackage.findOne({ key: "default" }).lean();
    if (!existingRaw) {
      return NextResponse.json(
        { error: "package_not_found", message: "Generate the approval package before deciding items." },
        { status: 404 },
      );
    }
    const existing = existingRaw as unknown as StoredPackage;
    if (existing.generatedBy && String(existing.generatedBy) === String(session.id)) {
      return NextResponse.json(
        {
          error: "maker_checker_required",
          message: "A different authorized user from the package generator must approve or reject package items.",
        },
        { status: 403 },
      );
    }
    const item = (existing.items || []).find((row) => row.key === itemKey);
    if (!item) {
      return NextResponse.json(
        { error: "package_item_not_found", message: "The package item does not exist in the current package." },
        { status: 404 },
      );
    }
    const currentDecision = String(item.decision || "pending");
    if (currentDecision !== "pending") {
      const itemStale = Boolean(item.decisionStale);
      if (currentDecision === decision && !itemStale) {
        return NextResponse.json(
          {
            error: "already_decided",
            message: "This package item already has that decision. Refresh the package or use a different decision with a re-decision note.",
          },
          { status: 409 },
        );
      }
      if (item.decidedBy && String(item.decidedBy) === String(session.id)) {
        return NextResponse.json(
          {
            error: "redecision_requires_different_user",
            message: "A decided item may only be re-decided by a different authorized user with a note.",
          },
          { status: 403 },
        );
      }
      if (!note) {
        return NextResponse.json(
          {
            error: "decision_note_required",
            message: "A re-decision requires an explicit note explaining the change.",
          },
          { status: 400 },
        );
      }
    }

    const now = new Date();
    const historyEntry = {
      decision,
      previousDecision: currentDecision,
      decidedBy: session.id,
      decidedByName: session.name,
      decidedAt: now.toISOString(),
      note: note || `Decision recorded: ${decision}`,
    };
    const snapshot = {
      currentStatus: String(item.currentStatus || ""),
      difference: Number(item.difference || 0),
      actualResult: String(item.actualResult || ""),
    };
    const updated = await AccountingReadinessPackage.findOneAndUpdate(
      { key: "default", "items.key": itemKey },
      {
        $set: {
          "items.$.decision": decision,
          "items.$.decidedBy": session.id,
          "items.$.decidedByName": session.name,
          "items.$.decidedAt": now,
          "items.$.decisionNote": note,
          "items.$.decisionStale": false,
          "items.$.decisionSnapshot": snapshot,
          updatedBy: session.id,
        },
        $push: {
          "items.$.decisionHistory": historyEntry,
          approvalHistory: historyEntry,
        },
      },
      { new: true, runValidators: true },
    );
    if (!updated) {
      return NextResponse.json(
        { error: "package_item_not_found", message: "The package item no longer exists." },
        { status: 404 },
      );
    }

    const nextStatus = derivePackageStatus((updated.items || []) as unknown as StoredPackageItem[]);
    let finalPackage = updated;
    if (nextStatus !== updated.status) {
      const statusUpdated = await AccountingReadinessPackage.findOneAndUpdate(
        { key: "default" },
        { $set: { status: nextStatus, updatedBy: session.id } },
        { new: true },
      );
      if (statusUpdated) finalPackage = statusUpdated;
    }

    await recordTravelAudit({
      module: "accounting",
      entityType: "AccountingReadinessPackage",
      entityId: "default",
      action: currentDecision === "pending" ? `${decision === "approved" ? "approve" : "reject"}_readiness_item` : "redecide_readiness_item",
      summary: `${decision === "approved" ? "Approved" : "Rejected"} accounting readiness item ${itemKey}`,
      meta: {
        itemKey,
        decision,
        previousDecision: currentDecision,
        note,
        packageStatus: finalPackage.status || nextStatus,
        packageItemTitle: String(item.title || ""),
      },
      actorId: session.id,
      actorName: session.name,
    });

    return NextResponse.json({ data: finalPackage });
  } catch (err) {
    console.error("accounting_readiness_decision_failed", err);
    return NextResponse.json(
      {
        error: "readiness_decision_failed",
        message: "The decision could not be recorded. No financial records were changed.",
      },
      { status: 500 },
    );
  }
}
