import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { getZkTecoStatus, probeZkTecoTcp } from "@/lib/travel/zkteco";
import { TravelSettings } from "@/models/travel";

export async function GET() {
  const { error } = await requireTravelPermission("travel:zkteco.manage");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();
  const status = await getZkTecoStatus();
  return NextResponse.json({ data: status });
}

export async function POST(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:zkteco.manage");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();
  const body = await req.json().catch(() => ({}));

  if (body.action === "save") {
    await TravelSettings.updateOne(
      { key: "default" },
      {
        $set: {
          zktecoHost: String(body.host || "").trim(),
          zktecoPort: Number(body.port || 4370),
          zktecoDeviceId: String(body.deviceId || "").trim(),
          ...(body.commKey ? { zktecoCommKey: String(body.commKey).trim() } : {}),
          zktecoEnabled: Boolean(body.enabled),
        },
      },
    );
    const status = await getZkTecoStatus();
    return NextResponse.json({ data: status });
  }

  const current = await getZkTecoStatus();
  const host = String(body.host || current.host || "").trim();
  const port = Number(body.port || current.port || 4370);
  const probe = await probeZkTecoTcp(host, port);

  await TravelSettings.updateOne(
    { key: "default" },
    {
      $set: {
        zktecoLastSyncAt: new Date(),
        zktecoLastStatus: probe.reachable ? "tcp_reachable_pending_sdk" : "unreachable",
      },
    },
  );

  return NextResponse.json({
    data: {
      ...(await getZkTecoStatus()),
      probe,
    },
  });
}
