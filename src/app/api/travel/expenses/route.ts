import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { normalizeTravelPaymentMethod } from "@/lib/travel/payment-methods";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelExpense } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();

  const sp = req.nextUrl.searchParams;
  const from = sp.get("from");
  const to = sp.get("to");
  const costClass = sp.get("costClass");
  const filter: Record<string, unknown> = { isVoided: false };
  if (costClass === "operating" || costClass === "trip_direct") filter.costClass = costClass;
  if (from || to) {
    const range: Record<string, Date> = {};
    if (from) range.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) range.$lte = new Date(`${to}T23:59:59.999Z`);
    filter.expenseDate = range;
  }

  const rows = await TravelExpense.find(filter).sort({ expenseDate: -1, createdAt: -1 }).lean();
  return NextResponse.json({ data: rows });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  const title = String(body.title || "").trim();
  const amount = roundMoney(body.amount || 0);
  if (!title || amount <= 0) {
    return NextResponse.json({ error: "validation_error", message: "Expense title and positive amount are required." }, { status: 400 });
  }

  if (body.idempotencyKey) {
    const existing = await TravelExpense.findOne({ idempotencyKey: String(body.idempotencyKey) }).lean();
    if (existing) return NextResponse.json({ data: existing, deduplicated: true });
  }

  const expenseNo = await nextTravelCode("travel_expense_no", "SHU-EXP");
  const created = await TravelExpense.create({
    expenseNo,
    category: String(body.category || "Office & Admin").trim(),
    title,
    amount,
    method: normalizeTravelPaymentMethod(body.method),
    referenceNo: String(body.referenceNo || "").trim(),
    expenseDate: body.expenseDate ? new Date(body.expenseDate) : new Date(),
    note: String(body.note || "").trim(),
    costClass: body.costClass === "trip_direct" ? "trip_direct" : "operating",
    idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
    createdBy: session.id,
  });

  await recordTravelAudit({
    module: "expenses",
    entityType: "TravelExpense",
    entityId: String(created._id),
    action: "create",
    summary: `Recorded operating expense ${expenseNo}: ${title} (${amount} BDT)`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: created }, { status: 201 });
}
