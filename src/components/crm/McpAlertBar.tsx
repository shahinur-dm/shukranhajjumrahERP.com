"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BellRing,
  Bot,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  MessageCircle,
  Phone,
  Sparkles,
  Zap,
} from "lucide-react";
import { ClientAvatar } from "@/components/crm/ClientAvatar";
import { buildFollowUpWhatsAppMessage, buildTelUrl, buildWhatsAppUrl } from "@/lib/crm-contact-links";
import type { McpAlertItem } from "@/lib/mcp-crm";

type McpPayload = {
  alerts: McpAlertItem[];
  counts: {
    total: number;
    critical: number;
    urgent: number;
    high: number;
    overdueFollowups: number;
    todayFollowups: number;
    hotUnscheduled: number;
    urgentCustomers: number;
    openLeads: number;
  };
  automationHealthPct: number;
};

export function McpAlertBar({
  onActionComplete,
  defaultExpanded = false,
}: {
  onActionComplete?: () => void;
  defaultExpanded?: boolean;
}) {
  const [data, setData] = useState<McpPayload | null>(null);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [busyId, setBusyId] = useState("");
  const [toast, setToast] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/crm/mcp");
      if (!res.ok) return;
      const json = await res.json();
      if (json.data) {
        setData(json.data as McpPayload);
      }
    } catch {
      /* silent */
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function runAction(payload: Record<string, unknown>, label: string, key = "global") {
    setBusyId(key);
    setToast("");
    try {
      const res = await fetch("/api/crm/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        if (json.alerts) setData(json.alerts as McpPayload);
        else await load();
        setToast(label);
        onActionComplete?.();
      }
    } finally {
      setBusyId("");
    }
  }

  if (!data) return null;

  const urgentTotal = data.counts.critical + data.counts.urgent;

  return (
    <div className="no-print overflow-hidden rounded-2xl border border-[#BAE6FD] bg-gradient-to-r from-[#0B1120] via-[#0F172A] to-[#132A4A] text-white shadow-[0_14px_34px_rgba(14,165,233,0.16)]">
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#0EA5E9] to-[#8B5CF6] text-white shadow-sm">
            <Bot className="h-4 w-4" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold tracking-wide text-[#38BDF8]">
                MCP CRM AUTOMATION
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300 border border-emerald-400/30">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Health {data.automationHealthPct}%
              </span>
            </div>
            <p className="text-[11px] text-[#CBD5E1]">
              {urgentTotal > 0
                ? `${data.counts.critical} critical · ${data.counts.urgent} due today / unscheduled hot leads`
                : "All follow-ups & hot leads are on schedule."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {data.counts.overdueFollowups > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 text-[11px] font-extrabold text-rose-200 animate-pulse">
              <BellRing className="h-3 w-3" /> {data.counts.overdueFollowups} Overdue
            </span>
          ) : null}
          {data.counts.todayFollowups > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 text-[11px] font-extrabold text-amber-200">
              <Clock className="h-3 w-3" /> {data.counts.todayFollowups} Today
            </span>
          ) : null}
          {data.counts.hotUnscheduled > 0 ? (
            <button
              type="button"
              disabled={busyId === "auto"}
              onClick={() =>
                void runAction(
                  { action: "auto_schedule_unassigned" },
                  "Auto-scheduled callbacks for unassigned open leads!",
                  "auto",
                )
              }
              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-[#0EA5E9] to-[#6366F1] px-2.5 py-1 text-[11px] font-extrabold text-white shadow-sm hover:opacity-95 cursor-pointer disabled:opacity-60"
            >
              <Zap className="h-3 w-3" />
              {busyId === "auto"
                ? "Scheduling..."
                : `Auto-Schedule (${data.counts.hotUnscheduled} Hot)`}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/15 cursor-pointer"
          >
            <AlertTriangle className="h-3 w-3 text-amber-300" />
            Alerts ({data.alerts.length})
            {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
        </div>
      </div>

      {toast ? (
        <div className="border-t border-white/10 bg-emerald-500/15 px-4 py-1.5 text-[11px] font-bold text-emerald-200">
          <Sparkles className="mr-1 inline h-3 w-3" />
          {toast}
        </div>
      ) : null}

      {expanded ? (
        <div className="border-t border-white/10 bg-[#0B1120]/70 px-4 py-3">
          {data.alerts.length === 0 ? (
            <p className="text-xs text-[#94A3B8]">
              Zero urgent alerts right now. All leads and clients have healthy schedules.
            </p>
          ) : (
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {data.alerts.slice(0, 6).map((alert) => {
                const badgeCls =
                  alert.severity === "critical"
                    ? "bg-rose-500/20 text-rose-200 border-rose-400/40"
                    : alert.severity === "urgent"
                      ? "bg-amber-500/20 text-amber-200 border-amber-400/40"
                      : "bg-violet-500/20 text-violet-200 border-violet-400/40";
                return (
                  <div
                    key={alert.id}
                    className="flex items-start justify-between gap-2.5 rounded-xl border border-white/10 bg-white/[0.06] p-2.5"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <ClientAvatar name={alert.partyName} avatarUrl={alert.avatarUrl} size="sm" ring={false} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full border px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${badgeCls}`}>
                            {alert.overdueLabel || alert.severity}
                          </span>
                          <Link href={alert.href} className="truncate text-xs font-bold text-white hover:text-[#38BDF8] hover:underline">
                            {alert.partyName}
                          </Link>
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-[#CBD5E1]">{alert.subtitle}</p>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {alert.mobile ? (
                            <>
                              <a
                                href={buildTelUrl(alert.mobile)}
                                onClick={() => {
                                  void navigator.clipboard?.writeText(alert.mobile || "");
                                  if (alert.followupId) {
                                    void fetch("/api/crm/mcp", {
                                      method: "POST",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ action: "log_outreach", followupId: alert.followupId, via: "call", phone: alert.mobile }),
                                    });
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-[#38BDF8] hover:bg-white/20"
                              >
                                <Phone className="h-2.5 w-2.5" /> Call
                              </a>
                              <a
                                href={buildWhatsAppUrl(
                                  alert.mobile,
                                  buildFollowUpWhatsAppMessage({ partyName: alert.partyName, notes: alert.subtitle }),
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => {
                                  if (alert.followupId) {
                                    void fetch("/api/crm/mcp", {
                                      method: "POST",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ action: "log_outreach", followupId: alert.followupId, via: "whatsapp", phone: alert.mobile }),
                                    });
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded bg-emerald-500/25 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/35"
                              >
                                <MessageCircle className="h-2.5 w-2.5" /> WhatsApp
                              </a>
                            </>
                          ) : null}
                          {alert.followupId ? (
                            <>
                              <button
                                type="button"
                                disabled={busyId === alert.id}
                                onClick={() =>
                                  void runAction(
                                    { action: "complete_followup", followupId: alert.followupId, scheduleNextDays: 3 },
                                    `Marked ${alert.partyName} done & scheduled next (+3d)!`,
                                    alert.id,
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/30 cursor-pointer"
                              >
                                <CheckCircle2 className="h-2.5 w-2.5" /> Done +3d
                              </button>
                              <button
                                type="button"
                                disabled={busyId === alert.id}
                                onClick={() =>
                                  void runAction(
                                    { action: "snooze_followup", followupId: alert.followupId, preset: "tomorrow" },
                                    `Rescheduled ${alert.partyName} to tomorrow 10:30 AM.`,
                                    alert.id,
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-[#E2E8F0] hover:bg-white/20 cursor-pointer"
                              >
                                <CalendarClock className="h-2.5 w-2.5" /> Tomorrow
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
