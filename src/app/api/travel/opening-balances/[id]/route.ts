import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { dhakaPeriodKey } from "@/lib/travel/period-lock";
import { cleanOpeningDocuments, hydrateOpeningLines, openingTotals } from "@/lib/travel/opening-balances";
import { TravelOpeningBalance } from "@/models/accounting";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;
  const batch = await TravelOpeningBalance.findById(id).lean();
  if (!batch) return NextResponse.json({ error: "opening_batch_not_found" }, { status: 404 });
  return NextResponse.json({ data: batch });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const batch = await TravelOpeningBalance.findById(id);
  if (!batch) return NextResponse.json({ error: "opening_batch_not_found" }, { status: 404 });
  if (!["draft", "rejected"].includes(String(batch.status))) {
    return NextResponse.json({ error: "opening_batch_not_editable", message: "Only draft or rejected opening batches can be edited." }, { status: 409 });
  }
  const body = await req.json().catch(() => ({}));
  try {
    const rawLines = Array.isArray(body.lines) ? body.lines : batch.lines;
    const lines = await hydrateOpeningLines(rawLines);
    if (!lines.length) throw new Error("opening_lines_required");
    const sums = openingTotals(lines);
    const asOfDate = body.asOfDate ? new Date(body.asOfDate) : batch.asOfDate;
    if (Number.isNaN(asOfDate.getTime())) throw new Error("invalid_as_of_date");
    batch.name = String(body.name || batch.name || "").trim();
    if (!batch.name) throw new Error("opening_batch_name_required");
    batch.asOfDate = asOfDate;
    batch.periodKey = dhakaPeriodKey(asOfDate);
    batch.lines = lines as never;
    batch.totalDebit = sums.totalDebit;
    batch.totalCredit = sums.totalCredit;
    batch.difference = sums.difference;
    batch.notes = body.notes !== undefined ? String(body.notes || "").trim() : batch.notes;
    batch.evidenceReference = body.evidenceReference !== undefined ? String(body.evidenceReference || "").trim() : batch.evidenceReference;
    if (body.documents !== undefined) batch.documents = cleanOpeningDocuments(body.documents) as never;
    if (batch.status === "rejected") {
      batch.status = "draft";
      batch.rejectedBy = undefined;
      batch.rejectedAt = null;
      batch.rejectionReason = "";
    }
    batch.updatedBy = session.id;
    await batch.save();
    await recordTravelAudit({
      module: "opening_balances",
      entityType: "TravelOpeningBalance",
      entityId: String(batch._id),
      action: "update_draft",
      summary: `Updated opening balance draft ${batch.batchNo}`,
      meta: { batchNo: batch.batchNo, totalDebit: sums.totalDebit, totalCredit: sums.totalCredit, difference: sums.difference },
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: batch.toObject() });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "failed" }, { status: 400 });
  }
}
