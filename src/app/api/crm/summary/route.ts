import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { readSession } from "@/lib/auth";
import { Lead, CrmFollowUp, CrmDeal, CrmCampaign, CrmClient, User } from "@/models";

const WA_SOURCES = ["WhatsApp Organic", "WhatsApp Ads", "WhatsApp"];

export async function GET(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await connectDB();

  const sp = req.nextUrl.searchParams;
  const ownerName = sp.get("ownerName")?.trim();
  const from = sp.get("from")?.trim();
  const to = sp.get("to")?.trim();

  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date(now);
  todayEnd.setHours(23, 59, 59, 999);
  const weekEnd = new Date(todayEnd.getTime() + 7 * 24 * 60 * 60 * 1000);

  const leadFilter: Record<string, unknown> = {};
  if (ownerName && ownerName !== "all") {
    leadFilter.ownerName = ownerName;
  }
  if (from || to) {
    const createdAt: Record<string, Date> = {};
    if (from) {
      const d = new Date(from);
      if (!Number.isNaN(d.getTime())) {
        d.setHours(0, 0, 0, 0);
        createdAt.$gte = d;
      }
    }
    if (to) {
      const d = new Date(to);
      if (!Number.isNaN(d.getTime())) {
        d.setHours(23, 59, 59, 999);
        createdAt.$lte = d;
      }
    }
    if (Object.keys(createdAt).length > 0) leadFilter.createdAt = createdAt;
  }

  const waBaseFilter: Record<string, unknown> = {
    ...leadFilter,
    source: { $in: WA_SOURCES },
  };

  const [
    leadTotal,
    leadOpen,
    leadWon,
    leadLost,
    hot,
    warm,
    cold,
    followTotal,
    followOverdue,
    followToday,
    followUpcoming,
    dealTotal,
    dealValue,
    campaignTotal,
    clientTotal,
    recentLeads,
    overdueFollows,
    recentDeals,
    waTotal,
    waToday,
    waOrganic,
    waAds,
    waHot,
    waConverted,
    waLeadIds,
    activeUsers,
    distinctOwners,
  ] = await Promise.all([
    Lead.countDocuments(leadFilter),
    Lead.countDocuments({ ...leadFilter, status: "open" }),
    Lead.countDocuments({ ...leadFilter, status: "won" }),
    Lead.countDocuments({ ...leadFilter, status: "lost" }),
    Lead.countDocuments({ ...leadFilter, rating: "hot" }),
    Lead.countDocuments({ ...leadFilter, rating: "warm" }),
    Lead.countDocuments({ ...leadFilter, rating: "cold" }),
    CrmFollowUp.countDocuments(),
    CrmFollowUp.countDocuments({
      scheduledAt: { $lt: todayStart },
      status: { $nin: ["completed"] },
    }),
    CrmFollowUp.countDocuments({ scheduledAt: { $gte: todayStart, $lte: todayEnd } }),
    CrmFollowUp.countDocuments({
      scheduledAt: { $gt: todayEnd, $lte: weekEnd },
      status: { $nin: ["completed"] },
    }),
    CrmDeal.countDocuments(),
    CrmDeal.aggregate([{ $group: { _id: null, total: { $sum: "$value" } } }]),
    CrmCampaign.countDocuments(),
    CrmClient.countDocuments(),
    Lead.find(leadFilter).sort("-createdAt").limit(8).lean(),
    CrmFollowUp.find({
      scheduledAt: { $lt: todayStart },
      status: { $nin: ["completed"] },
    })
      .sort("scheduledAt")
      .limit(8)
      .lean(),
    CrmDeal.find().sort("-updatedAt").limit(8).lean(),
    Lead.countDocuments(waBaseFilter),
    Lead.countDocuments({
      ...waBaseFilter,
      createdAt: { $gte: todayStart, $lte: todayEnd },
    }),
    Lead.countDocuments({
      ...leadFilter,
      $or: [
        { source: "WhatsApp Organic" },
        { source: "WhatsApp", "adReferral.ctwaClid": { $in: [null, ""] } },
      ],
    }),
    Lead.countDocuments({
      ...leadFilter,
      source: "WhatsApp Ads",
    }),
    Lead.countDocuments({ ...waBaseFilter, rating: "hot" }),
    Lead.countDocuments({ ...waBaseFilter, status: "won" }),
    Lead.find(waBaseFilter).select("_id").lean(),
    User.find({ isActive: { $ne: false } }).select("name").sort({ name: 1 }).lean(),
    Lead.distinct("ownerName"),
  ]);

  const waPendingFollowUps =
    waLeadIds.length > 0
      ? await CrmFollowUp.countDocuments({
          leadId: { $in: waLeadIds.map((l) => l._id) },
          status: { $nin: ["completed"] },
        })
      : 0;

  const waConversionRate =
    waTotal > 0 ? Math.round((waConverted / waTotal) * 1000) / 10 : 0;

  const ownerSet = new Set<string>();
  for (const u of activeUsers) if (u.name) ownerSet.add(String(u.name));
  for (const o of distinctOwners) if (typeof o === "string" && o.trim()) ownerSet.add(o.trim());

  const dealsByStage = await CrmDeal.aggregate([{ $group: { _id: "$stage", count: { $sum: 1 }, value: { $sum: "$value" } } }]);

  return NextResponse.json({
    data: {
      leads: { total: leadTotal, open: leadOpen, won: leadWon, lost: leadLost, hot, warm, cold },
      whatsapp: {
        total: waTotal,
        today: waToday,
        organic: waOrganic,
        ads: waAds,
        hot: waHot,
        pendingFollowUps: waPendingFollowUps,
        converted: waConverted,
        conversionRate: waConversionRate,
      },
      owners: Array.from(ownerSet).sort(),
      followups: {
        total: followTotal,
        overdue: followOverdue,
        today: followToday,
        upcoming: followUpcoming,
      },
      deals: { total: dealTotal, value: dealValue[0]?.total || 0, byStage: dealsByStage },
      campaigns: { total: campaignTotal },
      clients: { total: clientTotal },
      recentLeads,
      overdueFollows,
      recentDeals,
    },
  });
}
