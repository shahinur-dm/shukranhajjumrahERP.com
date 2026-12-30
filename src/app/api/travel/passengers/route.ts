import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, nextUniqueTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { canonicalDestination } from "@/lib/travel/country-utils";
import { passportExpiryStatus, resolveAgeCategory } from "@/lib/travel/money";
import { extractOptionalPassportPayload } from "@/lib/travel/passport-ocr/payload";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { Passenger, PassengerTask, TravelAgent, TravelSettings } from "@/models/travel";

const TASK_TYPES = ["medical", "ttc", "finger", "clearance", "ticket"] as const;

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:passengers.view");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();

  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim();
  const expiry = sp.get("expiry") || "";
  const originalStatus = sp.get("originalStatus") || "";
  const ageCategory = sp.get("ageCategory") || "";
  const agentId = sp.get("agentId") || "";
  const page = Math.max(1, Number(sp.get("page") || 1));
  const limit = Math.min(100, Math.max(1, Number(sp.get("limit") || 25)));

  const filter: Record<string, unknown> = { isDeleted: false };
  if (q) {
    const safeQ = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { fullName: { $regex: safeQ, $options: "i" } },
      { passportNumber: { $regex: safeQ, $options: "i" } },
      { mobile: { $regex: safeQ, $options: "i" } },
      { paxCode: { $regex: safeQ, $options: "i" } },
    ];
  }
  if (originalStatus) filter.originalPassportStatus = originalStatus;
  if (ageCategory) filter.ageCategory = ageCategory;
  if (agentId) filter.agentId = agentId;

  const now = new Date();
  const sixMonths = new Date(now);
  sixMonths.setMonth(sixMonths.getMonth() + 6);

  if (expiry === "expired") {
    filter.passportExpiryDate = { $lte: now };
  } else if (expiry === "expiring_soon") {
    filter.passportExpiryDate = { $gt: now, $lte: sixMonths };
  } else if (expiry === "valid") {
    filter.passportExpiryDate = { $gt: sixMonths };
  }

  const medicalExpiry = sp.get("medicalExpiry") || "";
  if (medicalExpiry) {
    const medicalSoon = new Date(now.getTime() + 60 * 86_400_000);
    const medicalMatch: Record<string, unknown> = { taskType: "medical" };
    if (medicalExpiry === "expired") {
      medicalMatch.medicalExpiryDate = { $ne: null, $lte: now };
    } else if (medicalExpiry === "expiring_soon") {
      medicalMatch.medicalExpiryDate = { $gt: now, $lte: medicalSoon };
    } else if (medicalExpiry === "valid") {
      medicalMatch.medicalExpiryDate = { $gt: medicalSoon };
    } else {
      // all_alerts
      medicalMatch.medicalExpiryDate = { $ne: null, $lte: medicalSoon };
    }
    const medicalPax = await PassengerTask.find(medicalMatch)
      .select("passengerId")
      .lean();
    filter._id = { $in: medicalPax.map((t) => t.passengerId) };
  }

  const [total, rows] = await Promise.all([
    Passenger.countDocuments(filter),
    Passenger.find(filter)
      .select("-photoDataUrl -passportCopyDataUrl")
      .populate("agentId", "name agentCode agentType")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
  ]);

  const paxIds = rows.map((r) => r._id);
  const tasks = paxIds.length
    ? await PassengerTask.find({ passengerId: { $in: paxIds } }).lean()
    : [];

  const taskMap = new Map<string, Record<string, unknown>>();
  for (const t of tasks) {
    const pid = String(t.passengerId);
    const cur = taskMap.get(pid) || {};
    cur[String(t.taskType)] = {
      _id: t._id,
      taskType: t.taskType,
      status: t.status,
      assignedStaffName: t.assignedStaffName || "",
      medicalCenterId: t.medicalCenterId ? String(t.medicalCenterId) : null,
      medicalCenterName: t.medicalCenterName || "",
      medicalVendorId: t.medicalVendorId ? String(t.medicalVendorId) : null,
      medicalVendorName: t.medicalVendorName || "",
      medicalFee: Number(t.medicalFee || 0),
      medicalExpiryDate: t.medicalExpiryDate || null,
      medicalIncompleteReason: t.medicalIncompleteReason || "",
      medicalSlip: t.medicalSlip?.fileName ? t.medicalSlip : null,
      medicalCertificate: t.medicalCertificate?.fileName ? t.medicalCertificate : null,
      medicalReport: t.medicalReport?.fileName ? t.medicalReport : null,
      pnrNumber: t.pnrNumber || "",
      ticketNumber: t.ticketNumber || "",
      flightDate: t.flightDate || null,
      ticketDeliveredAt: t.ticketDeliveredAt || null,
      ticketMode: t.ticketMode || null,
      ticketInvoiceId: t.ticketInvoiceId ? String(t.ticketInvoiceId) : null,
      ticketVendorBillId: t.ticketVendorBillId ? String(t.ticketVendorBillId) : null,
      ticketDocumentId: t.ticketDocumentId ? String(t.ticketDocumentId) : null,
      ticketDocumentMeta: t.ticketDocumentMeta?.fileName ? t.ticketDocumentMeta : null,
      processingDate: t.processingDate,
      completionDate: t.completionDate,
      notes: t.notes || "",
    };
    taskMap.set(pid, cur);
  }

  // Also check document flags cheaply without loading base64 blobs
  const docFlags = paxIds.length
    ? await Passenger.aggregate([
        { $match: { _id: { $in: paxIds } } },
        {
          $project: {
            hasPhoto: { $gt: [{ $strLenCP: { $ifNull: ["$photoDataUrl", ""] } }, 0] },
            hasPassportCopy: { $gt: [{ $strLenCP: { $ifNull: ["$passportCopyDataUrl", ""] } }, 0] },
          },
        },
      ])
    : [];
  const docMap = new Map<string, { hasPhoto: boolean; hasPassportCopy: boolean }>();
  for (const d of docFlags) {
    docMap.set(String(d._id), { hasPhoto: Boolean(d.hasPhoto), hasPassportCopy: Boolean(d.hasPassportCopy) });
  }

  const data = rows.map((row) => {
    const exp = passportExpiryStatus(new Date(row.passportExpiryDate as string | Date), now);
    const docs = docMap.get(String(row._id)) || { hasPhoto: false, hasPassportCopy: false };
    return {
      ...row,
      expiryStatus: exp.status,
      daysRemaining: exp.daysRemaining,
      hasPhoto: docs.hasPhoto,
      hasPassportCopy: docs.hasPassportCopy,
      tasks: taskMap.get(String(row._id)) || {},
    };
  });

  // Summary counts for expiry filters
  const [expiredCount, expiringSoonCount] = await Promise.all([
    Passenger.countDocuments({ isDeleted: false, passportExpiryDate: { $lte: now } }),
    Passenger.countDocuments({ isDeleted: false, passportExpiryDate: { $gt: now, $lte: sixMonths } }),
  ]);

  return NextResponse.json({
    data,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    summary: { expiredCount, expiringSoonCount },
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:passengers.create");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  const fullName = String(body.fullName || "").trim();
  const passportNumber = String(body.passportNumber || "").trim().toUpperCase();
  const mobile = String(body.mobile || "").trim();
  const dobRaw = body.dateOfBirth;
  const expiryRaw = body.passportExpiryDate;

  if (!fullName || !passportNumber || !mobile || !dobRaw || !expiryRaw) {
    return NextResponse.json(
      { error: "validation_error", message: "Full name, passport number, mobile, date of birth, and expiry date are required." },
      { status: 400 },
    );
  }

  const dob = new Date(dobRaw);
  const expiryDate = new Date(expiryRaw);
  if (Number.isNaN(dob.getTime()) || Number.isNaN(expiryDate.getTime())) {
    return NextResponse.json({ error: "invalid_dates", message: "Invalid date of birth or expiry date." }, { status: 400 });
  }

  const existingDup = await Passenger.findOne({ passportNumber, isDeleted: false }).lean() as {
    _id: unknown;
    paxCode: string;
    fullName: string;
  } | null;
  if (existingDup) {
    return NextResponse.json(
      {
        error: "duplicate_passport",
        message: `Passport number ${passportNumber} already exists for ${existingDup.fullName} (${existingDup.paxCode}).`,
      },
      { status: 409 },
    );
  }

  const clientType = body.clientType || "direct";
  if (clientType === "agent") {
    if (!body.agentId) {
      return NextResponse.json({ error: "agent_required", message: "Select an agent or choose Direct / Walk-in." }, { status: 400 });
    }
    const agent = await TravelAgent.findOne({ _id: body.agentId, isDeleted: false }).lean();
    if (!agent) return NextResponse.json({ error: "agent_not_found" }, { status: 404 });
  }

  const settings = await TravelSettings.findOne({ key: "default" }).lean() as {
    adultMinAge?: number;
    childMinAge?: number;
  } | null;
  const ageCategory = resolveAgeCategory(dob, settings || undefined);

  const created = await runInTransaction(async (txSession) => {
    const paxCode = await nextUniqueTravelCode(Passenger, "paxCode", "travel_pax_code", "PAX", txSession);
    const optionalFields = extractOptionalPassportPayload(body, { partial: false });
    const [pax] = await Passenger.create(
      [
        {
          paxCode,
          fullName,
          passportNumber,
          dateOfBirth: dob,
          ageCategory,
          gender: body.gender || "male",
          nationality: String(body.nationality || "Bangladeshi").trim(),
          destinationCountry: canonicalDestination(body.destinationCountry)?.countryKey || "",
          mobile,
          address: String(body.address || "").trim(),
          passportIssueDate: body.passportIssueDate ? new Date(body.passportIssueDate) : undefined,
          passportExpiryDate: expiryDate,
          originalPassportStatus: body.originalPassportStatus || "pending",
          photoDataUrl: String(body.photoDataUrl || ""),
          photoMime: String(body.photoMime || ""),
          photoName: String(body.photoName || ""),
          passportCopyDataUrl: String(body.passportCopyDataUrl || ""),
          passportCopyMime: String(body.passportCopyMime || ""),
          passportCopyName: String(body.passportCopyName || ""),
          ...optionalFields,
          clientType,
          agentId: clientType === "agent" ? body.agentId : undefined,
          notes: String(body.notes || "").trim(),
          createdBy: session.id,
          updatedBy: session.id,
        },
      ],
      txSession ? { session: txSession } : undefined,
    );

    await PassengerTask.insertMany(
      TASK_TYPES.map((taskType) => ({
        passengerId: pax._id,
        taskType,
        status: "pending",
      })),
      txSession ? { session: txSession } : {},
    );

    await recordTravelAudit({
      module: "passengers",
      entityType: "Passenger",
      entityId: String(pax._id),
      action: "create",
      summary: `Created passenger ${fullName} (${paxCode}, Passport ${passportNumber})`,
      actorId: session.id,
      actorName: session.name,
      session: txSession,
    });

    const plain = pax.toObject();
    delete plain.photoDataUrl;
    delete plain.passportCopyDataUrl;
    return plain;
  });

  return NextResponse.json({ data: created }, { status: 201 });
}
