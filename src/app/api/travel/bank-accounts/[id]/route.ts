import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import {
  accountLedger,
  deactivateBankAccount,
  paymentErrorMessage,
  setOpeningBalance,
  updatePaymentAccount,
} from "@/lib/travel/payment-accounts";
import { requireSession } from "@/lib/rbac";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  const allowed =
    hasTravelPermission(session.role, "travel:finance.view") ||
    hasTravelPermission(session.role, "travel:finance.manage") ||
    hasTravelPermission(session.role, "travel:payments.record");
  if (!allowed) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  await connectDB();
  const { id } = await ctx.params;
  try {
    const data = await accountLedger(id);
    return NextResponse.json({
      ...data,
      canOpenSource: hasTravelPermission(session.role, "travel:invoices.view") || hasTravelPermission(session.role, "travel:finance.view"),
    });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();
  try {
    if (body.action === "update_account" || body.name !== undefined || body.accountNo !== undefined || body.nickname !== undefined || body.isActive === true) {
      const account = await updatePaymentAccount({
        accountId: id,
        name: body.name !== undefined ? String(body.name) : undefined,
        nickname: body.nickname !== undefined ? String(body.nickname) : undefined,
        accountNo: body.accountNo !== undefined ? String(body.accountNo) : undefined,
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : undefined,
        ledgerAccountId: body.ledgerAccountId !== undefined ? String(body.ledgerAccountId) : undefined,
        actorId: session.id,
        actorName: session.name,
      });
      return NextResponse.json({ data: account });
    }
    if (body.isActive === false) {
      const account = await deactivateBankAccount({ accountId: id, actorId: session.id, actorName: session.name });
      return NextResponse.json({ data: account });
    }
    const result = await setOpeningBalance({
      accountId: id,
      openingBalance: Number(body.openingBalance || 0),
      openingBalanceDate: String(body.openingBalanceDate || ""),
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: result });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
