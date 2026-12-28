import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireWrite } from "@/lib/rbac";
import { clearExpenseDemoData, seedExpenseDemoData } from "@/lib/expense-demo";
import { Expense, Payslip } from "@/models";

export async function POST(req: NextRequest) {
  const { session, error } = await requireWrite();
  if (error || !session) return error!;
  await connectDB();

  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");

  if (action === "seed_demo") {
    const result = await seedExpenseDemoData(session.id);
    return NextResponse.json({ ok: true, result });
  }

  if (action === "clear_demo") {
    const result = await clearExpenseDemoData();
    return NextResponse.json({ ok: true, result });
  }

  if (action === "mark_paid") {
    const id = String(body.id || "");
    const expense = await Expense.findById(id);
    if (!expense) return NextResponse.json({ error: "not_found" }, { status: 404 });
    expense.paidAmount = Number(expense.amount || 0);
    expense.outstandingAmount = 0;
    expense.paymentStatus = "paid";
    if (body.paymentMethod) expense.paymentMethod = body.paymentMethod;
    await expense.save();
    return NextResponse.json({ ok: true, data: expense });
  }

  if (action === "sync_paid_payslips") {
    const unsynced = await Payslip.find({
      status: "paid",
      $or: [{ expenseId: null }, { expenseId: { $exists: false } }],
    });
    let synced = 0;
    for (const slip of unsynced) {
      const exp = await Expense.create({
        category: "Salary",
        title: `Salary ${slip.employeeName || ""} ${slip.periodLabel || slip.periodKey || ""}`.trim(),
        amount: Number(slip.netPay || 0),
        paidAmount: Number(slip.netPay || 0),
        outstandingAmount: 0,
        paymentStatus: "paid",
        paymentMethod: slip.paymentMethod || "bank",
        costClass: "operating",
        referenceNo: slip.slipNo,
        note: `Payslip ${slip.slipNo}`,
        expenseDate: slip.paidAt || new Date(),
        createdBy: session.id,
      });
      slip.expenseId = exp._id;
      await slip.save();
      synced += 1;
    }
    return NextResponse.json({ ok: true, synced });
  }

  return NextResponse.json({ error: "unknown_action" }, { status: 400 });
}
