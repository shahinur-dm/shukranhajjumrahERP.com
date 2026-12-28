import { Contact, CrmDeal, CrmFollowUp, Lead } from "@/models";

export type McpAlertSeverity = "critical" | "urgent" | "high";

export type McpAlertItem = {
  id: string;
  severity: McpAlertSeverity;
  category: "overdue_followup" | "today_followup" | "hot_unscheduled" | "high_value_deal" | "receivable_client";
  title: string;
  subtitle: string;
  partyName: string;
  mobile?: string;
  avatarUrl?: string;
  dueAt?: string;
  overdueLabel?: string;
  followupId?: string;
  leadId?: string;
  houseId?: string;
  href: string;
};

export function computeLeadMcpScore(lead: {
  rating?: string;
  status?: string;
  mobile?: string;
  email?: string;
  whatsapp?: string;
  estimatedBudget?: number;
  nextFollowUp?: Date | string | null;
}) {
  if (lead.status === "won") return 100;
  if (lead.status === "lost") return 15;
  let score = lead.rating === "hot" ? 68 : lead.rating === "warm" ? 48 : 30;
  if (lead.mobile) score += 8;
  if (lead.whatsapp || lead.email) score += 5;
  if (Number(lead.estimatedBudget || 0) >= 100_000) score += 10;
  else if (Number(lead.estimatedBudget || 0) > 0) score += 5;
  if (lead.nextFollowUp) {
    const dt = new Date(lead.nextFollowUp).getTime();
    if (!Number.isNaN(dt)) {
      if (dt >= Date.now() - 86_400_000) score += 9;
      else score += 4;
    }
  }
  return Math.min(99, Math.max(10, score));
}

function formatOverdueDuration(scheduledAt: Date, now: Date) {
  const diffMs = Math.max(0, now.getTime() - scheduledAt.getTime());
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m overdue`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h overdue`;
  const days = Math.floor(hrs / 24);
  return `${days}d overdue`;
}

export async function buildMcpAlertCenter() {
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date(now);
  todayEnd.setHours(23, 59, 59, 999);

  const [overdueFollows, todayFollows, hotUnscheduled, highDeals, urgentCustomers, openLeadsCount] =
    await Promise.all([
      CrmFollowUp.find({
        scheduledAt: { $lt: todayStart },
        status: { $nin: ["completed"] },
      })
        .populate("leadId", "name mobile avatarUrl rating")
        .populate("houseId", "name mobile avatarUrl balance")
        .populate("clientId", "name mobile avatarUrl contactId")
        .sort({ scheduledAt: 1 })
        .limit(12)
        .lean(),
      CrmFollowUp.find({
        scheduledAt: { $gte: todayStart, $lte: todayEnd },
        status: { $nin: ["completed"] },
      })
        .populate("leadId", "name mobile avatarUrl rating")
        .populate("houseId", "name mobile avatarUrl balance")
        .populate("clientId", "name mobile avatarUrl contactId")
        .sort({ scheduledAt: 1 })
        .limit(12)
        .lean(),
      Lead.find({
        status: "open",
        rating: "hot",
        $or: [{ nextFollowUp: null }, { nextFollowUp: { $exists: false } }],
      })
        .sort({ updatedAt: -1 })
        .limit(8)
        .lean(),
      CrmDeal.find({
        stage: { $in: ["prospect", "qualified", "proposal", "negotiation"] },
        value: { $gte: 100000 },
      })
        .sort({ value: -1 })
        .limit(5)
        .lean(),
      Contact.find({
        type: { $in: ["customer", "both"] },
        isActive: true,
        $or: [{ mcpPriority: "urgent" }, { balance: { $gt: 0 } }],
      })
        .select("name mobile avatarUrl balance mcpPriority")
        .sort({ balance: -1 })
        .limit(6)
        .lean(),
      Lead.countDocuments({ status: "open" }),
    ]);

  const alerts: McpAlertItem[] = [];

  for (const row of overdueFollows) {
    const leadObj = typeof row.leadId === "object" && row.leadId ? (row.leadId as { _id?: unknown; name?: string; mobile?: string; avatarUrl?: string }) : null;
    const houseObj = typeof row.houseId === "object" && row.houseId ? (row.houseId as { _id?: unknown; name?: string; mobile?: string; avatarUrl?: string }) : null;
    const clientObj = typeof row.clientId === "object" && row.clientId ? (row.clientId as { _id?: unknown; name?: string; mobile?: string; avatarUrl?: string; contactId?: unknown }) : null;
    const partyName = houseObj?.name || clientObj?.name || leadObj?.name || row.clientName || row.leadName || "Follow-up";
    const mobile = houseObj?.mobile || clientObj?.mobile || leadObj?.mobile || "";
    const avatarUrl = houseObj?.avatarUrl || clientObj?.avatarUrl || leadObj?.avatarUrl || "";
    const sched = new Date(row.scheduledAt);
    alerts.push({
      id: `overdue-${String(row._id)}`,
      severity: "critical",
      category: "overdue_followup",
      title: `Overdue callback: ${partyName}`,
      subtitle: row.notes || "Scheduled follow-up missed — immediate call required",
      partyName,
      mobile,
      avatarUrl,
      dueAt: sched.toISOString(),
      overdueLabel: formatOverdueDuration(sched, now),
      followupId: String(row._id),
      leadId: leadObj?._id ? String(leadObj._id) : undefined,
      houseId: houseObj?._id ? String(houseObj._id) : undefined,
      href: houseObj?._id ? `/crm/client-followups/${String(houseObj._id)}` : "/crm/followups?view=overdue",
    });
  }

  for (const row of todayFollows) {
    const leadObj = typeof row.leadId === "object" && row.leadId ? (row.leadId as { _id?: unknown; name?: string; mobile?: string; avatarUrl?: string }) : null;
    const houseObj = typeof row.houseId === "object" && row.houseId ? (row.houseId as { _id?: unknown; name?: string; mobile?: string; avatarUrl?: string }) : null;
    const clientObj = typeof row.clientId === "object" && row.clientId ? (row.clientId as { _id?: unknown; name?: string; mobile?: string; avatarUrl?: string }) : null;
    const partyName = houseObj?.name || clientObj?.name || leadObj?.name || row.clientName || row.leadName || "Follow-up";
    const mobile = houseObj?.mobile || clientObj?.mobile || leadObj?.mobile || "";
    const avatarUrl = houseObj?.avatarUrl || clientObj?.avatarUrl || leadObj?.avatarUrl || "";
    const sched = new Date(row.scheduledAt);
    const isPastDueTime = sched.getTime() < now.getTime();
    alerts.push({
      id: `today-${String(row._id)}`,
      severity: isPastDueTime || row.priority === "urgent" ? "critical" : "urgent",
      category: "today_followup",
      title: `${isPastDueTime ? "Urgent today" : "Due today"}: ${partyName}`,
      subtitle: row.notes || "Scheduled action for today",
      partyName,
      mobile,
      avatarUrl,
      dueAt: sched.toISOString(),
      overdueLabel: isPastDueTime ? "Due now" : "Today",
      followupId: String(row._id),
      leadId: leadObj?._id ? String(leadObj._id) : undefined,
      houseId: houseObj?._id ? String(houseObj._id) : undefined,
      href: houseObj?._id ? `/crm/client-followups/${String(houseObj._id)}` : "/crm/followups?view=today",
    });
  }

  for (const lead of hotUnscheduled) {
    alerts.push({
      id: `hot-${String(lead._id)}`,
      severity: "urgent",
      category: "hot_unscheduled",
      title: `Hot lead without follow-up: ${lead.name}`,
      subtitle: `${lead.product || "Package inquiry"} · Click Auto-Schedule to assign callback`,
      partyName: lead.name,
      mobile: lead.mobile || "",
      avatarUrl: lead.avatarUrl || "",
      overdueLabel: "Unscheduled",
      leadId: String(lead._id),
      href: `/crm/followups?leadId=${String(lead._id)}&add=1`,
    });
  }

  for (const deal of highDeals) {
    alerts.push({
      id: `deal-${String(deal._id)}`,
      severity: "high",
      category: "high_value_deal",
      title: `High-value deal in ${deal.stage}: ${deal.title}`,
      subtitle: `${deal.clientName || deal.leadName || "Client"} · ৳${Number(deal.value || 0).toLocaleString("en-IN")}`,
      partyName: deal.clientName || deal.leadName || deal.title,
      overdueLabel: `৳${Number(deal.value || 0).toLocaleString("en-IN")}`,
      href: "/crm/deals",
    });
  }

  const criticalCount = alerts.filter((a) => a.severity === "critical").length;
  const urgentCount = alerts.filter((a) => a.severity === "urgent").length;
  const highCount = alerts.filter((a) => a.severity === "high").length;
  const penalty = Math.min(60, criticalCount * 12 + hotUnscheduled.length * 8);
  const automationHealthPct = Math.max(40, 100 - penalty);

  return {
    alerts: alerts.slice(0, 15),
    counts: {
      total: alerts.length,
      critical: criticalCount,
      urgent: urgentCount,
      high: highCount,
      overdueFollowups: overdueFollows.length,
      todayFollowups: todayFollows.length,
      hotUnscheduled: hotUnscheduled.length,
      urgentCustomers: urgentCustomers.length,
      openLeads: openLeadsCount,
    },
    automationHealthPct,
    generatedAt: now.toISOString(),
  };
}

export async function autoScheduleUnassignedLeads() {
  const now = new Date();
  const candidates = await Lead.find({
    status: "open",
    $or: [{ nextFollowUp: null }, { nextFollowUp: { $exists: false } }],
  }).limit(50);

  let created = 0;
  for (const lead of candidates) {
    const rating = String(lead.rating || "warm");
    const scheduled = new Date(now);
    if (rating === "hot") {
      scheduled.setHours(scheduled.getHours() + 2);
    } else if (rating === "warm") {
      scheduled.setDate(scheduled.getDate() + 1);
      scheduled.setHours(11, 0, 0, 0);
    } else {
      scheduled.setDate(scheduled.getDate() + 3);
      scheduled.setHours(11, 30, 0, 0);
    }

    await CrmFollowUp.create({
      leadId: lead._id,
      leadName: lead.name,
      kind: "lead",
      scheduledAt: scheduled,
      status: "scheduled",
      priority: rating === "hot" ? "urgent" : rating === "warm" ? "high" : "normal",
      channel: lead.whatsapp ? "whatsapp" : "call",
      notes: `[MCP Auto-Scheduled] Initial ${rating} lead callback for ${lead.product || "package inquiry"}`,
    });

    lead.nextFollowUp = scheduled;
    lead.mcpScore = computeLeadMcpScore({
      rating: lead.rating,
      status: lead.status,
      mobile: lead.mobile,
      email: lead.email,
      whatsapp: lead.whatsapp,
      estimatedBudget: lead.estimatedBudget,
      nextFollowUp: scheduled,
    });
    lead.urgencyLevel = rating === "hot" ? "critical" : rating === "warm" ? "high" : "normal";
    await lead.save();
    created += 1;
  }
  return { scheduledCount: created };
}
