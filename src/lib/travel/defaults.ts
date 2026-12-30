import type { ClientSession } from "mongoose";
import {
  TravelAuditLog,
  TravelCounter,
  TravelSettings,
  TravelVendor,
  WorkPurpose,
} from "@/models/travel";

export const APPROVED_INVOICE_MATCH = {
  isVoided: false,
  $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }],
} as const;

export const DEFAULT_PURPOSES = [
  {
    code: "bmet",
    name: "BMET",
    nameBn: "বিএমইটি",
    category: "processing",
    description: "BMET smart card, fingerprinting, and manpower clearance processing",
    sortOrder: 1,
    isSystem: true,
    formFields: [
      { key: "clearanceNo", label: "BMET Clearance No", labelBn: "ক্লিয়ারেন্স নং", type: "text", required: false },
      { key: "country", label: "Destination Country", labelBn: "গন্তব্য দেশ", type: "text", required: false },
      { key: "processingCenter", label: "Processing Center", labelBn: "প্রসেসিং সেন্টার", type: "text", required: false },
    ],
  },
  {
    code: "air_ticket",
    name: "Air Ticket",
    nameBn: "এয়ার টিকেট",
    category: "travel",
    description: "International and domestic air ticketing service",
    sortOrder: 2,
    isSystem: true,
    formFields: [
      { key: "pnr", label: "PNR", labelBn: "পিএনআর", type: "text", required: true },
      { key: "airline", label: "Airline", labelBn: "এয়ারলাইন", type: "text", required: true },
      { key: "departureAirport", label: "Departure Airport", labelBn: "যাত্রা বিমানবন্দর", type: "text", required: true },
      { key: "destinationAirport", label: "Destination Airport", labelBn: "গন্তব্য বিমানবন্দর", type: "text", required: true },
      { key: "route", label: "Route", labelBn: "রুট", type: "text", required: false },
      { key: "flightDate", label: "Flight Date", labelBn: "ফ্লাইট তারিখ", type: "date", required: true },
      { key: "flightNumber", label: "Flight Number", labelBn: "ফ্লাইট নম্বর", type: "text", required: false },
      { key: "returnDate", label: "Return Date", labelBn: "রিটার্ন তারিখ", type: "date", required: false },
    ],
  },
  {
    code: "umrah",
    name: "Umrah",
    nameBn: "ওমরাহ",
    category: "pilgrimage",
    description: "Monthly Umrah group and private package services (Country hidden per SRS)",
    sortOrder: 3,
    isSystem: true,
    formFields: [
      { key: "umrahPackage", label: "Umrah Package", labelBn: "ওমরাহ প্যাকেজ", type: "text", required: true },
      { key: "packageSubOption", label: "Package Sub-Option", labelBn: "প্যাকেজ সাব-অপশন", type: "text", required: false },
      { key: "travelDate", label: "Travel Date", labelBn: "ভ্রমণের তারিখ", type: "date", required: true },
    ],
  },
  {
    code: "hajj",
    name: "Hajj",
    nameBn: "হজ্ব",
    category: "pilgrimage",
    description: "Annual Hajj registration, package, and installment billing",
    sortOrder: 4,
    isSystem: true,
    formFields: [
      { key: "hajjSeason", label: "Hajj Season", labelBn: "হজ্ব মৌসুম", type: "text", required: true },
      { key: "hajjGroup", label: "Hajj Group", labelBn: "হজ্ব গ্রুপ", type: "text", required: false },
      { key: "packageName", label: "Package", labelBn: "প্যাকেজ", type: "text", required: true },
      { key: "installmentDetails", label: "Installment Details", labelBn: "কিস্তির বিবরণ", type: "text", required: false },
    ],
  },
  {
    code: "visa",
    name: "Visa",
    nameBn: "ভিসা",
    category: "processing",
    description: "Visa stamping, e-Visa, and embassy processing",
    sortOrder: 5,
    isSystem: true,
    formFields: [
      { key: "country", label: "Country", labelBn: "দেশ", type: "text", required: true },
      { key: "visaType", label: "Visa Type", labelBn: "ভিসার ধরন", type: "text", required: true },
      { key: "visaCategory", label: "Visa Category", labelBn: "ভিসা ক্যাটাগরি", type: "text", required: false },
      { key: "processingDetails", label: "Processing Details", labelBn: "প্রসেসিং বিবরণ", type: "textarea", required: false },
    ],
  },
  {
    code: "hotel",
    name: "Hotel",
    nameBn: "হোটেল",
    category: "hospitality",
    description: "Makkah, Madinah, and global hotel room bookings",
    sortOrder: 6,
    isSystem: true,
    formFields: [
      { key: "hotelName", label: "Hotel Name", labelBn: "হোটেলের নাম", type: "text", required: true },
      { key: "checkIn", label: "Check-in Date", labelBn: "চেক-ইন", type: "date", required: true },
      { key: "checkOut", label: "Check-out Date", labelBn: "চেক-আউট", type: "date", required: true },
      { key: "roomType", label: "Room Type", labelBn: "রুমের ধরন", type: "text", required: false },
      { key: "guestDetails", label: "Guest Details", labelBn: "অতিথির তথ্য", type: "text", required: false },
    ],
  },
  {
    code: "medical",
    name: "Medical",
    nameBn: "মেডিকেল",
    category: "processing",
    description: "GAMCA / medical fitness and vaccination certificate processing",
    sortOrder: 7,
    isSystem: true,
    formFields: [
      { key: "medicalCenter", label: "Medical Center", labelBn: "মেডিকেল সেন্টার", type: "text", required: true },
      { key: "slipNumber", label: "Slip / Token No", labelBn: "স্লিপ / টোকেন নং", type: "text", required: false },
      { key: "examDate", label: "Exam Date", labelBn: "পরীক্ষার তারিখ", type: "date", required: false },
    ],
  },
  {
    code: "ttc",
    name: "TTC",
    nameBn: "টিটিসি প্রশিক্ষণ",
    category: "processing",
    description: "Technical Training Centre certificate & PDO orientation",
    sortOrder: 8,
    isSystem: true,
    formFields: [
      { key: "trainingCenter", label: "TTC Center", labelBn: "টিটিসি কেন্দ্র", type: "text", required: true },
      { key: "certificateNo", label: "Certificate No", labelBn: "সনদ নম্বর", type: "text", required: false },
      { key: "completionDate", label: "Completion Date", labelBn: "সমাপ্তির তারিখ", type: "date", required: false },
    ],
  },
  {
    code: "finger",
    name: "Fingerprint",
    nameBn: "ফিঙ্গারপ্রিন্ট / বায়োমেট্রিক",
    category: "processing",
    description: "Biometric enrollment and VFS Tasheer / DEMO fingerprinting",
    sortOrder: 9,
    isSystem: true,
    formFields: [
      { key: "biometricCenter", label: "Biometric Center", labelBn: "বায়োমেট্রিক কেন্দ্র", type: "text", required: true },
      { key: "tokenNo", label: "Enrollment Token", labelBn: "টোকেন নম্বর", type: "text", required: false },
      { key: "appointmentDate", label: "Appointment Date", labelBn: "অ্যাপয়েন্টমেন্ট তারিখ", type: "date", required: false },
    ],
  },
  {
    code: "clearance",
    name: "Clearance",
    nameBn: "ক্লিয়ারেন্স",
    category: "processing",
    description: "Emigration clearance, smart card, and police/embassy clearance",
    sortOrder: 10,
    isSystem: true,
    formFields: [
      { key: "clearanceType", label: "Clearance Type", labelBn: "ক্লিয়ারেন্স ধরন", type: "text", required: true },
      { key: "referenceNo", label: "Clearance Ref No", labelBn: "রেফারেন্স নং", type: "text", required: false },
      { key: "issueDate", label: "Issue Date", labelBn: "ইস্যু তারিখ", type: "date", required: false },
    ],
  },
  {
    code: "transport",
    name: "Transportation",
    nameBn: "ট্রান্সপোর্ট / যাতায়াত",
    category: "travel",
    description: "Makkah-Madinah Haramain/coach transfers and airport shuttle services",
    sortOrder: 11,
    isSystem: true,
    formFields: [
      { key: "vehicleType", label: "Vehicle Type", labelBn: "গাড়ির ধরন", type: "text", required: true },
      { key: "route", label: "Transfer Route", labelBn: "রুট", type: "text", required: true },
      { key: "travelDate", label: "Service Date", labelBn: "তারিখ", type: "date", required: false },
    ],
  },
  {
    code: "travel_assistance",
    name: "Travel Assistance",
    nameBn: "ট্রাভেল অ্যাসিস্ট্যান্স",
    category: "other",
    description: "Hajj pre-registration, pilgrim guide, Ziyara, and airport meet & assist",
    sortOrder: 12,
    isSystem: true,
    formFields: [
      { key: "assistanceType", label: "Assistance Type", labelBn: "সহায়তার ধরন", type: "text", required: true },
      { key: "serviceDate", label: "Service Date", labelBn: "সেবার তারিখ", type: "date", required: false },
    ],
  },
  {
    code: "multi_service",
    name: "Multi-Service Package",
    nameBn: "মাল্টি-সার্ভিস প্যাকেজ",
    category: "processing",
    description: "Combined billing for multiple client services (Medical, TTC, Finger, Clearance, Ticket, Visa)",
    sortOrder: 90,
    isSystem: true,
    formFields: [],
  },
  {
    code: "other",
    name: "Other",
    nameBn: "অন্যান্য",
    category: "other",
    description: "Miscellaneous agency services and special pilgrim requests",
    sortOrder: 99,
    isSystem: true,
    formFields: [
      { key: "serviceSummary", label: "Service Details", labelBn: "সেবার বিবরণ", type: "textarea", required: true },
      { key: "serviceDate", label: "Service Date", labelBn: "সেবার তারিখ", type: "date", required: false },
    ],
  },
] as const;

let bootstrapPromise: Promise<void> | null = null;

/** Idempotently ensures default settings, 2 system vendors, and 8 work purposes exist. */
export async function ensureTravelDefaults() {
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      await TravelSettings.updateOne(
        { key: "default" },
        { $setOnInsert: { key: "default", adultMinAge: 12, childMinAge: 2 } },
        { upsert: true },
      );

      await TravelVendor.updateOne(
        { systemKey: "office_self" },
        {
          $setOnInsert: {
            vendorCode: "VND-SYS-01",
            name: "Office Self",
            category: "other",
            isSystem: true,
            systemKey: "office_self",
            contactPerson: "Shukran Office Desk",
            country: "Bangladesh",
            status: "active",
            notes: "System default internal vendor for direct office services",
          },
        },
        { upsert: true },
      );

      await TravelVendor.updateOne(
        { systemKey: "manpower_self" },
        {
          $setOnInsert: {
            vendorCode: "VND-SYS-02",
            name: "Manpower Self",
            category: "visa_processing",
            isSystem: true,
            systemKey: "manpower_self",
            contactPerson: "Shukran Manpower Desk",
            country: "Bangladesh",
            status: "active",
            notes: "System default internal vendor for manpower & BMET processing",
          },
        },
        { upsert: true },
      );

      for (const purpose of DEFAULT_PURPOSES) {
        await WorkPurpose.updateOne(
          { code: purpose.code },
          {
            $setOnInsert: {
              code: purpose.code,
              name: purpose.name,
              nameBn: purpose.nameBn,
              category: purpose.category,
              description: purpose.description,
              sortOrder: purpose.sortOrder,
              isSystem: purpose.isSystem,
              isActive: true,
              formFields: purpose.formFields,
            },
          },
          { upsert: true },
        );
      }
    })().catch((err) => {
      bootstrapPromise = null;
      throw err;
    });
  }
  return bootstrapPromise;
}

export async function nextTravelCode(
  counterKey: string,
  prefix: string,
  session?: ClientSession,
): Promise<string> {
  const doc = await TravelCounter.findOneAndUpdate(
    { _id: counterKey },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, session },
  );
  const seq = Number(doc?.seq || 1);
  return `${prefix}-${String(seq).padStart(4, "0")}`;
}

export async function nextUniqueTravelCode(
  model: {
    findOne: (
      filter: Record<string, unknown>,
      projection?: Record<string, number>,
      options?: Record<string, unknown>,
    ) => { lean: () => Promise<unknown> };
  },
  field: string,
  counterKey: string,
  prefix: string,
  session?: ClientSession,
): Promise<string> {
  for (let i = 0; i < 60; i++) {
    const code = await nextTravelCode(counterKey, prefix, session);
    const exists = await model
      .findOne({ [field]: code }, { _id: 1 }, session ? { session } : undefined)
      .lean();
    if (!exists) return code;
  }
  return `${prefix}-${Date.now().toString().slice(-6)}`;
}

export async function recordTravelAudit(opts: {
  module: string;
  entityType: string;
  entityId: string;
  action: string;
  summary: string;
  meta?: Record<string, unknown>;
  actorId?: string;
  actorName?: string;
  session?: ClientSession;
}) {
  await TravelAuditLog.create(
    [
      {
        module: opts.module,
        entityType: opts.entityType,
        entityId: opts.entityId,
        action: opts.action,
        summary: opts.summary,
        meta: opts.meta || {},
        actorId: opts.actorId || undefined,
        actorName: opts.actorName || "",
      },
    ],
    opts.session ? { session: opts.session } : undefined,
  );
}
