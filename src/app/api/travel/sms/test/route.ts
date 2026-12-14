import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  estimateSmsSegments,
  getSmsSettingsView,
  normalizeBdMobile,
  renderSmsTemplate,
  sendSmsMessage,
  smsProviderConfig,
  validateSmsTemplate,
} from "@/lib/travel/sms";

/** Sends a single explicitly authorised test SMS. Does not enable automation. */
export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:umrah.view");
  if (error || !session) return error!;
  if (session.role !== "admin") {
    return NextResponse.json({ error: "forbidden", message: "Only an administrator can send a test SMS." }, { status: 403 });
  }
  await connectDB();
  const body = await req.json();
  const recipient = normalizeBdMobile(body.to);
  if (!recipient) {
    return NextResponse.json({ error: "invalid_mobile", message: "Enter a valid Bangladeshi mobile number for the test." }, { status: 400 });
  }
  if (body.confirm !== true) {
    return NextResponse.json({ error: "confirmation_required", message: "Confirm the recipient and message before sending." }, { status: 400 });
  }
  const raw = String(body.message || "").trim();
  if (!raw) return NextResponse.json({ error: "invalid_message", message: "Enter a message to send." }, { status: 400 });
  if (raw.length > 600) return NextResponse.json({ error: "message_too_long" }, { status: 400 });

  let message = raw;
  if (body.useTemplate !== false) {
    const settings = await getSmsSettingsView();
    const validation = validateSmsTemplate(settings.template);
    if (!validation.ok) {
      return NextResponse.json({ error: "invalid_template", message: "The saved template is invalid." }, { status: 400 });
    }
    try {
      message = renderSmsTemplate(settings.template, {
        passengerName: "Test Passenger",
        flightNumber: "TEST-FLIGHT",
        airline: "Test Airline",
        flightDate: new Date().toISOString().slice(0, 10),
        flightTime: "09:00 AM",
        departureAirport: "DAC",
        arrivalAirport: "JED",
        route: "DAC → JED",
        groupName: "Test Group",
      });
    } catch {
      return NextResponse.json({ error: "template_variables_unresolved", message: "The template contains unresolved variables." }, { status: 400 });
    }
  }

  if (!smsProviderConfig().configured) {
    return NextResponse.json(
      { error: "sms_not_configured", message: "SMS provider is not configured. Set SMS_PROVIDER, SMS_API_URL and SMS_API_KEY on the server." },
      { status: 400 },
    );
  }

  try {
    const result = await sendSmsMessage({ to: recipient, message });
    await recordTravelAudit({
      module: "umrah",
      entityType: "FlightSmsSetting",
      entityId: "flight",
      action: "test_sms",
      summary: `Test SMS sent to ${recipient.slice(0, 4)}*****${recipient.slice(-2)}`,
      meta: { segments: estimateSmsSegments(message), providerMessageId: result.providerMessageId },
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: { sent: true, providerMessageId: result.providerMessageId, status: result.status, segments: estimateSmsSegments(message), message } });
  } catch (err) {
    const code = err instanceof Error ? err.message : "provider_error";
    return NextResponse.json(
      { error: code, message: code === "provider_timeout" ? "Provider timed out — delivery status unknown." : `Test SMS failed (${code}).` },
      { status: 502 },
    );
  }
}
