import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireDelete, requireWrite } from "@/lib/rbac";
import { Expense } from "@/models";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireWrite();
  if (error || !session) return error!;
  const { id } = await ctx.params;
  await connectDB();
  const body = await req.json();
  const amt = Number(body.amount || 0);
  const paidAmt = body.paidAmount === undefined || body.paidAmount === "" ? amt : Number(body.paidAmount);
  const outAmt = Math.max(0, amt - paidAmt);
  const payStatus = paidAmt <= 0 ? "unpaid" : paidAmt + 0.001 >= amt ? "paid" : "partial";

  const updated = await Expense.findByIdAndUpdate(
    id,
    {
      category: body.category,
      title: body.title,
      ...(body.description !== undefined ? { description: String(body.description || "").trim() } : {}),
      amount: amt,
      paymentMethod: body.paymentMethod,
      note: body.note,
      expenseDate: body.expenseDate ? new Date(body.expenseDate) : undefined,
      costClass: body.costClass === "trip_direct" ? "trip_direct" : body.costClass === "operating" ? "operating" : undefined,
      paidAmount: paidAmt,
      outstandingAmount: outAmt,
      paymentStatus: payStatus,
      referenceNo: body.referenceNo,
      packageRef: body.packageRef,
      passengerRef: body.passengerRef,
      recurring: body.recurring,
    },
    { new: true },
  );
  if (!updated) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ data: updated });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireDelete();
  if (error || !session) return error!;
  const { id } = await ctx.params;
  await connectDB();
  const deleted = await Expense.findByIdAndDelete(id);
  if (!deleted) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
