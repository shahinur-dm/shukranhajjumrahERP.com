import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  SMS_OFFSETS_ALLOWED,
  SMS_TEMPLATE_VARIABLES,
  getSmsSettingsView,
  reconcileFlightReminderJobs,
  smsProviderConfig,
  smsProviderStatus,
  validateSmsTemplate,
} from "@/lib/travel/sms";
import { FlightSmsSetting } from "@/models/travel";

const SETTING_KEY = "flight";

function adminGuard(role: string) {
  return role === "admin";
}

export async function GET() {
  const { session, error } = await requireTravelPermission("travel:umrah.view");
  if (error || !session) return error!;
  if (!["admin", "manager"].includes(session.role)) {
    return NextResponse.json({ error: "forbidden", message: "Only administrative users can view SMS settings." }, { status: 403 });
  }
  await connectDB();
  const settings = await getSmsSettingsView();
  return NextResponse.json({
    data: {
      settings,
      provider: smsProviderStatus(),
      template: validateSmsTemplate(settings.template),
      variables: SMS_TEMPLATE_VARIABLES,
      allowedOffsets: SMS_OFFSETS_ALLOWED,
      canManage: adminGuard(session.role),
    },
  });
}

export async function PUT(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:umrah.view");
  if (error || !session) return error!;
  if (!adminGuard(session.role)) {
    return NextResponse.json({ error: "forbidden", message: "Only an administrator can change SMS settings or enable automatic sending." }, { status: 403 });
  }
  await connectDB();
  const body = await req.json();

  const enabled = Boolean(body.enabled);
  const outboundEnabled = body.outboundEnabled !== false;
  const returnEnabled = body.returnEnabled !== false;
  const sendTime = String(body.sendTime || "09:00");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(sendTime)) {
    return NextResponse.json({ error: "validation_error", message: "Preferred sending time must be HH:MM (24h)." }, { status: 400 });
  }
  const rawOffsets: unknown[] = Array.isArray(body.offsets) ? body.offsets : [];
  const offsets = [...new Set(rawOffsets.map((x) => Number(x)).filter((x) => Number.isInteger(x) && x >= 0 && x <= 30))].sort((a, b) => b - a);
  if (offsets.length === 0) {
    return NextResponse.json({ error: "validation_error", message: "Select at least one reminder offset." }, { status: 400 });
  }
  if (offsets.length > 6) {
    return NextResponse.json({ error: "validation_error", message: "At most 6 reminder offsets are allowed." }, { status: 400 });
  }
  const template = String(body.template || "").trim();
  const validation = validateSmsTemplate(template);
  if (!validation.ok) {
    return NextResponse.json(
      {
        error: "invalid_template",
        message: validation.invalidVariables.length
          ? `Unknown template variable(s): ${validation.invalidVariables.join(", ")}`
          : "Message template cannot be empty.",
      },
      { status: 400 },
    );
  }
  if (enabled && !smsProviderConfig().configured) {
    return NextResponse.json(
      {
        error: "provider_not_configured",
        message: "Configure the SMS provider (SMS_PROVIDER, SMS_API_URL, SMS_API_KEY) before enabling automatic sending.",
      },
      { status: 400 },
    );
  }

  const senderId = String(body.senderId || "").trim().slice(0, 32);
  const doc = await FlightSmsSetting.findOneAndUpdate(
    { key: SETTING_KEY },
    {
      $set: {
        enabled,
        outboundEnabled,
        returnEnabled,
        offsets,
        sendTime,
        template,
        senderId,
        updatedBy: session.id,
        updatedByName: session.name,
      },
    },
    { upsert: true, new: true },
  );

  let reconcile: { scheduled: number; created: number; cancelled: number; disabled: boolean } | null = null;
  try {
    reconcile = await reconcileFlightReminderJobs();
  } catch (err) {
    reconcile = null;
    console.error("SMS reconcile failed", err instanceof Error ? err.message : err);
  }

  await recordTravelAudit({
    module: "umrah",
    entityType: "FlightSmsSetting",
    entityId: String(doc._id),
    action: "update",
    summary: `Flight SMS settings saved (automatic sending ${enabled ? "enabled" : "disabled"}, offsets ${offsets.join(", ")}, ${sendTime} Asia/Dhaka)`,
    meta: { enabled, outboundEnabled, returnEnabled, offsets, sendTime },
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({
    data: {
      settings: await getSmsSettingsView(),
      provider: smsProviderStatus(),
      reconcile,
      template: validation,
    },
  });
}
