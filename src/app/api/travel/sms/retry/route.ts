import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { FlightSmsJob } from "@/models/travel";

/** Manually re-queues an eligible failed reminder (bounded attempts). */
export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:umrah.view");
  if (error || !session) return error!;
  if (session.role !== "admin") {
    return NextResponse.json({ error: "forbidden", message: "Only an administrator can retry a failed SMS." }, { status: 403 });
  }
  await connectDB();
  const body = await req.json();
  const jobId = String(body.jobId || "");
  const job = await FlightSmsJob.findById(jobId);
  if (!job) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (job.status !== "failed") {
    return NextResponse.json({ error: "not_eligible", message: "Only failed reminders can be retried." }, { status: 400 });
  }
  if (Number(job.attempts || 0) >= 6) {
    return NextResponse.json({ error: "retry_limit", message: "Retry limit reached for this reminder." }, { status: 400 });
  }
  job.status = "scheduled";
  job.scheduledAt = new Date();
  job.lastError = "";
  await job.save();

  await recordTravelAudit({
    module: "umrah",
    entityType: "FlightSmsJob",
    entityId: String(job._id),
    action: "retry",
    summary: `Retry queued for SMS reminder ${job.flightNumber} → ${job.passengerName}`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: { requeued: true } });
}
