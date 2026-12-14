import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { readSession } from "@/lib/auth";
import { smsProviderStatus, processFlightSmsJobs, reconcileFlightReminderJobs } from "@/lib/travel/sms";

/**
 * Server-side scheduler endpoint for flight SMS reminders.
 * Authorised either by the Vercel Cron secret (Authorization: Bearer <CRON_SECRET>)
 * or by an authenticated administrator (manual run). Never publicly open.
 */
async function handle(req: NextRequest) {
  const secret = String(process.env.CRON_SECRET || "");
  let allowed = false;
  if (secret) {
    const header = req.headers.get("authorization") || "";
    allowed = header === `Bearer ${secret}` || req.headers.get("x-cron-secret") === secret;
  }
  if (!allowed) {
    try {
      const session = await readSession();
      allowed = Boolean(session && session.role === "admin");
    } catch {
      allowed = false;
    }
  }
  if (!allowed) {
    return NextResponse.json(
      {
        error: secret ? "unauthorized" : "cron_not_configured",
        message: secret
          ? "Invalid scheduler credentials."
          : "Set CRON_SECRET in the deployment environment (and a scheduler) to enable scheduled SMS processing.",
      },
      { status: secret ? 401 : 503 },
    );
  }

  await connectDB();
  let reconcile: unknown;
  let processing: unknown;
  try {
    reconcile = await reconcileFlightReminderJobs();
  } catch (err) {
    reconcile = { error: err instanceof Error ? err.message : "reconcile_failed" };
  }
  try {
    processing = await processFlightSmsJobs(25);
  } catch (err) {
    processing = { error: err instanceof Error ? err.message : "process_failed" };
  }

  return NextResponse.json({
    data: {
      reconcile,
      process: processing,
      provider: smsProviderStatus(),
      ranAt: new Date().toISOString(),
      timezone: "Asia/Dhaka",
    },
  });
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}
