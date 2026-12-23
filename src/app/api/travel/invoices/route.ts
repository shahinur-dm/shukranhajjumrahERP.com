import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults } from "@/lib/travel/defaults";
import { createTravelInvoiceAtomic } from "@/lib/travel/invoice-service";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { normalizeTravelPaymentMethod } from "@/lib/travel/payment-methods";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import { validatePurposeDetails, type PurposeFieldDef } from "@/lib/travel/purpose-schema";
import { TravelInvoice, WorkPurpose } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:invoices.view");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim();
  const purposeCode = sp.get("purposeCode") || "";
  const paymentStatus = sp.get("paymentStatus") || "";
  const overdueOnly = sp.get("overdueOnly") === "1";
  const from = sp.get("from");
  const to = sp.get("to");
  const page = Math.max(1, Number(sp.get("page") || 1));
  const limit = Math.min(100, Math.max(1, Number(sp.get("limit") || 25)));

  const filter: Record<string, unknown> = { isVoided: false };
  if (purposeCode) filter.purposeCode = purposeCode;
  if (paymentStatus) filter.paymentStatus = paymentStatus;
  if (from || to) {
    const range: Record<string, Date> = {};
    if (from) range.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) range.$lte = new Date(`${to}T23:59:59.999Z`);
    filter.invoiceDate = range;
  }
  const now = new Date();
  if (overdueOnly) {
    filter.outstandingAmount = { $gt: 0 };
    filter.dueDate = { $lt: now };
  }
  if (q) {
    filter.$or = [
      { invoiceNo: { $regex: q, $options: "i" } },
      { purposeName: { $regex: q, $options: "i" } },
      { "serviceDetails.pnr": { $regex: q, $options: "i" } },
      { "serviceDetails.airline": { $regex: q, $options: "i" } },
    ];
  }

  const [total, rows] = await Promise.all([
    TravelInvoice.countDocuments(filter),
    TravelInvoice.find(filter)
      .populate("passengerId", "fullName passportNumber paxCode mobile")
      .populate("agentId", "name agentCode agentType")
      .populate("purposeId", "code name nameBn")
      .sort({ invoiceDate: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
  ]);

  const data = rows.map((row) => {
    const due = row.dueDate ? new Date(row.dueDate as string | Date) : null;
    const isOverdue = Boolean(
      due && Number(row.outstandingAmount || 0) > 0 && due.getTime() < now.getTime(),
    );
    return { ...row, isOverdue };
  });

  return NextResponse.json({
    data,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    canApplyDiscount: hasTravelPermission(session.role, "travel:finance.manage"),
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:invoices.create");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  try {
    // Validate purpose-defined dynamic fields (current schema only; historical
    // invoices are never re-validated or rewritten). Hidden/archived fields and
    // the existing Umrah country exception are respected.
    const purpose = await WorkPurpose.findById(String(body.purposeId || "")).lean();
    if (purpose) {
      const fieldErrors = validatePurposeDetails(
        purpose.formFields as unknown as PurposeFieldDef[],
        (body.serviceDetails || {}) as Record<string, unknown>,
        String(purpose.code || ""),
      );
      if (fieldErrors.length) {
        return NextResponse.json(
          {
            error: "purpose_field_validation",
            message: fieldErrors.map((e) => e.message).join(" "),
            fieldErrors,
          },
          { status: 400 },
        );
      }
    }
    const rawShares = Array.isArray(body.passengerShares) ? body.passengerShares : [];
    const primaryPassengerId = String(body.passengerId || rawShares[0]?.passengerId || "");
    const res = await createTravelInvoiceAtomic({
      purposeId: String(body.purposeId || ""),
      passengerId: primaryPassengerId,
      passengerShares: rawShares.length
        ? rawShares.map((share: Record<string, unknown>) => ({
            passengerId: String(share.passengerId || ""),
            packageRate: share.packageRate !== undefined ? Number(share.packageRate) : undefined,
            items: Array.isArray(share.items) ? (share.items as Array<Record<string, unknown>>).map((item) => ({
              description: item.description ? String(item.description) : "",
              serviceType: item.serviceType ? String(item.serviceType) : "",
              quantity: Number(item.quantity || 1),
              unitPrice: Number(item.unitPrice || 0),
              amount: item.amount !== undefined ? Number(item.amount) : undefined,
              discount: Number(item.discount || 0),
            })) : undefined,
            subtotal: share.subtotal !== undefined ? Number(share.subtotal || 0) : undefined,
            discount: share.discount !== undefined ? Number(share.discount || 0) : undefined,
            tax: share.tax !== undefined ? Number(share.tax || 0) : undefined,
            note: share.note ? String(share.note) : "",
          }))
        : undefined,
      clientType: body.clientType,
      agentId: body.agentId ? String(body.agentId) : undefined,
      umrahGroupId: body.umrahGroupId ? String(body.umrahGroupId) : undefined,
      hajjRegistrationId: body.hajjRegistrationId ? String(body.hajjRegistrationId) : undefined,
      serviceDetails: body.serviceDetails || {},
      subtotal: Number(body.subtotal || 0),
      discount: Number(body.discount || 0),
      tax: Number(body.tax || 0),
      invoiceDate: body.invoiceDate,
      dueDate: body.dueDate,
      notes: body.notes,
      idempotencyKey: body.idempotencyKey,
      initialPayment:
        body.initialPayment && Number(body.initialPayment.amount || 0) > 0
          ? {
              amount: Number(body.initialPayment.amount),
              method: normalizeTravelPaymentMethod(body.initialPayment.method),
              bankAccountId:
                normalizeTravelPaymentMethod(body.initialPayment.method) !== "cash" ? String(body.initialPayment.bankAccountId || "") : undefined,
              bankName: body.initialPayment.bankName,
              bankAccount: body.initialPayment.bankAccount,
              transactionRef: body.initialPayment.transactionRef,
              paymentDate: body.initialPayment.paymentDate,
              note: body.initialPayment.note,
              payerAgentId: body.initialPayment.payerAgentId ? String(body.initialPayment.payerAgentId) : undefined,
              passengerAllocations: Array.isArray(body.initialPayment.passengerAllocations)
                ? body.initialPayment.passengerAllocations.map((allocation: Record<string, unknown>) => ({
                    shareId: allocation.shareId ? String(allocation.shareId) : undefined,
                    passengerId: allocation.passengerId ? String(allocation.passengerId) : undefined,
                    amount: Number(allocation.amount || 0),
                  }))
                : undefined,
            }
          : undefined,
      vendorCostEntry:
        body.vendorCostEntry &&
        body.vendorCostEntry.vendorId &&
        Number(body.vendorCostEntry.totalCost || 0) > 0
          ? {
              vendorId: String(body.vendorCostEntry.vendorId),
              totalCost: Number(body.vendorCostEntry.totalCost),
              description: body.vendorCostEntry.description,
              dueDate: body.vendorCostEntry.dueDate,
            }
          : undefined,
      actorId: session.id,
      actorName: session.name,
      commissionOverride:
        body.commissionOverride && body.commissionOverride.amount !== undefined
          ? { amount: Number(body.commissionOverride.amount), reason: String(body.commissionOverride.reason || "") }
          : undefined,
    });
    return NextResponse.json({ data: res.invoice, deduplicated: res.deduplicated }, { status: res.deduplicated ? 200 : 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
