import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { dhakaPeriodKey } from "@/lib/travel/period-lock";
import { cleanOpeningDocuments, hydrateOpeningLines, openingTotals } from "@/lib/travel/opening-balances";
import { LedgerAccount } from "@/models";
import { TravelOpeningBalance } from "@/models/accounting";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const sp = req.nextUrl.searchParams;
  const status = sp.get("status") || "";
  const filter: Record<string, unknown> = {};
  if (status) filter.status = status;
  const [batches, accounts] = await Promise.all([
    TravelOpeningBalance.find(filter).sort({ createdAt: -1 }).limit(100).lean(),
    LedgerAccount.find({}).sort({ code: 1 }).lean(),
  ]);
  return NextResponse.json({
    data: batches,
    currentAccounts: accounts.map((account) => ({
      _id: String(account._id),
      code: account.code,
      name: account.name,
      type: account.type,
      openingBalance: Number(account.openingBalance || 0),
      openingBalanceDate: account.openingBalanceDate || null,
      isActive: account.isActive !== false,
    })),
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const body = await req.json().catch(() => ({}));
  const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey) : "";
  if (idempotencyKey) {
    const existing = await TravelOpeningBalance.findOne({ idempotencyKey }).lean();
    if (existing) return NextResponse.json({ data: existing, deduplicated: true });
  }
  try {
    const created = await runInTransaction(async (txSession) => {
      const name = String(body.name || "").trim();
      if (!name) throw new Error("opening_batch_name_required");
      const asOfDate = body.asOfDate ? new Date(body.asOfDate) : new Date();
      if (Number.isNaN(asOfDate.getTime())) throw new Error("invalid_as_of_date");
      let rawLines = Array.isArray(body.lines) ? body.lines : null;
      if (!rawLines) {
        const accounts = await LedgerAccount.find({}).sort({ code: 1 }).lean() as Array<{
          _id: unknown; openingBalance?: number;
        }>;
        rawLines = accounts
          .filter((account) => Math.abs(Number(account.openingBalance || 0)) > 0.005)
          .map((account) => {
            const opening = Number(account.openingBalance || 0);
            return opening >= 0
              ? { accountId: account._id, debit: opening, credit: 0 }
              : { accountId: account._id, debit: 0, credit: Math.abs(opening) };
          });
      }
      const lines = await hydrateOpeningLines(rawLines);
      if (!lines.length) throw new Error("opening_lines_required");
      const sums = openingTotals(lines);
      const batchNo = await nextTravelCode("travel_opening_balance_no", "SHU-OB", txSession);
      const existingVersions = await TravelOpeningBalance.countDocuments({ name }).session(txSession || null);
      const [created] = await TravelOpeningBalance.create(
        [
          {
            batchNo,
            name,
            asOfDate,
            periodKey: dhakaPeriodKey(asOfDate),
            status: "draft",
            version: existingVersions + 1,
            lines,
            ...sums,
            notes: String(body.notes || "").trim(),
            evidenceReference: String(body.evidenceReference || "").trim(),
            documents: cleanOpeningDocuments(body.documents),
            idempotencyKey: idempotencyKey || undefined,
            createdBy: session.id,
            updatedBy: session.id,
          },
        ],
        txSession ? { session: txSession } : undefined,
      );
      await recordTravelAudit({
        module: "opening_balances",
        entityType: "TravelOpeningBalance",
        entityId: String(created._id),
        action: "create_draft",
        summary: `Created opening balance draft ${batchNo} (${name}) with debit ${sums.totalDebit} and credit ${sums.totalCredit}`,
        meta: { batchNo, name, asOfDate, ...sums, lineCount: lines.length },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });
      return created;
    });
    return NextResponse.json({ data: created }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "failed" }, { status: 400 });
  }
}
