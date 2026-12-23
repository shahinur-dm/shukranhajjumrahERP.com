import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { createBankAccount, listBankCashAccounts, paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { requireSession } from "@/lib/rbac";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";

function canReadAccounts(role: string) {
  return (
    hasTravelPermission(role, "travel:finance.view") ||
    hasTravelPermission(role, "travel:finance.manage") ||
    hasTravelPermission(role, "travel:payments.record")
  );
}

export async function GET() {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  if (!canReadAccounts(session.role)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  await connectDB();
  const data = await listBankCashAccounts();
  return NextResponse.json({
    ...data,
    canManage: hasTravelPermission(session.role, "travel:finance.manage"),
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const body = await req.json();
  try {
    const account = await createBankAccount({
      name: String(body.name || ""),
      nickname: String(body.nickname || ""),
      type: String(body.type || "bank"),
      accountNo: String(body.accountNo || ""),
      openingBalance: Number(body.openingBalance || 0),
      openingBalanceDate: String(body.openingBalanceDate || ""),
      ledgerAccountId: body.ledgerAccountId ? String(body.ledgerAccountId) : undefined,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: account }, { status: 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
