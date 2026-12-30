import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { readSession } from "@/lib/auth";
import { requireWrite } from "@/lib/rbac";
import { Expense, Payslip } from "@/models";

export async function GET(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await connectDB();

  const { searchParams } = new URL(req.url);
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const q = searchParams.get("q")?.trim();
  const costClass = searchParams.get("costClass");
  const category = searchParams.get("category")?.trim();
  const paymentStatus = searchParams.get("paymentStatus")?.trim();

  const filter: Record<string, unknown> = {};
  if (costClass === "operating" || costClass === "trip_direct") filter.costClass = costClass;
  if (category && category !== "all") filter.category = category;
  if (paymentStatus && ["paid", "partial", "unpaid"].includes(paymentStatus)) {
    filter.paymentStatus = paymentStatus;
  }
  if (from || to) {
    filter.expenseDate = {};
    if (from) (filter.expenseDate as Record<string, Date>).$gte = new Date(from);
    if (to) {
      const end = new Date(to);
      end.setHours(23, 59, 59, 999);
      (filter.expenseDate as Record<string, Date>).$lte = end;
    }
  }
  if (q) {
    filter.$or = [
      { category: new RegExp(q, "i") },
      { title: new RegExp(q, "i") },
      { description: new RegExp(q, "i") },
      { note: new RegExp(q, "i") },
      { referenceNo: new RegExp(q, "i") },
      { packageRef: new RegExp(q, "i") },
    ];
  }

  const [data, allDocs, paidSlipsCount, paidSlipsWithoutExpense] = await Promise.all([
    Expense.find(filter).sort({ expenseDate: -1, createdAt: -1 }).limit(300).lean(),
    Expense.find({}).select("category amount paidAmount outstandingAmount paymentStatus costClass recurring isDemoData demoSeedTag").lean(),
    Payslip.countDocuments({ status: "paid" }),
    Payslip.countDocuments({ status: "paid", $or: [{ expenseId: null }, { expenseId: { $exists: false } }] }),
  ]);

  let total = 0;
  let operatingTotal = 0;
  let tripDirectTotal = 0;
  let payrollTotal = 0;
  let unpaidTotal = 0;
  const byCategory: Record<string, number> = {};
  const categoryList = new Set<string>();

  for (const e of data) {
    const amt = Number(e.amount || 0);
    const paidAmt = e.paidAmount !== undefined ? Number(e.paidAmount || 0) : amt;
    const outAmt = e.outstandingAmount !== undefined ? Number(e.outstandingAmount || 0) : Math.max(0, amt - paidAmt);
    total += amt;
    if (String(e.costClass || "operating") === "trip_direct") tripDirectTotal += amt;
    else operatingTotal += amt;
    if (String(e.category || "").toLowerCase().includes("salary")) payrollTotal += amt;
    if (e.paymentStatus === "unpaid" || e.paymentStatus === "partial" || outAmt > 0) unpaidTotal += outAmt;
  }

  let hasDemoData = false;
  for (const e of allDocs) {
    const cat = String(e.category || "Others");
    categoryList.add(cat);
    byCategory[cat] = (byCategory[cat] || 0) + Number(e.amount || 0);
    if ((e as { isDemoData?: boolean; demoSeedTag?: string }).isDemoData || (e as { demoSeedTag?: string }).demoSeedTag) {
      hasDemoData = true;
    }
  }

  return NextResponse.json({
    data,
    total,
    summary: {
      count: data.length,
      total,
      operatingTotal,
      tripDirectTotal,
      payrollTotal,
      unpaidTotal,
      paidSlipsCount,
      unsyncedSlipsCount: paidSlipsWithoutExpense,
      hasDemoData,
      categories: Array.from(categoryList).sort(),
      byCategory: Object.entries(byCategory)
        .map(([name, amount]) => ({ name, amount }))
        .sort((a, b) => b.amount - a.amount),
    },
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireWrite();
  if (error || !session) return error!;
  await connectDB();
  const body = await req.json();
  const amt = Number(body.amount || 0);
  const paidAmt = body.paidAmount === undefined || body.paidAmount === "" ? amt : Number(body.paidAmount);
  const outAmt = Math.max(0, amt - paidAmt);
  const payStatus = paidAmt <= 0 ? "unpaid" : paidAmt + 0.001 >= amt ? "paid" : "partial";

  const expense = await Expense.create({
    category: body.category,
    title: body.title,
    description: String(body.description || "").trim(),
    amount: amt,
    locationId: body.locationId || undefined,
    paymentMethod: body.paymentMethod || "cash",
    note: body.note,
    expenseDate: body.expenseDate ? new Date(body.expenseDate) : new Date(),
    costClass: body.costClass === "trip_direct" ? "trip_direct" : "operating",
    paidAmount: paidAmt,
    outstandingAmount: outAmt,
    paymentStatus: payStatus,
    referenceNo: String(body.referenceNo || ""),
    packageRef: String(body.packageRef || ""),
    passengerRef: String(body.passengerRef || ""),
    recurring: ["daily", "weekly", "monthly", "yearly"].includes(body.recurring) ? body.recurring : "none",
    createdBy: session.id,
  });
  return NextResponse.json({ data: expense }, { status: 201 });
}
