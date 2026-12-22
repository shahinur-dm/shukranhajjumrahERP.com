import { NextRequest, NextResponse } from "next/server";
import { requireMinRole } from "@/lib/rbac";
import { seedAirTicketsDemoData } from "@/lib/travel/air-ticket-demo";
import { resetShukranDemoData, runShukranDemoSeed } from "@/lib/travel/demo-seeder";

export async function POST(req: NextRequest) {
  const { session, error } = await requireMinRole("admin");
  if (error || !session) return error!;

  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === "reset") {
      const res = await resetShukranDemoData();
      return NextResponse.json({ ok: true, ...res });
    }
    if (body.action === "seed_air_tickets") {
      const res = await seedAirTicketsDemoData({
        actorId: session.id,
        actorName: session.name || "System Admin",
        resetDemo: Boolean(body.reset),
      });
      return NextResponse.json(res);
    }
    const result = await runShukranDemoSeed({
      dryRun: Boolean(body.dryRun),
      reset: Boolean(body.reset),
      autoIfEmpty: Boolean(body.autoIfEmpty),
      confirmIsolatedDemo: Boolean(body.confirmIsolatedDemo),
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "demo_seed_failed";
    const status = message.includes("unsafe_environment_blocked") ? 403 : 500;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
