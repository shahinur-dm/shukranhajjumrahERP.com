import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { readSession } from "@/lib/auth";
import { canWrite } from "@/lib/rbac";
import { clearCrmDemoData, seedCrmDemoData } from "@/lib/crm-demo";
import { stampLeadNextFollowUp } from "@/lib/crm-follow";
import { autoScheduleUnassignedLeads, buildMcpAlertCenter } from "@/lib/mcp-crm";
import { CrmFollowUp, Lead } from "@/models";

export async function GET() {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await connectDB();
  const data = await buildMcpAlertCenter();
  return NextResponse.json({ data });
}

export async function POST(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!canWrite(session.role)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  await connectDB();

  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");

  if (action === "auto_schedule_unassigned") {
    const result = await autoScheduleUnassignedLeads();
    const alerts = await buildMcpAlertCenter();
    return NextResponse.json({ ok: true, result, alerts });
  }

  if (action === "escalate_overdue") {
    const cutoff = new Date();
    cutoff.setHours(0, 0, 0, 0);
    const overdue = await CrmFollowUp.find({
      scheduledAt: { $lt: cutoff },
      status: { $nin: ["completed"] },
    });
    for (const f of overdue) {
      f.priority = "urgent";
      await f.save();
      if (f.leadId) {
        await Lead.updateOne(
          { _id: f.leadId, status: "open" },
          { $set: { urgencyLevel: "critical", rating: "hot" } },
        );
      }
    }
    const alerts = await buildMcpAlertCenter();
    return NextResponse.json({ ok: true, escalated: overdue.length, alerts });
  }

  if (action === "complete_followup") {
    const followupId = String(body.followupId || "");
    if (!followupId) return NextResponse.json({ error: "followupId_required" }, { status: 400 });
    const f = await CrmFollowUp.findById(followupId);
    if (!f) return NextResponse.json({ error: "not_found" }, { status: 404 });

    f.status = "completed";
    if (body.note) {
      f.conversations = [
        ...(f.conversations || []),
        { at: new Date(), text: String(body.note).trim(), userName: session.name || session.email || "" },
      ] as never;
    }
    await f.save();

    let nextCreated = null;
    const scheduleNextDays = Number(body.scheduleNextDays || 0);
    if (scheduleNextDays > 0) {
      const nextDate = new Date();
      nextDate.setDate(nextDate.getDate() + scheduleNextDays);
      nextDate.setHours(11, 0, 0, 0);
      nextCreated = await CrmFollowUp.create({
        leadId: f.leadId || undefined,
        leadName: f.leadName || undefined,
        clientId: f.clientId || undefined,
        clientName: f.clientName || undefined,
        houseId: f.houseId || undefined,
        kind: f.kind || "lead",
        scheduledAt: nextDate,
        status: "scheduled",
        priority: "normal",
        channel: f.channel || "call",
        notes: String(body.nextNote || "Automated follow-up scheduled after previous call"),
      });
      if (f.leadId) await stampLeadNextFollowUp(String(f.leadId), nextDate);
    }

    const alerts = await buildMcpAlertCenter();
    return NextResponse.json({ ok: true, data: f, nextCreated, alerts });
  }

  if (action === "snooze_followup") {
    const followupId = String(body.followupId || "");
    if (!followupId) return NextResponse.json({ error: "followupId_required" }, { status: 400 });
    const f = await CrmFollowUp.findById(followupId);
    if (!f) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const nextDate = new Date();
    if (body.preset === "tomorrow") {
      nextDate.setDate(nextDate.getDate() + 1);
      nextDate.setHours(10, 30, 0, 0);
    } else {
      nextDate.setHours(nextDate.getHours() + Number(body.hours || 2));
    }
    f.scheduledAt = nextDate;
    f.status = "scheduled";
    await f.save();
    if (f.leadId) await stampLeadNextFollowUp(String(f.leadId), nextDate);
    const alerts = await buildMcpAlertCenter();
    return NextResponse.json({ ok: true, data: f, alerts });
  }

  if (action === "log_outreach") {
    const followupId = String(body.followupId || "");
    if (!followupId) return NextResponse.json({ error: "followupId_required" }, { status: 400 });
    const f = await CrmFollowUp.findById(followupId);
    if (!f) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const via = body.via === "whatsapp" ? "whatsapp" : "call";
    const summaryText =
      via === "whatsapp"
        ? `Opened WhatsApp chat${body.phone ? ` (${String(body.phone)})` : ""}`
        : `Initiated phone call${body.phone ? ` (${String(body.phone)})` : ""}`;
    f.conversations = [
      ...(f.conversations || []),
      { at: new Date(), text: summaryText, userName: session.name || session.email || "" },
    ] as never;
    if (f.status === "scheduled") {
      f.status = "ongoing";
    }
    f.channel = via;
    await f.save();
    return NextResponse.json({ ok: true, data: f });
  }

  if (action === "call_outcome") {
    const followupId = String(body.followupId || "");
    const outcome = String(body.outcome || "no_answer");
    if (!followupId) return NextResponse.json({ error: "followupId_required" }, { status: 400 });
    const f = await CrmFollowUp.findById(followupId);
    if (!f) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const nextDate = new Date();
    if (outcome === "no_answer") {
      nextDate.setHours(nextDate.getHours() + 4);
      f.scheduledAt = nextDate;
      f.status = "unreachable";
      f.priority = "urgent";
      f.conversations = [
        ...(f.conversations || []),
        {
          at: new Date(),
          text: "[Auto Retry +4h] Call not answered — rescheduled automatic follow-up",
          userName: session.name || session.email || "",
        },
      ] as never;
      await f.save();
      if (f.leadId) await stampLeadNextFollowUp(String(f.leadId), nextDate);
    } else if (outcome === "busy") {
      nextDate.setDate(nextDate.getDate() + 1);
      nextDate.setHours(10, 30, 0, 0);
      f.scheduledAt = nextDate;
      f.status = "scheduled";
      f.conversations = [
        ...(f.conversations || []),
        {
          at: new Date(),
          text: "[Auto Tomorrow] Client busy — rescheduled for tomorrow 10:30 AM",
          userName: session.name || session.email || "",
        },
      ] as never;
      await f.save();
      if (f.leadId) await stampLeadNextFollowUp(String(f.leadId), nextDate);
    }
    const alerts = await buildMcpAlertCenter();
    return NextResponse.json({ ok: true, data: f, alerts });
  }

  if (action === "seed_demo") {
    const result = await seedCrmDemoData();
    const alerts = await buildMcpAlertCenter();
    return NextResponse.json({ ok: true, result, alerts });
  }

  if (action === "clear_demo") {
    const result = await clearCrmDemoData();
    const alerts = await buildMcpAlertCenter();
    return NextResponse.json({ ok: true, result, alerts });
  }

  return NextResponse.json({ error: "unknown_action" }, { status: 400 });
}
