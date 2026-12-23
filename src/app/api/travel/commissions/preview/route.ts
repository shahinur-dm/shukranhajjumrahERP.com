import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { previewCommission } from "@/lib/travel/commission-rules";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { requireTravelPermission } from "@/lib/travel/rbac";

export async function POST(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:invoices.view");
  if (error) return error;
  await connectDB();
  const body = await req.json();
  try {
    const preview = await previewCommission({
      clientType: body.clientType,
      agentId: body.agentId,
      service: String(body.service || "other"),
      packageId: body.packageId,
      packageName: body.packageName,
      grossSelling: Number(body.grossSelling || 0),
      discount: Number(body.discount || 0),
      tax: Number(body.tax || 0),
      serviceLineAmount: body.serviceLineAmount !== undefined ? Number(body.serviceLineAmount) : undefined,
      overrideAmount: body.overrideAmount !== undefined && body.overrideAmount !== "" ? Number(body.overrideAmount) : undefined,
      overrideReason: body.overrideReason,
    });
    return NextResponse.json({ data: preview });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
