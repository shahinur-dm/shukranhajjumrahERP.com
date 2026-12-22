import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { computeReconciliation } from "@/lib/travel/reconciliation";
import { dhakaPeriodKey } from "@/lib/travel/period-lock";
import { TravelReconciliation } from "@/models/accounting";

function dayKeyDhaka(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function dateRange(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const fromKey = sp.get("from") || `${dhakaPeriodKey()}-01`;
  const toKey = sp.get("to") || dayKeyDhaka();
  const from = new Date(`${fromKey}T00:00:00+06:00`);
  const to = new Date(`${toKey}T23:59:59.999+06:00`);
  return { from, to, fromKey, toKey, valid: /^\d{4}-\d{2}-\d{2}$/.test(fromKey) && /^\d{4}-\d{2}-\d{2}$/.test(toKey) && from.getTime() <= to.getTime() };
}

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const range = dateRange(req);
  if (!range.valid) return NextResponse.json({ error: "invalid_date_range", message: "Use YYYY-MM-DD dates." }, { status: 400 });
  const [computed, records] = await Promise.all([
    computeReconciliation(range.from, range.to),
    TravelReconciliation.find({}).sort({ createdAt: -1 }).limit(100).lean(),
  ]);
  return NextResponse.json({ data: { ...computed, records } });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const body = await req.json().catch(() => ({}));
  const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey) : "";
  if (idempotencyKey) {
    const existing = await TravelReconciliation.findOne({ idempotencyKey }).lean();
    if (existing) return NextResponse.json({ data: existing, deduplicated: true });
  }
  const ledgerAccountId = String(body.ledgerAccountId || "").trim();
  if (!ledgerAccountId) return NextResponse.json({ error: "ledger_account_required", message: "Select the ledger account group to reconcile." }, { status: 400 });
  const from = body.from ? new Date(`${String(body.from)}T00:00:00+06:00`) : new Date(`${dhakaPeriodKey()}-01T00:00:00+06:00`);
  const to = body.to ? new Date(`${String(body.to)}T23:59:59.999+06:00`) : new Date();
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from.getTime() > to.getTime()) {
    return NextResponse.json({ error: "invalid_date_range" }, { status: 400 });
  }
  const computed = await computeReconciliation(from, to);
  const group = computed.ledgerGroups.find((row) => row.ledgerAccountId === ledgerAccountId);
  if (!group) return NextResponse.json({ error: "reconciliation_ledger_not_mapped", message: "The selected ledger has no mapped wallet accounts." }, { status: 404 });
  const explanation = String(body.explanation || "").trim();
  const evidenceReference = String(body.evidenceReference || "").trim();
  if (Math.abs(group.difference) > 0.01 && !explanation) {
    return NextResponse.json({ error: "reconciliation_explanation_required", message: "Explain the unresolved difference and attach the supporting reference before submitting." }, { status: 400 });
  }
  if (!evidenceReference) {
    return NextResponse.json({ error: "reconciliation_evidence_required", message: "A supporting bank/cash statement or reconciliation reference is required." }, { status: 400 });
  }
  try {
    const created = await runInTransaction(async (txSession) => {
      const reconciliationNo = await nextTravelCode("travel_reconciliation_no", "SHU-REC", txSession);
      const accountIds = group.walletAccountIds;
      const [record] = await TravelReconciliation.create(
        [
          {
            reconciliationNo,
            accountId: accountIds[0],
            walletAccountIds: accountIds,
            sharedLedger: group.sharedLedger,
            ledgerAccountId: group.ledgerAccountId,
            asOfDate: to,
            periodKey: dhakaPeriodKey(from),
            walletOpening: group.walletOpening,
            walletPeriodNet: group.walletPeriodNet,
            walletClosing: group.walletClosing,
            glOpening: group.glOpening,
            glPeriodNet: group.glPeriodNet,
            glClosing: group.glClosing,
            difference: group.difference,
            openingDifference: group.openingDifference,
            periodDifference: group.periodDifference,
            status: "pending_approval",
            matches: [{ ledgerGroup: group, walletSummaries: computed.accounts.filter((account) => accountIds.includes(account.accountId)) }],
            unmatched: computed.unmatchedWalletEntries.filter((entry) => Boolean(entry) && (accountIds.includes(entry!.accountId) || entry!.mappedLedgerCode === group.ledgerCode)),
            duplicates: computed.duplicates.filter((entry) => accountIds.includes(entry.accountId)),
            explanation,
            evidenceReference,
            notes: String(body.notes || "").trim(),
            submittedBy: session.id,
            submittedAt: new Date(),
            approvalHistory: [{ action: "submitted", by: session.id, byName: session.name, at: new Date(), note: explanation || "Submitted reconciliation snapshot" }],
            idempotencyKey: idempotencyKey || undefined,
            createdBy: session.id,
            updatedBy: session.id,
          },
        ],
        txSession ? { session: txSession } : undefined,
      );
      await recordTravelAudit({
        module: "reconciliation",
        entityType: "TravelReconciliation",
        entityId: String(record._id),
        action: "submit_snapshot",
        summary: `Submitted reconciliation ${reconciliationNo} for ${group.ledgerCode} ${group.ledgerName}`,
        meta: { reconciliationNo, ledgerAccountId: group.ledgerAccountId, from: from.toISOString(), to: to.toISOString(), difference: group.difference },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });
      return record;
    });
    return NextResponse.json({ data: created }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "failed" }, { status: 400 });
  }
}
