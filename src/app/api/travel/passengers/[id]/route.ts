import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, recordTravelAudit } from "@/lib/travel/defaults";
import { canonicalDestination } from "@/lib/travel/country-utils";
import { passportExpiryStatus, resolveAgeCategory } from "@/lib/travel/money";
import { extractOptionalPassportPayload } from "@/lib/travel/passport-ocr/payload";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  Passenger,
  PassengerTask,
  TravelAuditLog,
  TravelInvoice,
  TravelSettings,
  VendorBill,
} from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:passengers.view");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();
  const { id } = await ctx.params;

  const pax = await Passenger.findOne({ _id: id, isDeleted: false })
    .select("-photoDataUrl -passportCopyDataUrl")
    .populate("agentId", "name agentCode agentType")
    .lean();
  if (!pax) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const [docMeta, tasks, invoices, vendorBills, audits] = await Promise.all([
    Passenger.findById(id)
      .select("photoName photoMime passportCopyName passportCopyMime")
      .lean() as Promise<{
      photoName?: string;
      photoMime?: string;
      passportCopyName?: string;
      passportCopyMime?: string;
    } | null>,
    PassengerTask.find({ passengerId: id }).sort({ taskType: 1 }).lean(),
    TravelInvoice.find({ passengerId: id, isVoided: false }).sort({ invoiceDate: -1 }).lean(),
    VendorBill.find({ passengerId: id, isVoided: false })
      .populate("vendorId", "name category")
      .sort({ billDate: -1 })
      .lean(),
    TravelAuditLog.find({ entityId: id }).sort({ createdAt: -1 }).limit(30).lean(),
  ]);

  const exp = passportExpiryStatus(new Date(pax.passportExpiryDate as string | Date));

  return NextResponse.json({
    data: {
      ...pax,
      expiryStatus: exp.status,
      daysRemaining: exp.daysRemaining,
      hasPhoto: Boolean(docMeta?.photoMime),
      hasPassportCopy: Boolean(docMeta?.passportCopyMime),
      photoName: docMeta?.photoName || "",
      passportCopyName: docMeta?.passportCopyName || "",
      tasks,
      invoices,
      vendorBills,
      audits,
    },
  });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const { id } = await ctx.params;
  const body = await req.json();

  const existing = await Passenger.findOne({ _id: id, isDeleted: false });
  if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const passportNumber = String(body.passportNumber || existing.passportNumber).trim().toUpperCase();
  if (passportNumber !== existing.passportNumber) {
    const dup = await Passenger.findOne({
      passportNumber,
      isDeleted: false,
      _id: { $ne: id },
    }).lean();
    if (dup) {
      return NextResponse.json(
        { error: "duplicate_passport", message: `Passport number ${passportNumber} already exists.` },
        { status: 409 },
      );
    }
  }

  const dob = body.dateOfBirth ? new Date(body.dateOfBirth) : new Date(existing.dateOfBirth);
  const settings = await TravelSettings.findOne({ key: "default" }).lean() as {
    adultMinAge?: number;
    childMinAge?: number;
  } | null;
  const ageCategory = resolveAgeCategory(dob, settings || undefined);

  const clientType = body.clientType || existing.clientType || "direct";
  const oldPassport = existing.passportNumber;

  existing.fullName = String(body.fullName ?? existing.fullName).trim();
  existing.passportNumber = passportNumber;
  existing.dateOfBirth = dob;
  existing.ageCategory = ageCategory;
  existing.gender = body.gender || existing.gender;
  existing.nationality = String(body.nationality ?? existing.nationality).trim();
  if (body.destinationCountry !== undefined) {
    existing.destinationCountry = canonicalDestination(body.destinationCountry)?.countryKey || "";
  }
  existing.mobile = String(body.mobile ?? existing.mobile).trim();
  existing.address = String(body.address ?? existing.address).trim();
  if (body.passportIssueDate) existing.passportIssueDate = new Date(body.passportIssueDate);
  if (body.passportExpiryDate) existing.passportExpiryDate = new Date(body.passportExpiryDate);
  if (body.originalPassportStatus) existing.originalPassportStatus = body.originalPassportStatus;
  existing.clientType = clientType;
  existing.agentId = clientType === "agent" ? body.agentId : undefined;
  const optionalUpdates = extractOptionalPassportPayload(body, { partial: true });
  Object.assign(existing, optionalUpdates);

  if (body.notes !== undefined) existing.notes = String(body.notes).trim();
  existing.updatedBy = session.id as never;
  await existing.save();

  await recordTravelAudit({
    module: "passengers",
    entityType: "Passenger",
    entityId: String(existing._id),
    action: "update",
    summary: `Updated passenger ${existing.fullName} (${existing.paxCode})${oldPassport !== passportNumber ? ` [Passport ${oldPassport} → ${passportNumber}]` : ""}`,
    actorId: session.id,
    actorName: session.name,
  });

  const plain = existing.toObject();
  delete plain.photoDataUrl;
  delete plain.passportCopyDataUrl;
  return NextResponse.json({ data: plain });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  const invCount = await TravelInvoice.countDocuments({ passengerId: id, isVoided: false });
  if (invCount > 0) {
    return NextResponse.json(
      { error: "in_use", message: "Cannot delete passenger with active invoices." },
      { status: 409 },
    );
  }

  const updated = await Passenger.findOneAndUpdate(
    { _id: id, isDeleted: false },
    { $set: { isDeleted: true, updatedBy: session.id } },
    { new: true },
  );
  if (!updated) return NextResponse.json({ error: "not_found" }, { status: 404 });

  await recordTravelAudit({
    module: "passengers",
    entityType: "Passenger",
    entityId: id,
    action: "soft_delete",
    summary: `Archived passenger ${updated.fullName} (${updated.paxCode})`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ ok: true });
}
