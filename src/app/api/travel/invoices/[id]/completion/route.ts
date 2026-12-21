import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelCompletionRecord } from "@/models/travel";
import { confirmInvoiceCompletion } from "@/lib/travel/completion-service";
import { syncCommissionsForInvoice } from "@/lib/travel/commission-service";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:invoices.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;
  const record = await TravelCompletionRecord.findOne({ invoiceId: id }).lean();
  return NextResponse.json({ data: record });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const completionDate = String(body.completionDate || "").trim();
  if (!completionDate) return NextResponse.json({ error: "completion_date_required" }, { status: 400 });
  try {
    const result = await confirmInvoiceCompletion({
      invoiceId: id,
      completionDate,
      evidenceReference: body.evidenceReference ? String(body.evidenceReference) : undefined,
      note: body.note ? String(body.note) : undefined,
      actorId: session.id,
      actorName: session.name,
    });
    try {
      await syncCommissionsForInvoice(id);
    } catch (syncErr) {
      console.error("completion commission sync failed", syncErr);
    }
    return NextResponse.json({ data: result }, { status: result.deduplicated ? 200 : 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "completion_failed" }, { status: 400 });
  }
}
