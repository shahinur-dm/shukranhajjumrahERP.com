import mongoose from "mongoose";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  RECOGNITION_SERVICE_INFO,
  RECOGNITION_SERVICE_KEYS,
  RECOGNITION_SERVICE_LABELS,
  configuredRecognitionServices,
  isRecognitionMode,
  normalizeRecognitionMode,
  recognitionServiceForPurpose,
  resolveRecognitionServiceMode,
  validateRecognitionServices,
  type RecognitionMode,
  type RecognitionPolicyConfig,
  type RecognitionServiceKey,
  type RecognitionServices,
} from "@/lib/travel/recognition-policy";
import { User } from "@/models";
import { TravelAccountingConfig, WorkPurpose } from "@/models/travel";

type AccountingConfigLean = {
  recognition?: RecognitionPolicyConfig;
  updatedAt?: Date | string | null;
} | null;

type PurposeBucketRow = { code: string; name: string; isActive: boolean };

/**
 * Policies that are intentionally NOT implemented yet. They are returned as
 * read-only status rows so the UI never shows a control that has no effect.
 */
const OTHER_POLICIES = [
  {
    key: "commission_future_offset",
    label: "Future commission offset",
    status: "pending_policy_decision",
    implemented: false,
    explanation:
      "Future commission offset is not implemented. Existing paid-commission recovery continues through the recovery receivable workflow until a policy decision is approved.",
  },
  {
    key: "shared_credit_tax",
    label: "Shared-credit tax adjustment",
    status: "not_implemented",
    implemented: false,
    explanation:
      "Shared-credit tax adjustment is not implemented. Credit notes currently apply no shared tax adjustment; this requires a policy decision and tax configuration first.",
  },
] as const;

function emptyPurposeBuckets(): Record<RecognitionServiceKey, PurposeBucketRow[]> {
  return {
    hajj: [],
    umrah: [],
    visa: [],
    flight_ticketing: [],
    medical: [],
    visit_visa: [],
    other: [],
  };
}

async function buildPolicyResponse(config: AccountingConfigLean) {
  const recognition: RecognitionPolicyConfig = config?.recognition ?? {};
  const configuredServices = configuredRecognitionServices(recognition);

  const [purposeRows, approvedByUser] = await Promise.all([
    WorkPurpose.find({})
      .select("code name isActive")
      .sort({ sortOrder: 1, code: 1 })
      .lean() as Promise<Array<{ code?: string; name?: string; isActive?: boolean }>>,
    recognition?.approvedBy && mongoose.isValidObjectId(recognition.approvedBy)
      ? (User.findById(recognition.approvedBy).select("name").lean() as Promise<{ name?: string } | null>)
      : Promise.resolve(null),
  ]);

  const purposeCodes = emptyPurposeBuckets();
  for (const purpose of purposeRows) {
    const group = recognitionServiceForPurpose({ code: purpose.code, name: purpose.name });
    purposeCodes[group].push({
      code: String(purpose.code || ""),
      name: String(purpose.name || ""),
      isActive: purpose.isActive !== false,
    });
  }

  const approvedAt = recognition?.approvedAt ?? null;
  const approvedBy = recognition?.approvedBy ? String(recognition.approvedBy) : null;
  const approvalReference = String(recognition?.approvalReference || "").trim();
  const note = String(recognition?.note || "");

  return {
    recognition: {
      mode: normalizeRecognitionMode(recognition?.mode),
      services: configuredServices,
      approvedAt,
      approvedBy,
      approvedByName: approvedByUser?.name || "",
      approvalReference,
      note,
    },
    approval: {
      isApproved: Boolean(approvedAt),
      approvedAt,
      approvedBy,
      approvedByName: approvedByUser?.name || "",
      approvalReference,
      note,
    },
    services: RECOGNITION_SERVICE_INFO.map((info) => ({
      key: info.key,
      label: info.label,
      description: info.description,
      configuredMode: configuredServices[info.key],
      effectiveMode: resolveRecognitionServiceMode(recognition, info.key),
    })),
    purposeCodes,
    otherPolicies: OTHER_POLICIES,
    updatedAt: config?.updatedAt ?? null,
  };
}

export async function GET() {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const config = (await TravelAccountingConfig.findOne({ key: "default" }).lean()) as AccountingConfigLean;
  return NextResponse.json({ data: await buildPolicyResponse(config) });
}

export async function PUT(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const nestedRecognition =
    body.recognition && typeof body.recognition === "object" && !Array.isArray(body.recognition)
      ? (body.recognition as Record<string, unknown>)
      : null;
  const recognitionInput = nestedRecognition ?? body;

  const existing = (await TravelAccountingConfig.findOne({ key: "default" }).lean()) as AccountingConfigLean;
  const priorRecognition: RecognitionPolicyConfig = existing?.recognition ?? {};

  const modeInput = recognitionInput.mode;
  if (modeInput !== undefined && !isRecognitionMode(modeInput)) {
    return NextResponse.json(
      {
        error: "invalid_recognition_mode",
        message: "Global recognition mode must be invoice_issue or completion.",
      },
      { status: 400 },
    );
  }
  const nextMode: RecognitionMode = isRecognitionMode(modeInput)
    ? modeInput
    : normalizeRecognitionMode(priorRecognition.mode);

  const rawServices = recognitionInput.services ?? recognitionInput.serviceModes;
  let services: RecognitionServices;
  if (rawServices === undefined) {
    // A policy that does not mention services must not silently wipe them.
    services = configuredRecognitionServices(priorRecognition);
  } else {
    const parsed = validateRecognitionServices(rawServices);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error, message: parsed.message }, { status: 400 });
    }
    services = parsed.services;
  }

  const completionLabels = RECOGNITION_SERVICE_KEYS.filter((key) => services[key] === "completion").map(
    (key) => RECOGNITION_SERVICE_LABELS[key],
  );
  const hasCompletion = completionLabels.length > 0;

  // Any service moving from invoice_issue to completion needs a new approval reference.
  const completionToActivate = RECOGNITION_SERVICE_KEYS.filter(
    (key) =>
      services[key] === "completion" &&
      (!priorRecognition?.approvedAt || resolveRecognitionServiceMode(priorRecognition, key) !== "completion"),
  );
  const requiresApproval = completionToActivate.length > 0;
  const approvalReferenceInput = String(
    recognitionInput.approvalReference ?? body.approvalReference ?? "",
  ).trim();
  if (requiresApproval && !approvalReferenceInput) {
    return NextResponse.json(
      {
        error: "approval_reference_required",
        message:
          "Changing a service from invoice issue to completion requires an approval reference from the approved policy decision.",
      },
      { status: 400 },
    );
  }

  const approvedAt = hasCompletion ? new Date() : null;
  const approvedBy = hasCompletion ? session.id : null;
  const approvalReference = hasCompletion
    ? approvalReferenceInput || String(priorRecognition?.approvalReference || "").trim()
    : "";
  const note =
    recognitionInput.note !== undefined
      ? String(recognitionInput.note || "").trim()
      : String(priorRecognition?.note || "").trim();

  const updated = (await TravelAccountingConfig.findOneAndUpdate(
    { key: "default" },
    {
      $set: {
        recognition: {
          mode: nextMode,
          services,
          approvedAt,
          approvedBy,
          approvalReference,
          note,
        },
        updatedBy: session.id,
        updatedByName: session.name,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean()) as AccountingConfigLean;

  await recordTravelAudit({
    module: "accounting",
    entityType: "TravelAccountingConfig",
    entityId: "default",
    action: requiresApproval ? "approve_recognition_policy" : "update_recognition_policy",
    summary: hasCompletion
      ? `Recognition policy updated — completion for ${completionLabels.join(", ")}`
      : "Recognition policy updated — all services recognize revenue at invoice issue",
    meta: {
      recognition: {
        mode: nextMode,
        services,
        approvedAt,
        approvedBy,
        approvalReference,
        note,
      },
      previousRecognition: {
        mode: normalizeRecognitionMode(priorRecognition?.mode),
        services: configuredRecognitionServices(priorRecognition),
        approvedAt: priorRecognition?.approvedAt ?? null,
        approvedBy: priorRecognition?.approvedBy ? String(priorRecognition.approvedBy) : null,
        approvalReference: String(priorRecognition?.approvalReference || ""),
        note: String(priorRecognition?.note || ""),
      },
      activatedServices: completionToActivate,
      approvalReference,
      actorRole: session.role,
    },
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: await buildPolicyResponse(updated) });
}
