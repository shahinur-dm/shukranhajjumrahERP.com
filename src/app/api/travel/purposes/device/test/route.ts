import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { getZkTecoStatus, probeZkTecoTcp } from "@/lib/travel/zkteco";
import { TravelSettings } from "@/models/travel";

/**
 * Probe only the already-configured device. The public cloud deployment cannot
 * reach a private office LAN; this reports real TCP evidence and never claims
 * a ZKTeco protocol handshake or synchronization success.
 */
export async function POST() {
  const { session, error } = await requireTravelPermission("travel:zkteco.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const settings = (await TravelSettings.findOne({ key: "default" }).lean()) as Record<string, unknown> | null;
  const host = String(settings?.zktecoHost || "").trim();
  const port = Number(settings?.zktecoPort || 4370);
  if (!host) {
    return NextResponse.json(
      { error: "configuration_required", message: "Save a device IP / host before testing connectivity." },
      { status: 400 },
    );
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return NextResponse.json({ error: "invalid_port", message: "The saved TCP port is invalid; save the configuration again." }, { status: 400 });
  }

  const probe = await probeZkTecoTcp(host, port);
  const now = new Date();
  await TravelSettings.updateOne(
    { key: "default" },
    {
      $set: {
        zktecoLastProbeAt: now,
        zktecoLastProbeOk: probe.reachable,
        zktecoLastProbeMessage: probe.message.slice(0, 300),
        zktecoLastProbeLatencyMs: probe.latencyMs,
        zktecoLastStatus: probe.reachable ? "tcp_reachable_pending_sdk" : "unreachable",
      },
    },
  );

  await recordTravelAudit({
    module: "purposes",
    entityType: "TravelSettings",
    entityId: "default",
    action: "device_connection_tested",
    summary: probe.reachable
      ? `ZKTeco TCP reachability test succeeded for ${host}:${port} (protocol verification pending)`
      : `ZKTeco TCP reachability test failed for ${host}:${port}`,
    actorId: session.id,
    actorName: session.name,
    meta: { reachable: probe.reachable, latencyMs: probe.latencyMs, host, port, message: probe.message.slice(0, 200) },
  });

  return NextResponse.json({ data: await getZkTecoStatus(), probe });
}
