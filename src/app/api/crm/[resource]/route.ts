import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { readSession } from "@/lib/auth";
import { canWrite } from "@/lib/rbac";
import { CRM_RESOURCES, isCrmResource } from "@/lib/crm-resources";
import { sanitizeClientAvatarUrl } from "@/lib/crm-images";
import { computeLeadMcpScore } from "@/lib/mcp-crm";
import { Lead, CrmClient, CrmFollowUp, Contact } from "@/models";
import { resolveFollowUpParty, stampLeadNextFollowUp } from "@/lib/crm-follow";

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ resource: string }> },
) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { resource } = await ctx.params;
  if (!isCrmResource(resource)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  await connectDB();
  const handler = CRM_RESOURCES[resource];
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim();
  const limit = Math.min(500, Number(searchParams.get("limit") || 200));
  const filter: Record<string, unknown> = {};

  if (q && handler.search.length) {
    const safe = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const or: Record<string, unknown>[] = handler.search.map((f) => ({ [f]: new RegExp(safe, "i") }));
    if (resource === "followups") {
      const phoneRe = new RegExp(safe, "i");
      const [leads, clients] = await Promise.all([
        Lead.find({ mobile: phoneRe }).select("_id").lean(),
        CrmClient.find({ mobile: phoneRe }).select("_id").lean(),
      ]);
      if (leads.length) or.push({ leadId: { $in: leads.map((row) => row._id) } });
      if (clients.length) {
        or.push({ clientId: { $in: clients.map((row) => row._id) } });
      }
      const houses = await Contact.find({
        type: { $in: ["customer", "both"] },
        $or: [{ name: phoneRe }, { mobile: phoneRe }],
      })
        .select("_id")
        .lean();
      if (houses.length) or.push({ houseId: { $in: houses.map((row) => row._id) } });
    }
    filter.$or = or;
  }

  for (const key of ["status", "rating", "product", "company", "stage", "ownerName"]) {
    const value = searchParams.get(key)?.trim();
    if (value && value !== "all") filter[key] = value;
  }
  const sourceParam = searchParams.get("source")?.trim();
  if (sourceParam && sourceParam !== "all") {
    if (sourceParam === "WhatsApp") {
      filter.source = { $in: ["WhatsApp Organic", "WhatsApp Ads", "WhatsApp"] };
    } else {
      filter.source = sourceParam;
    }
  }
  const fromParam = searchParams.get("from")?.trim();
  const toParam = searchParams.get("to")?.trim();
  if (fromParam || toParam) {
    const createdAtFilter: Record<string, Date> = {};
    if (fromParam) {
      const d = new Date(fromParam);
      if (!Number.isNaN(d.getTime())) createdAtFilter.$gte = startOfDay(d);
    }
    if (toParam) {
      const d = new Date(toParam);
      if (!Number.isNaN(d.getTime())) createdAtFilter.$lte = endOfDay(d);
    }
    if (Object.keys(createdAtFilter).length > 0) filter.createdAt = createdAtFilter;
  }

  const leadId = searchParams.get("leadId")?.trim();
  const clientId = searchParams.get("clientId")?.trim();
  const houseId = searchParams.get("houseId")?.trim();
  const party = searchParams.get("party")?.trim();
  if (resource === "followups") {
    if (leadId) filter.leadId = leadId;
    if (clientId) filter.clientId = clientId;
    if (houseId) {
      const linked = await CrmClient.findOne({ contactId: houseId }).select("_id").lean();
      filter.$or = [{ houseId }, ...(linked ? [{ clientId: linked._id }] : [])];
    } else if (party === "client") {
      filter.$or = [
        { kind: "client" },
        { houseId: { $exists: true, $ne: null } },
        { clientId: { $exists: true, $ne: null } },
      ];
    }
    if (party === "lead" && !leadId && !clientId) {
      filter.$and = [...(Array.isArray(filter.$and) ? filter.$and : []), {
        $or: [{ kind: "lead" }, { kind: { $exists: false } }],
      }];
    }
  }

  if (resource === "followups") {
    const view = searchParams.get("view") || "all";
    const now = new Date();
    const todayStart = startOfDay(now);
    const todayEnd = endOfDay(now);
    const weekEnd = endOfDay(new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000));
    if (view === "overdue") {
      filter.scheduledAt = { $lt: todayStart };
      filter.status = { $nin: ["completed"] };
    } else if (view === "today") {
      filter.scheduledAt = { $gte: todayStart, $lte: todayEnd };
    } else if (view === "upcoming") {
      filter.scheduledAt = { $gt: todayEnd, $lte: weekEnd };
      filter.status = { $nin: ["completed"] };
    } else if (view !== "all") {
      filter.status = view.replace("-", "_");
    }
  }

  const query = handler.model
    .find(filter)
    .sort(resource === "followups" ? { scheduledAt: searchParams.get("sort") === "desc" ? -1 : 1 } : "-createdAt")
    .limit(limit);
  if (resource === "followups") {
    query
      .populate("houseId", "name mobile whatsapp location address avatarUrl mcpPriority balance")
      .populate({
        path: "clientId",
        select: "name mobile company contactId avatarUrl",
        populate: { path: "contactId", select: "mobile whatsapp avatarUrl" },
      })
      .populate("leadId", "name mobile whatsapp status rating avatarUrl mcpScore urgencyLevel");
  }
  const data = await query.lean();
  const total = await handler.model.countDocuments(filter);
  return NextResponse.json({ data, total });
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ resource: string }> },
) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!canWrite(session.role)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const { resource } = await ctx.params;
  if (!isCrmResource(resource)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const body = await req.json();
  for (const field of CRM_RESOURCES[resource].required) {
    if (!body[field]) {
      return NextResponse.json({ error: "validation", field }, { status: 400 });
    }
  }

  await connectDB();
  if (resource === "leads") {
    if (body.avatarUrl !== undefined) body.avatarUrl = sanitizeClientAvatarUrl(body.avatarUrl);
    body.mcpScore = computeLeadMcpScore(body);
    if (!body.urgencyLevel) {
      body.urgencyLevel = body.rating === "hot" ? "high" : "normal";
    }
  }
  const autoFollowHours = Number(body.autoFollowUpHours || 0);
  delete body.autoFollowUpHours;

  if (resource === "followups") {
    if (!body.leadId && !body.clientId && !body.houseId) {
      return NextResponse.json({ error: "party_required" }, { status: 400 });
    }
    const party = await resolveFollowUpParty(body);
    Object.assign(body, party);
  }

  const created = await CRM_RESOURCES[resource].model.create(body);
  if (resource === "leads" && autoFollowHours > 0) {
    const nextAt = new Date(Date.now() + autoFollowHours * 3_600_000);
    await CrmFollowUp.create({
      leadId: created._id,
      leadName: created.name,
      kind: "lead",
      scheduledAt: nextAt,
      status: "scheduled",
      priority: created.rating === "hot" ? "urgent" : "normal",
      channel: created.whatsapp ? "whatsapp" : "call",
      notes: `[MCP Auto] Scheduled follow-up for ${created.product || "inquiry"}`,
    });
    await stampLeadNextFollowUp(String(created._id), nextAt);
  }
  if (resource === "followups" && created.scheduledAt) {
    await stampLeadNextFollowUp(created.leadId ? String(created.leadId) : undefined, created.scheduledAt);
  }
  return NextResponse.json({ data: created }, { status: 201 });
}
