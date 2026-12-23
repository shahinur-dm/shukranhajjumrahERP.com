import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import {
  FlightPassenger,
  FlightSegment,
  HajjRegistration,
  PassengerTask,
  TravelAuditLog,
  TravelPayment,
} from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:hajj.view");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  const registration = await HajjRegistration.findById(id)
    .populate("seasonId", "seasonCode seasonYear title packageName defaultPrice quota status")
    .populate({
      path: "passengerId",
      select: "fullName passportNumber passportExpiryDate paxCode mobile ageCategory gender photoName agentId",
      populate: { path: "agentId", select: "name agentCode" },
    })
    .populate("invoiceId", "invoiceNo totalAmount paidAmount outstandingAmount paymentStatus dueDate invoiceDate")
    .lean();
  if (!registration) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const invoiceId = registration.invoiceId
    ? String((registration.invoiceId as { _id?: unknown })._id || registration.invoiceId)
    : "";
  const passengerId = String((registration.passengerId as { _id?: unknown } | null)?._id || "");

  const [payments, tasks, assignments, activity] = await Promise.all([
    invoiceId
      ? TravelPayment.find({ invoiceId, isReversed: false }).sort({ paymentDate: 1, createdAt: 1 }).lean()
      : [],
    passengerId
      ? PassengerTask.find({ passengerId })
          .select("taskType status flightDate pnrNumber ticketNumber medicalExpiryDate")
          .lean()
      : [],
    passengerId ? FlightPassenger.find({ passengerId }).select("flightId").lean() : [],
    TravelAuditLog.find({ entityType: "HajjRegistration", entityId: id })
      .sort({ createdAt: -1 })
      .limit(40)
      .select("module action summary actorName createdAt meta")
      .lean(),
  ]);

  const flightIds = assignments.map((a) => a.flightId);
  const flights = flightIds.length
    ? await FlightSegment.find({ _id: { $in: flightIds } })
        .select("flightReference flightNumber airlineName departureAirport arrivalAirport departureLocal arrivalLocal departureAt arrivalAt status segmentType serviceType")
        .lean()
    : [];

  return NextResponse.json({
    data: {
      registration,
      payments,
      tasks,
      flights,
      activity,
      canManage: hasTravelPermission(session.role, "travel:hajj.manage"),
      canRecordPayment: hasTravelPermission(session.role, "travel:payments.record"),
      financials: await (await import("@/lib/travel/booking-financials")).bookingFinancialDrilldown({
        invoiceId,
        passengerId,
        hajjRegistrationId: id,
      }),
    },
  });
}

const ALLOWED_TYPES = new Set(["text", "number", "date", "checkbox"]);

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:hajj.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  const reg = await HajjRegistration.findById(id);
  if (!reg) return NextResponse.json({ error: "not_found" }, { status: 404 });

  if (body.groupName !== undefined) reg.groupName = String(body.groupName).trim();
  if (body.packageName !== undefined) {
    const name = String(body.packageName).trim();
    if (!name) return NextResponse.json({ error: "validation_error", message: "Package name is required." }, { status: 400 });
    reg.packageName = name;
  }
  if (body.notes !== undefined) reg.notes = String(body.notes).trim();
  if (body.govtRef !== undefined) reg.govtRef = String(body.govtRef).trim().slice(0, 120);
  if (body.customFields !== undefined) {
    if (!Array.isArray(body.customFields)) {
      return NextResponse.json({ error: "invalid_custom_fields" }, { status: 400 });
    }
    const seen = new Set<string>();
    const cleaned: Array<{ key: string; label: string; type: string; value: string }> = [];
    for (const raw of body.customFields as Array<Record<string, unknown>>) {
      const label = String(raw?.label || "").trim().slice(0, 80);
      if (!label) continue;
      const key = String(raw?.key || label).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "field";
      if (seen.has(key)) continue;
      seen.add(key);
      const type = ALLOWED_TYPES.has(String(raw?.type)) ? String(raw.type) : "text";
      cleaned.push({ key, label, type, value: String(raw?.value ?? "").slice(0, 500) });
      if (cleaned.length >= 25) break;
    }
    reg.customFields = cleaned as never;
  }
  await reg.save();

  await recordTravelAudit({
    module: "hajj",
    entityType: "HajjRegistration",
    entityId: id,
    action: "update",
    summary: `Updated Hajj registration (${reg.packageName})${body.govtRef !== undefined ? " · registration reference" : ""}${body.customFields !== undefined ? " · custom fields" : ""}`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: reg });
}
