import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  approveTravelInvoiceAtomic,
  rejectOrCancelTravelInvoiceAtomic,
  submitTravelInvoiceForApprovalAtomic,
} from "@/lib/travel/invoice-approval";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "").trim();

  const perm = action === "submit" ? "travel:invoices.create" : "travel:finance.manage";
  const { session, error } = await requireTravelPermission(perm);
  if (error || !session) return error!;
  await connectDB();

  try {
    if (action === "submit") {
      const res = await submitTravelInvoiceForApprovalAtomic({
        invoiceId: id,
        actorId: session.id,
        actorName: session.name,
      });
      return NextResponse.json({ data: res.invoice, deduplicated: res.deduplicated });
    }
    if (action === "approve") {
      const res = await approveTravelInvoiceAtomic({
        invoiceId: id,
        actorId: session.id,
        actorName: session.name,
        commissionOverride:
          body.commissionOverride && body.commissionOverride.amount !== undefined
            ? {
                amount: Number(body.commissionOverride.amount),
                reason: String(body.commissionOverride.reason || ""),
              }
            : undefined,
      });
      return NextResponse.json({ data: res.invoice, deduplicated: res.deduplicated });
    }
    if (action === "reject" || action === "cancel") {
      const inv = await rejectOrCancelTravelInvoiceAtomic({
        invoiceId: id,
        action,
        reason: String(body.reason || ""),
        actorId: session.id,
        actorName: session.name,
      });
      return NextResponse.json({ data: inv });
    }
    return NextResponse.json({ error: "invalid_action", message: "Use submit, approve, reject, or cancel." }, { status: 400 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "approval_failed";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
