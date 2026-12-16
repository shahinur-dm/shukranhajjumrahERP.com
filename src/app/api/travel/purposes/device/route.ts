import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelAuditLog, TravelSettings } from "@/models/travel";
import { getZkTecoStatus } from "@/lib/travel/zkteco";

const HOST_RX = /^[A-Za-z0-9]([A-Za-z0-9._-]{0,253})$/;
const DEVICE_ACTIONS = ["device_config_updated", "device_connection_tested"];

async function deviceLogs() {
  const rows = (await TravelAuditLog.find({ module: "purposes", entityType: "TravelSettings", action: { $in: DEVICE_ACTIONS } })
    .sort({ createdAt: -1 })
    .limit(20)
    .lean()) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row._id),
    action: String(row.action || ""),
    summary: String(row.summary || ""),
    actorName: String(row.actorName || ""),
    meta: (row.meta && typeof row.meta === "object" ? row.meta : {}) as Record<string, unknown>,
    createdAt: row.createdAt ? new Date(String(row.createdAt)).toISOString() : null,
  }));
}

/** ZKTeco adapter configuration and evidence-based diagnostics (admin-only). */
export async function GET() {
  const { error } = await requireTravelPermission("travel:zkteco.manage");
  if (error) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const [status, logs] = await Promise.all([getZkTecoStatus(), deviceLogs()]);
  return NextResponse.json({ data: status, logs });
}

export async function PUT(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:zkteco.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const body = await req.json().catch(() => ({}));

  const host = String(body.host ?? "").trim();
  if (host && (!HOST_RX.test(host) || host.includes("://"))) {
    return NextResponse.json(
      { error: "invalid_host", message: "Device IP / host must be a plain hostname or IP address (no scheme or path)." },
      { status: 400 },
    );
  }
  const port = Number(body.port ?? 4370);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return NextResponse.json({ error: "invalid_port", message: "TCP port must be a whole number between 1 and 65535." }, { status: 400 });
  }
  const deviceId = String(body.deviceId ?? "").trim().slice(0, 80);
  const enabled = body.enabled === true;
  const commKey = body.commKey !== undefined ? String(body.commKey ?? "").trim() : "";

  const before = (await TravelSettings.findOne({ key: "default" }).lean()) as Record<string, unknown> | null;
  const targetChanged = String(before?.zktecoHost || "") !== host || Number(before?.zktecoPort || 4370) !== port;
  const update: Record<string, unknown> = {
    zktecoHost: host,
    zktecoPort: port,
    zktecoDeviceId: deviceId,
    zktecoEnabled: enabled,
  };
  if (commKey) update.zktecoCommKey = commKey;
  if (targetChanged) {
    // A previous probe belongs to the old target and must not be shown as evidence for the new one.
    update.zktecoLastProbeAt = null;
    update.zktecoLastProbeOk = false;
    update.zktecoLastProbeMessage = "";
    update.zktecoLastProbeLatencyMs = null;
    update.zktecoLastStatus = host ? "pending_verification" : "not_configured";
  }
  await TravelSettings.updateOne({ key: "default" }, { $set: update }, { upsert: true });

  await recordTravelAudit({
    module: "purposes",
    entityType: "TravelSettings",
    entityId: "default",
    action: "device_config_updated",
    summary: `Updated ZKTeco adapter configuration (${host || "no host"}:${port}, enabled=${enabled})`,
    actorId: session.id,
    actorName: session.name,
    meta: { host, port, deviceId, enabled, hasCommKey: Boolean(commKey) },
  });

  const [status, logs] = await Promise.all([getZkTecoStatus(), deviceLogs()]);
  return NextResponse.json({ data: status, logs });
}
