import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { AgentLedgerEntry, Passenger, TravelAgent } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:agents.view");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();

  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim();
  const agentType = sp.get("agentType") || "";
  const status = sp.get("status") || "";

  const filter: Record<string, unknown> = { isDeleted: false };
  if (q) {
    filter.$or = [
      { name: { $regex: q, $options: "i" } },
      { agentCode: { $regex: q, $options: "i" } },
      { phone: { $regex: q, $options: "i" } },
      { country: { $regex: q, $options: "i" } },
    ];
  }
  if (agentType) filter.agentType = agentType;
  if (status) filter.status = status;

  const agents = await TravelAgent.find(filter).sort({ createdAt: -1 }).lean();
  const agentIds = agents.map((a) => a._id);

  const [paxCounts, ledgerAgg] = await Promise.all([
    agentIds.length
      ? Passenger.aggregate([
          { $match: { isDeleted: false, agentId: { $in: agentIds } } },
          { $group: { _id: "$agentId", count: { $sum: 1 } } },
        ])
      : [],
    agentIds.length
      ? AgentLedgerEntry.aggregate([
          { $match: { agentId: { $in: agentIds } } },
          {
            $group: {
              _id: "$agentId",
              totalBill: { $sum: "$debit" },
              totalCollected: { $sum: "$credit" },
            },
          },
        ])
      : [],
  ]);

  const paxMap = new Map<string, number>();
  for (const row of paxCounts) paxMap.set(String(row._id), Number(row.count || 0));

  const ledgerMap = new Map<string, { totalBill: number; totalCollected: number }>();
  for (const row of ledgerAgg) {
    ledgerMap.set(String(row._id), {
      totalBill: roundMoney(row.totalBill || 0),
      totalCollected: roundMoney(row.totalCollected || 0),
    });
  }

  const data = agents.map((agent) => {
    const agg = ledgerMap.get(String(agent._id)) || { totalBill: 0, totalCollected: 0 };
    const opening = roundMoney(agent.openingBalance || 0);
    const totalBilling = roundMoney(opening + agg.totalBill);
    const net = roundMoney(totalBilling - agg.totalCollected);
    return {
      ...agent,
      totalPassengers: paxMap.get(String(agent._id)) || 0,
      totalBilling,
      totalCollected: agg.totalCollected,
      outstandingBalance: net > 0 ? net : 0,
      advanceBalance: net < 0 ? Math.abs(net) : 0,
    };
  });

  // Also return summary for Direct & Walk-in clients
  const [directWalkInPax, directWalkInLedger] = await Promise.all([
    Passenger.aggregate([
      { $match: { isDeleted: false, clientType: { $in: ["direct", "walk_in"] } } },
      { $group: { _id: "$clientType", count: { $sum: 1 } } },
    ]),
    AgentLedgerEntry.aggregate([
      { $match: { clientType: { $in: ["direct", "walk_in"] } } },
      {
        $group: {
          _id: "$clientType",
          totalBill: { $sum: "$debit" },
          totalCollected: { $sum: "$credit" },
        },
      },
    ]),
  ]);

  return NextResponse.json({
    data,
    builtInClients: {
      direct: {
        passengers: directWalkInPax.find((r) => r._id === "direct")?.count || 0,
        totalBilling: roundMoney(directWalkInLedger.find((r) => r._id === "direct")?.totalBill || 0),
        totalCollected: roundMoney(directWalkInLedger.find((r) => r._id === "direct")?.totalCollected || 0),
      },
      walk_in: {
        passengers: directWalkInPax.find((r) => r._id === "walk_in")?.count || 0,
        totalBilling: roundMoney(directWalkInLedger.find((r) => r._id === "walk_in")?.totalBill || 0),
        totalCollected: roundMoney(directWalkInLedger.find((r) => r._id === "walk_in")?.totalCollected || 0),
      },
    },
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:agents.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  const name = String(body.name || "").trim();
  const phone = String(body.phone || "").trim();
  if (!name || !phone) {
    return NextResponse.json({ error: "validation_error", message: "Agent name and phone are required." }, { status: 400 });
  }

  const agentType = body.agentType === "foreign" ? "foreign" : "local";
  const agentCode = await nextTravelCode("travel_agent_code", "AGT");

  const created = await TravelAgent.create({
    agentCode,
    name,
    agentType,
    country: String(body.country || (agentType === "local" ? "Bangladesh" : "")).trim(),
    address: String(body.address || "").trim(),
    phone,
    whatsapp: String(body.whatsapp || "").trim(),
    email: String(body.email || "").trim(),
    contactPerson: String(body.contactPerson || "").trim(),
    status: body.status === "inactive" ? "inactive" : "active",
    openingBalance: roundMoney(body.openingBalance || 0),
    notes: String(body.notes || "").trim(),
    createdBy: session.id,
    updatedBy: session.id,
  });

  await recordTravelAudit({
    module: "agents",
    entityType: "TravelAgent",
    entityId: String(created._id),
    action: "create",
    summary: `Created ${agentType} agent ${name} (${agentCode})`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: created }, { status: 201 });
}
