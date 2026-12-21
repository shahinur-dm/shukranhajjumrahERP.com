import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { postOfficeExpenses } from "@/lib/travel/hr-expense-accounting";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { TravelExpensePosting } from "@/models/travel";
import { normalizeTravelPaymentMethod } from "@/lib/travel/payment-methods";

export async function GET() {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const rows = await TravelExpensePosting.find({}).sort({ postingDate: -1, createdAt: -1 }).limit(500).lean();
  return NextResponse.json({ data: rows });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const body = await req.json().catch(() => ({}));
  try {
    const result = await postOfficeExpenses({
      sourceModel: body.sourceModel === "Expense" || body.sourceModel === "TravelExpense" ? body.sourceModel : "both",
      sourceIds: Array.isArray(body.sourceIds) ? body.sourceIds.map(String) : undefined,
      fromDate: body.fromDate ? String(body.fromDate) : undefined,
      toDate: body.toDate ? String(body.toDate) : undefined,
      method: body.method ? normalizeTravelPaymentMethod(body.method) : undefined,
      bankAccountId: body.bankAccountId ? String(body.bankAccountId) : undefined,
      paymentAccounts: body.paymentAccounts && typeof body.paymentAccounts === "object"
        ? Object.fromEntries(Object.entries(body.paymentAccounts).map(([method, accountId]) => [normalizeTravelPaymentMethod(method), String(accountId || "")]).filter(([, accountId]) => Boolean(accountId)))
        : undefined,
      approvalReference: String(body.approvalReference || ""),
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: result }, { status: result.deduplicated ? 200 : 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
