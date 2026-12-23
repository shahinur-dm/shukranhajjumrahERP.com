import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { listVendorRates, lookupVendorRate, replaceVendorRates, type VendorRateDraft } from "@/lib/travel/vendor-rates";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:vendors.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;
  const service = req.nextUrl.searchParams.get("service") || "";
  if (service) {
    const looked = await lookupVendorRate({
      vendorId: id,
      service,
      basisAmount: Number(req.nextUrl.searchParams.get("basisAmount") || 0),
    });
    return NextResponse.json({ data: looked });
  }
  return NextResponse.json({ data: await listVendorRates(id) });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:vendors.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();
  try {
    const rates = await replaceVendorRates({
      vendorId: id,
      rates: Array.isArray(body.rates) ? (body.rates as VendorRateDraft[]) : [],
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: rates });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
