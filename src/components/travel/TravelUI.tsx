"use client";

import { BRAND } from "@/lib/brand";
import { DualBrandLogos } from "@/components/BrandLogo";
import { cn } from "@/lib/utils";

export function moneyTk(amount: unknown) {
  const n = Number(amount) || 0;
  return `৳${n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function fmtDate(value: unknown) {
  if (!value) return "—";
  const d = new Date(value as string | Date);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function newIdempotencyKey(prefix = "trv") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const BADGE_STYLES: Record<string, string> = {
  paid: "bg-emerald-50 text-emerald-700 border-emerald-200",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  valid: "bg-emerald-50 text-emerald-700 border-emerald-200",
  received: "bg-emerald-50 text-emerald-700 border-emerald-200",
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  open: "bg-emerald-50 text-emerald-700 border-emerald-200",

  partial: "bg-amber-50 text-amber-800 border-amber-200",
  in_progress: "bg-[#F0F9FF] text-[#0284C7] border-[#BAE6FD]",
  expiring_soon: "bg-amber-50 text-amber-800 border-amber-200",
  returned: "bg-slate-100 text-slate-700 border-slate-300",
  full: "bg-amber-50 text-amber-800 border-amber-200",

  unpaid: "bg-rose-50 text-rose-700 border-rose-200",
  rejected: "bg-rose-50 text-rose-700 border-rose-200",
  expired: "bg-rose-50 text-rose-700 border-rose-200",
  not_received: "bg-rose-50 text-rose-700 border-rose-200",
  inactive: "bg-slate-100 text-slate-600 border-slate-200",
  cancelled: "bg-rose-50 text-rose-700 border-rose-200",

  pending: "bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]",
};

export function TravelStatusBadge({
  status,
  label,
}: {
  status: string;
  label?: string;
}) {
  const key = String(status || "pending").toLowerCase();
  const text = label || key.replace(/_/g, " ");
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.7rem] font-bold uppercase tracking-wide whitespace-nowrap",
        BADGE_STYLES[key] || BADGE_STYLES.pending,
      )}
    >
      {text}
    </span>
  );
}

export function TravelPrintLetterhead({
  title,
  subtitle,
  centerTitle,
  centerSubtitle,
}: {
  title?: string;
  subtitle?: string;
  centerTitle?: string;
  centerSubtitle?: string;
}) {
  return (
    <div className="hidden print:block mb-4">
      <div className="flex items-center justify-between gap-4 border-b-2 border-[#0B0F19] pb-3">
        <div className="flex items-center">
          <DualBrandLogos size="invoice" className="h-14 w-auto bg-white" />
        </div>
        <div className="text-right">
          {title ? (
            <>
              <p className="text-sm font-extrabold text-[#0B0F19]">{BRAND.company}</p>
              <p className="text-base font-extrabold uppercase text-[#0B0F19]">{title}</p>
              {subtitle ? <p className="text-xs text-[#475569]">{subtitle}</p> : null}
            </>
          ) : (
            <>
              <p className="text-base font-extrabold tracking-tight text-[#0B0F19]">{BRAND.company}</p>
              <p className="text-[11px] font-semibold text-[#0284C7]">{BRAND.documentTagline}</p>
            </>
          )}
          <p className="text-[11px] text-[#475569]">Printed: {fmtDate(new Date())}</p>
        </div>
      </div>
      {centerTitle ? (
        <div className="mt-3 text-center">
          <h1 className="text-lg font-black uppercase tracking-wide text-[#0B0F19]">{centerTitle}</h1>
          {centerSubtitle ? <p className="text-xs font-semibold text-[#475569]">{centerSubtitle}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
