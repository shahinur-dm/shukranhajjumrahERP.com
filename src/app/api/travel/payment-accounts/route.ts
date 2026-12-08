import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { listPaymentAccounts } from "@/lib/travel/payment-accounts";
import { hasTravelPermission } from "@/lib/travel/rbac";
import { requireSession } from "@/lib/rbac";
import { AccountLedgerEntry } from "@/models";
import mongoose from "mongoose";

export async function GET(req: NextRequest) {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  const allowed =
    hasTravelPermission(session.role, "travel:payments.record") ||
    hasTravelPermission(session.role, "travel:finance.manage") ||
    hasTravelPermission(session.role, "travel:finance.view") ||
    hasTravelPermission(session.role, "travel:invoices.create");
  if (!allowed) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  await connectDB();
  const accounts = await listPaymentAccounts();
  const canManage = hasTravelPermission(session.role, "travel:finance.manage");
  const accountId = req.nextUrl.searchParams.get("accountId") || "";
  if (accountId && mongoose.isValidObjectId(accountId)) {
    const ledger = await AccountLedgerEntry.find({ accountId })
      .sort({ entryDate: -1, createdAt: -1 })
      .limit(20)
      .select("direction amount balanceAfter sourceType sourceNo transactionRef referenceNo note entryDate")
      .lean();
    return NextResponse.json({ ...accounts, canManage, ledger });
  }
  return NextResponse.json({ ...accounts, canManage });
}
