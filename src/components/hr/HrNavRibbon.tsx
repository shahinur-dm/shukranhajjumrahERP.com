"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  CalendarCheck2,
  CalendarClock,
  Database,
  Receipt,
  Trash2,
  Users,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";

const HR_TABS = [
  { href: "/contacts/employees", label: "Employees", icon: Users, accent: "from-sky-500 to-cyan-500" },
  { href: "/hr/attendance", label: "Attendance", icon: CalendarCheck2, accent: "from-emerald-500 to-teal-500" },
  { href: "/hr/leaves", label: "Leaves", icon: CalendarClock, accent: "from-amber-500 to-orange-500" },
  { href: "/hr/payroll", label: "Payroll", icon: Wallet, accent: "from-violet-500 to-indigo-500" },
  { href: "/contacts/payslips", label: "Payslips", icon: Receipt, accent: "from-pink-500 to-rose-500" },
] as const;

export function HrNavRibbon({
  onDemoChanged,
  hasDemoData,
}: {
  onDemoChanged?: (msg: string) => void;
  hasDemoData?: boolean;
}) {
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);

  async function runDemo(action: "seed_demo" | "clear_demo") {
    setBusy(true);
    try {
      const res = await fetch("/api/hr/smart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && onDemoChanged) {
        if (action === "seed_demo") {
          onDemoChanged(
            json.result?.alreadySeeded
              ? "HR demo staff & payroll data is already active."
              : `Loaded smart HR demo (${json.result?.employees || 0} staff, ${json.result?.payslips || 0} payslips, ${json.result?.attendance || 0} attendance logs).`,
          );
        } else {
          onDemoChanged("Cleared HR demo data safely (real records preserved).");
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white/95 p-2 shadow-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        {HR_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all",
                active
                  ? `bg-gradient-to-r ${tab.accent} text-white shadow-sm`
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </Link>
          );
        })}
      </div>

      {onDemoChanged ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runDemo("seed_demo")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 transition hover:bg-sky-100 disabled:opacity-50 cursor-pointer"
          >
            <Database className="h-3.5 w-3.5" />
            {busy ? "Working..." : "Load Demo Data"}
          </button>
          {hasDemoData ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runDemo("clear_demo")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Demo
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
