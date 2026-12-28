"use client";

import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Briefcase,
  Building2,
  CreditCard,
  FileSpreadsheet,
  Plane,
  Receipt,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";

const REPORT_CARDS = [
  {
    href: "/reports/profit-loss",
    title: "Consolidated Profit & Loss",
    desc: "Live Umrah, Hajj, Air Ticket, Vendor Bill, Operating Expense & Payroll Payslip P&L.",
    icon: TrendingUp,
    gradient: "from-emerald-500 to-teal-600",
    border: "border-emerald-200",
    bg: "from-emerald-50 to-white",
  },
  {
    href: "/expenses",
    title: "Expenses & Overhead Ledger",
    desc: "Operating bills, trip direct costs, recurring expenses & auto-synced Salary slips.",
    icon: CreditCard,
    gradient: "from-rose-500 to-pink-600",
    border: "border-rose-200",
    bg: "from-rose-50 to-white",
  },
  {
    href: "/contacts/payslips",
    title: "Payroll & Payslip Register",
    desc: "Monthly staff salaries, attendance/OT deductions, disbursements & A4 payslips.",
    icon: Briefcase,
    gradient: "from-violet-500 to-indigo-600",
    border: "border-violet-200",
    bg: "from-violet-50 to-white",
  },
  {
    href: "/travel/finance",
    title: "Vendor Pay, Cash & Bank P&L",
    desc: "Real-time Cash in Hand & Bank account ledgers, vendor settlements & travel accounting.",
    icon: Building2,
    gradient: "from-sky-500 to-blue-600",
    border: "border-sky-200",
    bg: "from-sky-50 to-white",
  },
  {
    href: "/travel/air-tickets",
    title: "Air Tickets & Profit Analytics",
    desc: "Airline sales, consolidator payables, refund retention & passenger pre-flight dues.",
    icon: Plane,
    gradient: "from-cyan-500 to-sky-600",
    border: "border-cyan-200",
    bg: "from-cyan-50 to-white",
  },
  {
    href: "/travel/agents",
    title: "Agent Ledger Statements",
    desc: "Local & foreign agent commissions, opening balances & outstanding agent dues.",
    icon: Users,
    gradient: "from-amber-500 to-orange-500",
    border: "border-amber-200",
    bg: "from-amber-50 to-white",
  },
  {
    href: "/travel/due-list",
    title: "Master Due & Flight List",
    desc: "Passenger receivables, flight schedule balances & group invoice reconciliation.",
    icon: FileSpreadsheet,
    gradient: "from-indigo-500 to-purple-600",
    border: "border-indigo-200",
    bg: "from-indigo-50 to-white",
  },
  {
    href: "/travel/financial-reports",
    title: "GL Trial Balance & Aging",
    desc: "Double-entry journals, AR/AP aging buckets & chart of accounts balance sheet.",
    icon: BarChart3,
    gradient: "from-slate-700 to-slate-900",
    border: "border-slate-200",
    bg: "from-slate-50 to-white",
  },
  {
    href: "/reports/activity-log",
    title: "Audit & Activity Trail",
    desc: "System-wide security, payment, invoice and approval audit timestamps.",
    icon: Activity,
    gradient: "from-teal-500 to-emerald-600",
    border: "border-teal-200",
    bg: "from-teal-50 to-white",
  },
] as const;

export default function ReportsPage() {
  return (
    <div className="gp-desk space-y-4">
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-5 text-white shadow-[0_18px_40px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #102847 50%, #241938 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #10B981 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-sky-300">
              <Sparkles className="h-3.5 w-3.5" /> SHUKRAN INTELLIGENCE · EXECUTIVE REPORTS HUB
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight !text-white">Financial &amp; Operational Reports</h1>
            <p className="mt-1 text-xs text-slate-300">
              Real-time Profit &amp; Loss, Expenses, Payroll Payslips, Air Ticket Margins, and Ledger Audits.
            </p>
          </div>
          <Link
            href="/reports/profit-loss"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-4 text-xs font-bold text-white shadow-lg shadow-emerald-500/25 hover:brightness-110"
          >
            <Receipt className="h-4 w-4" /> Open Live Profit &amp; Loss
          </Link>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {REPORT_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.href}
              href={card.href}
              className={`group flex flex-col justify-between rounded-2xl border ${card.border} bg-gradient-to-br ${card.bg} p-4 shadow-sm transition hover:shadow-md`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${card.gradient} text-white shadow-sm`}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <ArrowUpRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-slate-900" />
                </div>
                <h2 className="mt-3 text-base font-extrabold text-slate-900">{card.title}</h2>
                <p className="mt-1 text-xs text-slate-600">{card.desc}</p>
              </div>
              <p className="mt-3 text-[11px] font-extrabold text-sky-700 group-hover:underline">
                Open Report →
              </p>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
