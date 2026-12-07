"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { PageHeader } from "@/components/ui";
import { BarChart3 } from "lucide-react";

const REPORT_LINKS = [
  { href: "/reports/profit-loss", key: "profitLoss" },
  { href: "/reports/stock", key: "stock" },
  { href: "/reports/expense", key: "expense" },
  { href: "/reports/activity-log", key: "activityLog" },
] as const;

const TRAVEL_REPORT_LINKS = [
  { href: "/travel/finance", en: "Travel Agency Profit & Loss", bn: "ট্রাভেল এজেন্সি লাভ-ক্ষতি ও ভেন্ডর পেমেন্ট" },
  { href: "/travel/agents", en: "Agent Ledger Statements", bn: "এজেন্ট লেজার ও বকেয়া স্টেটমেন্ট" },
  { href: "/travel/vendors", en: "Vendor Payables & Bills", bn: "ভেন্ডর বকেয়া ও বিল রিপোর্ট" },
  { href: "/travel/hajj", en: "Hajj & Installment Ledger", bn: "হজ্জ ও কিস্তি কালেকশন রিপোর্ট" },
] as const;

const TILE_TONES = [
  "bg-[var(--gp-primary-soft)] text-[var(--gp-primary-ink)]",
  "bg-[#ecfdf5] text-[#047857]",
  "bg-[#f6f1ea] text-[var(--gp-secondary-brown)]",
  "bg-[#fffbeb] text-[#b45309]",
  "bg-[#fef2f2] text-[#dc2626]",
  "bg-[var(--gp-secondary)] text-[#38BDF8]",
] as const;

export default function ReportsPage() {
  const t = useTranslations();
  const locale = useLocale();
  const bn = locale === "bn";

  return (
    <div className="reports-premium gp-desk">
      <PageHeader kicker={t("reports.title")} title={t("reports.title")} subtitle={t("reports.drillHint")} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {TRAVEL_REPORT_LINKS.map((r, i) => (
          <Link key={r.href} href={r.href} className="report-tile">
            <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${TILE_TONES[i % TILE_TONES.length]}`}>
              <BarChart3 className="h-4 w-4" />
            </span>
            <p className="mt-2 text-[0.95rem] font-extrabold tracking-tight">{bn ? r.bn : r.en}</p>
            <p className="mt-1 text-[0.78rem] text-muted">{t("dashboard.clickBreakdown")}</p>
          </Link>
        ))}
        {REPORT_LINKS.map((r, i) => (
          <Link key={r.key} href={r.href} className="report-tile">
            <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${TILE_TONES[(i + 2) % TILE_TONES.length]}`}>
              <BarChart3 className="h-4 w-4" />
            </span>
            <p className="mt-2 text-[0.95rem] font-extrabold tracking-tight">{t(`reports.${r.key}`)}</p>
            <p className="mt-1 text-[0.78rem] text-muted">{t("dashboard.clickBreakdown")}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
