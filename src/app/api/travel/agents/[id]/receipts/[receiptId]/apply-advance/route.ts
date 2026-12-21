import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { applyAgentReceiptAdvance } from "@/lib/travel/receipt-service";
import { TravelReceipt } from "@/models/travel";

type Ctx = { params: Promise<{ id: string; receiptId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id, receiptId } = await ctx.params;
  const receipt = await TravelReceipt.findById(receiptId).select("agentId status").lean() as { agentId?: unknown; status?: string } | null;
  if (!receipt) return NextResponse.json({ error: "receipt_not_found" }, { status: 404 });
  if (String(receipt.agentId || "") !== id) return NextResponse.json({ error: "receipt_agent_mismatch" }, { status: 400 });
  if (receipt.status !== "posted") return NextResponse.json({ error: "receipt_reversed" }, { status: 400 });
  const body = await req.json();
  try {
    const result = await applyAgentReceiptAdvance({
      receiptId,
      allocations: Array.isArray(body.allocations) ? body.allocations : [],
      applicationDate: body.applicationDate,
      idempotencyKey: body.idempotencyKey,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: result }, { status: result.deduplicated ? 200 : 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
