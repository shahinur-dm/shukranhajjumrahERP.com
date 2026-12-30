"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  CalendarClock,
  ClipboardList,
  Compass,
  Globe,
  Landmark,
  Plane,
  Receipt,
  ShieldAlert,
  Stethoscope,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatBDT } from "@/lib/utils";

export type TravelDashboardPayload = {
  canViewFinance: boolean;
  kpis: {
    totalPassengers: number;
    passengerDelta: number | null;
    umrahGroupsTotal: number;
    activeUmrahGroups: number;
    upcomingUmrahGroups: number;
    hajjPilgrims: number;
    totalAgents: number;
    activeAgents: number;
    totalVendors: number;
    totalInvoices: number;
    totalInvoicedAmount: number;
    invoiceDelta: number | null;
    customerCollections: number;
    collectionsDelta: number | null;
    customerOutstanding: number;
    vendorOutstanding: number | null;
    vendorTotalCost: number | null;
    vendorPaid: number | null;
    operatingExpenses: number | null;
    totalExpenses?: number | null;
    expenseEntryCount?: number;
    agentDue?: number | null;
    agentsWithDueCount?: number;
    cashBalance?: number | null;
    bankBalance?: number | null;
    mobileBalance?: number | null;
    activeBankCount?: number;
    totalCashAndBankBalance?: number | null;
    grossProfit: number | null;
    netProfit: number | null;
    dailyRevenue: number;
    monthlyRevenue: number;
    passportAlerts: number;
    expiredPassports: number;
    expiringSoonPassports: number;
    medicalAlerts?: number;
    medicalExpired?: number;
    medicalExpiringSoon?: number;
    pendingWorkCount?: number;
    pendingWorkPassengers?: number;
    pendingWorkOverdue?: number;
    knownDestinationCountries?: number;
    assignedDestinationPassengers?: number;
  };
  sparklines: {
    passengers: { date: string; value: number }[];
    invoices: { date: string; value: number }[];
    collections: { date: string; value: number }[];
  };
  charts: {
    financialSeries: {
      date: string;
      revenue: number;
      collections: number;
      vendorCost: number;
      expenses: number;
    }[];
    serviceDistribution: { code: string; name: string; total: number; count: number }[];
    customerPaymentStatus: { status: string; total: number; count: number }[];
    vendorPaymentStatus: { status: string; total: number; count: number }[];
    monthlyPassengerGrowth: { month: string; count: number }[];
  };
  widgets: {
    upcomingUmrahGroups: {
      _id: string;
      groupCode: string;
      groupName: string;
      travelMonth: string;
      departureDate?: string;
      packageName: string;
      occupiedSeats: number;
      paxLimit: number;
      availableSeats: number;
      status: string;
    }[];
    upcomingHajjInstallments: {
      registrationId: string;
      passengerName: string;
      paxCode: string;
      seasonTitle: string;
      title: string;
      dueDate: string;
      balance: number;
      overdue: boolean;
    }[];
    upcomingFlights: {
      invoiceId: string;
      invoiceNo: string;
      passengerName: string;
      airline: string;
      pnr: string;
      route: string;
      flightDate: string;
    }[];
    pendingTasks: Record<string, { pending: number; inProgress: number }>;
  };
};

type KpiCardDef = {
  id: string;
  title: string;
  value: string;
  sub: string;
  href: string;
  accent: string;
  pastel: string;
  border: string;
  icon: LucideIcon;
  delta?: number | null;
  spark?: { date: string; value: number }[];
  isNegative?: boolean;
};

const SERVICE_COLORS = [
  "#2563EB",
  "#059669",
  "#C99536",
  "#7C3AED",
  "#0891B2",
  "#EA580C",
  "#DB2777",
  "#0F766E",
];

const PAYMENT_STATUS_COLORS: Record<string, string> = {
  paid: "#15803D",
  partial: "#D97706",
  unpaid: "#DC2626",
};

function fmtMoney(n: number, locale: string) {
  return formatBDT(Number(n) || 0, locale).replace(/\.00$/, "");
}

function shortAxis(n: number) {
  const v = Number(n) || 0;
  const a = Math.abs(v);
  if (a >= 1e7) return `${(v / 1e7).toFixed(1)}Cr`;
  if (a >= 1e5) return `${(v / 1e5).toFixed(1)}L`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(0)}k`;
  return String(Math.round(v));
}

export function TravelDashboardSection({
  data,
  locale,
}: {
  data: TravelDashboardPayload;
  locale: string;
}) {
  const bn = locale === "bn";
  const k = data.kpis;
  const netProfitVal = k.netProfit ?? 0;
  const netNegative = netProfitVal < 0;

  const cards: KpiCardDef[] = [
    {
      id: "pax",
      title: bn ? "মোট যাত্রী" : "Total Passengers",
      value: String(k.totalPassengers),
      sub: bn
        ? `সক্রিয় ওমরাহ গ্রুপ ${k.activeUmrahGroups}টি`
        : `${k.activeUmrahGroups} active Umrah batches`,
      href: "/travel/passengers",
      accent: "#2563EB",
      pastel: "#EFF6FF",
      border: "#BFDBFE",
      icon: Users,
      delta: k.passengerDelta,
      spark: data.sparklines.passengers,
    },
    {
      id: "umrah",
      title: bn ? "ওমরাহ গ্রুপ" : "Umrah Groups",
      value: String(k.umrahGroupsTotal),
      sub: bn
        ? `${k.upcomingUmrahGroups}টি আসন্ন গ্রুপ বুকিং চলছে`
        : `${k.upcomingUmrahGroups} upcoming & active groups`,
      href: "/travel/umrah",
      accent: "#059669",
      pastel: "#ECFDF5",
      border: "#A7F3D0",
      icon: Compass,
    },
    {
      id: "hajj",
      title: bn ? "হজ্জ যাত্রী" : "Hajj Pilgrims",
      value: String(k.hajjPilgrims),
      sub: bn
        ? `আসন্ন কিস্তি ${data.widgets.upcomingHajjInstallments.length}টি`
        : `${data.widgets.upcomingHajjInstallments.length} active installment tracks`,
      href: "/travel/hajj",
      accent: "#C99536",
      pastel: "#FFFBEB",
      border: "#FDE68A",
      icon: Landmark,
    },
    {
      id: "agents",
      title: bn ? "সক্রিয় এজেন্ট" : "Active Agents",
      value: String(k.activeAgents),
      sub: bn ? `মোট পার্টনার ${k.totalAgents} জন` : `${k.totalAgents} total local & foreign`,
      href: "/travel/agents",
      accent: "#7C3AED",
      pastel: "#F5F3FF",
      border: "#DDD6FE",
      icon: UserCheck,
    },
    {
      id: "invoices",
      title: bn ? "মোট ইনভয়েস" : "Total Invoices",
      value: fmtMoney(k.totalInvoicedAmount, locale),
      sub: bn
        ? `${k.totalInvoices}টি ইনভয়েস · আজ ${fmtMoney(k.dailyRevenue, locale)}`
        : `${k.totalInvoices} invoices · Monthly ${fmtMoney(k.monthlyRevenue, locale)}`,
      href: "/travel/invoices",
      accent: "#0891B2",
      pastel: "#ECFEFF",
      border: "#A5F3FC",
      icon: Receipt,
      delta: k.invoiceDelta,
      spark: data.sparklines.invoices,
    },
    {
      id: "collections",
      title: bn ? "গ্রাহক আদায়" : "Customer Collections",
      value: fmtMoney(k.customerCollections, locale),
      sub: bn ? "নগদ ও ব্যাংক রসিদ" : "Verified cash & bank receipts",
      href: "/travel/finance",
      accent: "#15803D",
      pastel: "#F0FDF4",
      border: "#BBF7D0",
      icon: Wallet,
      delta: k.collectionsDelta,
      spark: data.sparklines.collections,
    },
    {
      id: "custDue",
      title: bn ? "গ্রাহক বকেয়া" : "Customer Outstanding",
      value: fmtMoney(k.customerOutstanding, locale),
      sub: bn ? "প্রাপ্য হিসাব (Receivable)" : "Pending receivable balance",
      href: "/travel/invoices",
      accent: "#DC2626",
      pastel: "#FEF2F2",
      border: "#FECACA",
      icon: AlertCircle,
    },
    ...(data.canViewFinance
      ? [
          {
            id: "vendorDue",
            title: bn ? "ভেন্ডর বকেয়া" : "Vendor Outstanding",
            value: fmtMoney(k.vendorOutstanding || 0, locale),
            sub: bn
              ? `${k.totalVendors}টি ভেন্ডর · মোট বিল ${fmtMoney(k.vendorTotalCost || 0, locale)}`
              : `${k.totalVendors} vendors · Billed ${fmtMoney(k.vendorTotalCost || 0, locale)}`,
            href: "/travel/vendors",
            accent: "#EA580C",
            pastel: "#FFF7ED",
            border: "#FED7AA",
            icon: Building2,
          } satisfies KpiCardDef,
          {
            id: "netProfit",
            title: bn ? "নিট মুনাফা" : "Net Profit",
            value: fmtMoney(netProfitVal, locale),
            sub: bn
              ? `মোট মুনাফা ${fmtMoney(k.grossProfit || 0, locale)}`
              : `Gross Profit ${fmtMoney(k.grossProfit || 0, locale)}`,
            href: "/travel/finance",
            accent: netNegative ? "#DC2626" : "#0F766E",
            pastel: netNegative ? "#FEF2F2" : "#F0FDFA",
            border: netNegative ? "#FECACA" : "#99F6E4",
            icon: netNegative ? TrendingDown : TrendingUp,
            isNegative: netNegative,
          } satisfies KpiCardDef,
        ]
      : []),
    {
      id: "alerts",
      title: "Passport Alerts",
      value: String(k.passportAlerts),
      sub: `${k.expiredPassports} expired · ${k.expiringSoonPassports} expiring <6m`,
      href: "/travel/passengers?expiry=expiring_soon",
      accent: "#DB2777",
      pastel: "#FDF2F8",
      border: "#FBCFE8",
      icon: ShieldAlert,
    },
    {
      id: "medicalAlerts",
      title: "Medical Expiry",
      value: String(k.medicalAlerts ?? 0),
      sub: `${k.medicalExpired ?? 0} expired · ${k.medicalExpiringSoon ?? 0} expiring <60d`,
      href: "/travel/passengers?medicalExpiry=all_alerts",
      accent: "#0891B2",
      pastel: "#ECFEFF",
      border: "#A5F3FC",
      icon: Stethoscope,
    },
    {
      id: "pendingWork",
      title: "Pending Work",
      value: String(k.pendingWorkCount ?? 0),
      sub:
        (k.pendingWorkOverdue ?? 0) > 0
          ? `${k.pendingWorkPassengers ?? 0} pax affected · ${k.pendingWorkOverdue} overdue`
          : `${k.pendingWorkPassengers ?? 0} pax affected · Active tasks`,
      href: "/travel/pending-work",
      accent: "#D97706",
      pastel: "#FFFBEB",
      border: "#FDE68A",
      icon: ClipboardList,
    },
    {
      id: "byCountry",
      title: "Passenger by Country",
      value: String(k.knownDestinationCountries ?? 0),
      sub: `${k.assignedDestinationPassengers ?? 0} assigned pax · Search by destination`,
      href: "/travel/passengers/by-country",
      accent: "#0369A1",
      pastel: "#E0F2FE",
      border: "#BAE6FD",
      icon: Globe,
    },
    ...(data.canViewFinance
      ? [
          {
            id: "agentDue",
            title: bn ? "এজেন্ট বকেয়া" : "Agent Due",
            value: fmtMoney(k.agentDue ?? 0, locale),
            sub: bn
              ? `${k.agentsWithDueCount ?? 0} জন এজেন্ট · ওপেনিং ও বিল বকেয়া`
              : `${k.agentsWithDueCount ?? 0} agent(s) with due · Opening + Bills`,
            href: "/travel/agents",
            accent: "#E11D48",
            pastel: "#FFF1F2",
            border: "#FECDD3",
            icon: UserCheck,
          } satisfies KpiCardDef,
          {
            id: "totalExpenses",
            title: bn ? "মোট খরচ" : "Total Expenses",
            value: fmtMoney(k.totalExpenses ?? k.operatingExpenses ?? 0, locale),
            sub: bn
              ? `${k.expenseEntryCount ?? 0}টি এন্ট্রি · বেতন ও অফিস খরচ`
              : `${k.expenseEntryCount ?? 0} entries · Payroll & Office`,
            href: "/expenses",
            accent: "#B45309",
            pastel: "#FFFBEB",
            border: "#FDE68A",
            icon: TrendingDown,
          } satisfies KpiCardDef,
          {
            id: "cashBankBalance",
            title: bn ? "মোট নগদ ও ব্যাংক ব্যালেন্স" : "Total Cash & Bank Balance",
            value: fmtMoney(k.totalCashAndBankBalance ?? 0, locale),
            sub: bn
              ? `নগদ ${fmtMoney(k.cashBalance ?? 0, locale)} · ব্যাংক ${fmtMoney(k.bankBalance ?? 0, locale)}`
              : `Cash ${fmtMoney(k.cashBalance ?? 0, locale)} · Bank ${fmtMoney(k.bankBalance ?? 0, locale)}${(k.mobileBalance ?? 0) !== 0 ? ` · Mobile ${fmtMoney(k.mobileBalance ?? 0, locale)}` : ""}`,
            href: "/travel/finance#bank-accounts",
            accent: "#0284C7",
            pastel: "#F0F9FF",
            border: "#BAE6FD",
            icon: Landmark,
          } satisfies KpiCardDef,
        ]
      : []),
  ];

  const tooltipStyle = {
    borderRadius: 10,
    border: "1px solid #E2E8F0",
    backgroundColor: "#FFFFFF",
    fontSize: 12,
  };

  const taskLabels: { key: string; en: string; bn: string; color: string }[] = [
    { key: "medical", en: "Medical", bn: "মেডিকেল", color: "#2563EB" },
    { key: "ttc", en: "TTC", bn: "টিটিসি", color: "#7C3AED" },
    { key: "finger", en: "Fingerprint", bn: "ফিঙ্গার", color: "#0891B2" },
    { key: "clearance", en: "Clearance", bn: "ক্লিয়ারেন্স", color: "#059669" },
    { key: "ticket", en: "Air Ticket", bn: "টিকেট", color: "#C99536" },
  ];

  return (
    <section className="shk-dash-wrap space-y-4">
      {/* 10 Colorful Semantic KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          const hasSpark = (card.spark?.length || 0) >= 2;
          return (
            <Link
              key={card.id}
              href={card.href}
              className="shk-kpi-card group"
              style={{
                backgroundColor: card.pastel,
                borderColor: card.border,
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <span
                  className="shk-kpi-icon"
                  style={{ backgroundColor: card.accent, color: "#FFFFFF" }}
                >
                  <Icon className="h-4 w-4" />
                </span>
                {card.delta !== undefined && card.delta !== null ? (
                  <span
                    className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      card.delta >= 0
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-red-100 text-red-700"
                    }`}
                  >
                    {card.delta >= 0 ? (
                      <ArrowUpRight className="h-3 w-3" />
                    ) : (
                      <ArrowDownRight className="h-3 w-3" />
                    )}
                    {Math.abs(card.delta)}%
                  </span>
                ) : null}
              </div>

              <div className="mt-2.5 flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[#475569]">
                    {card.title}
                  </p>
                  <p
                    className={`mt-0.5 truncate text-xl font-extrabold tracking-tight tabular-nums ${
                      card.isNegative ? "text-[#DC2626]" : "text-[#0F172A]"
                    }`}
                  >
                    {card.value}
                  </p>
                </div>

                {hasSpark ? (
                  <div className="h-9 w-20 shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={card.spark}>
                        <Area
                          type="monotone"
                          dataKey="value"
                          stroke={card.accent}
                          strokeWidth={2}
                          fill={card.accent}
                          fillOpacity={0.18}
                          dot={false}
                          isAnimationActive={false}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                ) : null}
              </div>

              <p className="mt-1.5 truncate text-[11px] font-semibold text-[#64748B]">
                {card.sub}
              </p>
            </Link>
          );
        })}
      </div>

      {/* Revenue vs Cost & Expenses + Service Distribution */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="dash-panel lg:col-span-7">
          <div className="dash-panel-head">
            <div>
              <h2>{bn ? "রাজস্ব, আদায় ও ব্যয়ের তুলনা" : "Revenue, Collections vs Direct Cost"}</h2>
              <p className="text-xs text-[#64748B]">
                {bn
                  ? `আজকের বিল: ${fmtMoney(k.dailyRevenue, locale)} · চলতি মাস: ${fmtMoney(k.monthlyRevenue, locale)}`
                  : `Today: ${fmtMoney(k.dailyRevenue, locale)} · This month: ${fmtMoney(k.monthlyRevenue, locale)}`}
              </p>
            </div>
            <Link href="/travel/finance" className="dash-link">
              {bn ? "লাভ-ক্ষতি রিপোর্ট" : "P&L Ledger"}
            </Link>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.charts.financialSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="shkRevGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0891B2" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#0891B2" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="shkColGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#15803D" stopOpacity={0.26} />
                    <stop offset="100%" stopColor="#15803D" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 6" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} width={48} tickFormatter={shortAxis} />
                <Tooltip formatter={(v) => fmtMoney(Number(v || 0), locale)} contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="revenue" name={bn ? "ইনভয়েস বিক্রয়" : "Invoiced"} stroke="#0891B2" strokeWidth={2} fill="url(#shkRevGrad)" dot={false} />
                <Area type="monotone" dataKey="collections" name={bn ? "গ্রাহক আদায়" : "Collected"} stroke="#15803D" strokeWidth={2} fill="url(#shkColGrad)" dot={false} />
                {data.canViewFinance ? (
                  <Area type="monotone" dataKey="vendorCost" name={bn ? "ভেন্ডর খরচ" : "Vendor Cost"} stroke="#EA580C" strokeWidth={1.8} fill="none" dot={false} />
                ) : null}
                {data.canViewFinance ? (
                  <Area type="monotone" dataKey="expenses" name={bn ? "অফিস খরচ" : "Expenses"} stroke="#7C3AED" strokeWidth={1.6} fill="none" dot={false} />
                ) : null}
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-[11px] font-semibold text-[#64748B]">
            <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#0891B2]" /> {bn ? "ইনভয়েস বিক্রয়" : "Invoiced Revenue"}</span>
            <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#15803D]" /> {bn ? "নগদ/ব্যাংক আদায়" : "Collections"}</span>
            {data.canViewFinance ? (
              <>
                <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#EA580C]" /> {bn ? "ভেন্ডর বিল" : "Vendor Cost"}</span>
                <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#7C3AED]" /> {bn ? "খরচ ও বেতন" : "Expenses"}</span>
              </>
            ) : null}
          </div>
        </div>

        <div className="dash-panel lg:col-span-5">
          <div className="dash-panel-head">
            <h2>{bn ? "সেবাভিত্তিক বিক্রয় বিভাজন" : "Service-Wise Invoice Mix"}</h2>
            <Link href="/travel/invoices" className="dash-link">
              {bn ? "সব ইনভয়েস" : "Invoices"}
            </Link>
          </div>
          <div className="dash-split">
            <div className="dash-chart-sm">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.charts.serviceDistribution}
                    dataKey="total"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={34}
                    outerRadius={54}
                    paddingAngle={2}
                    stroke="#fff"
                    strokeWidth={2}
                  >
                    {data.charts.serviceDistribution.map((_, idx) => (
                      <Cell key={idx} fill={SERVICE_COLORS[idx % SERVICE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => fmtMoney(Number(v || 0), locale)} contentStyle={tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="dash-legend">
              {data.charts.serviceDistribution.slice(0, 7).map((row, idx) => (
                <li key={row.code}>
                  <i style={{ background: SERVICE_COLORS[idx % SERVICE_COLORS.length] }} />
                  <span className="truncate">{row.name} ({row.count})</span>
                  <b>{fmtMoney(row.total, locale)}</b>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Passenger Growth + Payment Statuses + Pending Processing Tasks */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="dash-panel lg:col-span-5">
          <div className="dash-panel-head">
            <h2>{bn ? "মাসিক যাত্রী প্রবৃদ্ধি" : "Monthly Passenger Growth"}</h2>
            <Link href="/travel/passengers" className="dash-link">
              {bn ? "পাসপোর্ট তালিকা" : "Passengers"}
            </Link>
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.charts.monthlyPassengerGrowth} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 6" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="count" name={bn ? "যাত্রী সংখ্যা" : "Passengers"} fill="#0EA5E9" radius={[6, 6, 2, 2]} barSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="dash-panel lg:col-span-4">
          <div className="dash-panel-head">
            <h2>{bn ? "পেমেন্ট স্ট্যাটাস" : "Payment Status Overview"}</h2>
          </div>
          <div className="space-y-3 text-xs">
            <div>
              <p className="mb-1.5 font-bold text-[#0F172A]">{bn ? "গ্রাহক ইনভয়েস স্ট্যাটাস" : "Customer Invoices"}</p>
              <div className="space-y-1.5">
                {data.charts.customerPaymentStatus.map((row) => {
                  const pct = k.totalInvoicedAmount > 0 ? Math.round((row.total / k.totalInvoicedAmount) * 100) : 0;
                  const clr = PAYMENT_STATUS_COLORS[row.status] || "#0284C7";
                  return (
                    <div key={row.status}>
                      <div className="flex justify-between font-semibold">
                        <span className="capitalize">{row.status} ({row.count})</span>
                        <span>{fmtMoney(row.total, locale)} ({pct}%)</span>
                      </div>
                      <div className="mt-0.5 h-2 w-full overflow-hidden rounded-full bg-[#F0F9FF]">
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: clr }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {data.canViewFinance && data.charts.vendorPaymentStatus.length > 0 ? (
              <div className="border-t border-[#E2E8F0] pt-2.5">
                <p className="mb-1.5 font-bold text-[#0F172A]">{bn ? "ভেন্ডর বিল স্ট্যাটাস" : "Vendor Bills"}</p>
                <div className="space-y-1.5">
                  {data.charts.vendorPaymentStatus.map((row) => {
                    const tot = k.vendorTotalCost || 0;
                    const pct = tot > 0 ? Math.round((row.total / tot) * 100) : 0;
                    const clr = PAYMENT_STATUS_COLORS[row.status] || "#EA580C";
                    return (
                      <div key={row.status}>
                        <div className="flex justify-between font-semibold">
                          <span className="capitalize">{row.status} ({row.count})</span>
                          <span>{fmtMoney(row.total, locale)} ({pct}%)</span>
                        </div>
                        <div className="mt-0.5 h-2 w-full overflow-hidden rounded-full bg-[#F0F9FF]">
                          <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: clr }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="dash-panel lg:col-span-3">
          <div className="dash-panel-head">
            <h2>{bn ? "বাকি প্রসেসিং কাজ" : "Pending Processing"}</h2>
            <Link href="/travel/passengers" className="dash-link">
              {bn ? "টাস্ক" : "Tasks"}
            </Link>
          </div>
          <div className="space-y-2 text-xs">
            {taskLabels.map((tl) => {
              const c = data.widgets.pendingTasks[tl.key] || { pending: 0, inProgress: 0 };
              return (
                <div key={tl.key} className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2">
                  <span className="flex items-center gap-2 font-bold text-[#0F172A]">
                    <i className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: tl.color }} />
                    {bn ? tl.bn : tl.en}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800">{c.inProgress} {bn ? "চলমান" : "prog"}</span>
                    <span className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-700">{c.pending} {bn ? "বাকি" : "pend"}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Operational Lists: Upcoming Umrah, Hajj Installments & Upcoming Flights */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="dash-panel">
          <div className="dash-panel-head">
            <h2 className="flex items-center gap-1.5">
              <Compass className="h-4 w-4 text-[#059669]" />
              {bn ? "আসন্ন ওমরাহ গ্রুপ" : "Upcoming Umrah Groups"}
            </h2>
            <Link href="/travel/umrah" className="dash-link">{bn ? "সব দেখুন" : "View all"}</Link>
          </div>
          <div className="space-y-2 text-xs">
            {data.widgets.upcomingUmrahGroups.slice(0, 5).map((g) => {
              const pct = Math.min(100, Math.round((g.occupiedSeats / Math.max(1, g.paxLimit)) * 100));
              return (
                <div key={g._id} className="rounded-lg border border-[#E2E8F0] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-bold text-[#0F172A]">{g.groupName}</span>
                    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                      {g.occupiedSeats}/{g.paxLimit}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#64748B]">{g.groupCode} · {g.travelMonth}</p>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F0F9FF]">
                    <div className="h-full rounded-full bg-[#059669]" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="dash-panel">
          <div className="dash-panel-head">
            <h2 className="flex items-center gap-1.5">
              <CalendarClock className="h-4 w-4 text-[#0EA5E9]" />
              {bn ? "আসন্ন ও বকেয়া হজ্জ কিস্তি" : "Upcoming & Overdue Hajj Installments"}
            </h2>
            <Link href="/travel/hajj" className="dash-link">{bn ? "হজ্জ ডেস্ক" : "Hajj Desk"}</Link>
          </div>
          <div className="space-y-2 text-xs">
            {data.widgets.upcomingHajjInstallments.slice(0, 5).map((inst) => (
              <div key={`${inst.registrationId}-${inst.title}`} className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] p-2.5">
                <div className="min-w-0">
                  <p className="truncate font-bold text-[#0F172A]">{inst.passengerName}</p>
                  <p className="text-[11px] text-[#64748B]">{inst.title} · {String(inst.dueDate).slice(0, 10)}</p>
                </div>
                <div className="text-right">
                  <p className="font-bold text-[#0F172A]">{fmtMoney(inst.balance, locale)}</p>
                  <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${inst.overdue ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>
                    {inst.overdue ? (bn ? "মেয়াদোত্তীর্ণ" : "Overdue") : (bn ? "আসন্ন" : "Due Soon")}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="dash-panel">
          <div className="dash-panel-head">
            <h2 className="flex items-center gap-1.5">
              <Plane className="h-4 w-4 text-[#0EA5E9]" />
              {bn ? "ফ্লাইট ও টিকেট সূচি" : "Recent & Upcoming Flights"}
            </h2>
            <Link href="/travel/invoices?purposeCode=air_ticket" className="dash-link">{bn ? "টিকেট" : "Tickets"}</Link>
          </div>
          <div className="space-y-2 text-xs">
            {data.widgets.upcomingFlights.slice(0, 5).map((f) => (
              <Link
                key={f.invoiceId}
                href={`/travel/invoices/${f.invoiceId}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] p-2.5 transition hover:border-[#0EA5E9]"
              >
                <div className="min-w-0">
                  <p className="truncate font-bold text-[#0F172A]">{f.passengerName}</p>
                  <p className="text-[11px] text-[#64748B]">{f.airline} · PNR: {f.pnr}</p>
                </div>
                <div className="text-right">
                  <span className="rounded bg-[#E0F2FE] px-2 py-0.5 text-[11px] font-bold text-[#0284C7]">{f.route}</span>
                  <p className="mt-0.5 text-[11px] text-[#64748B]">{f.flightDate || "—"}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
