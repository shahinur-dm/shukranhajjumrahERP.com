"use client";

import { FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  PhoneMissed,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal } from "@/components/ui";
import { ClientAvatar } from "@/components/crm/ClientAvatar";
import { McpAlertBar } from "@/components/crm/McpAlertBar";
import { buildFollowUpWhatsAppMessage, buildTelUrl, buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { calendarDateTimeDhaka } from "@/lib/utils";

type PartyRef =
  | string
  | {
      _id: string;
      name?: string;
      mobile?: string;
      whatsapp?: string;
      avatarUrl?: string;
      contactId?: { mobile?: string; whatsapp?: string; avatarUrl?: string } | string;
    }
  | null;

type FollowUp = {
  _id: string;
  leadId?: PartyRef;
  leadName?: string;
  clientId?: PartyRef;
  clientName?: string;
  houseId?: PartyRef;
  kind?: string;
  scheduledAt: string;
  status: string;
  priority?: "urgent" | "high" | "normal";
  channel?: "call" | "whatsapp" | "visit" | "email" | "meeting";
  notes?: string;
  conversations?: { at: string; text: string; userName?: string }[];
};

function refId(value?: PartyRef) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value._id || "";
}

function refAvatar(row: FollowUp) {
  for (const r of [row.houseId, row.clientId, row.leadId]) {
    if (r && typeof r === "object") {
      if (r.avatarUrl) return r.avatarUrl;
      if (r.contactId && typeof r.contactId === "object" && r.contactId.avatarUrl) {
        return r.contactId.avatarUrl;
      }
    }
  }
  return "";
}

function refMobile(row: FollowUp) {
  for (const r of [row.houseId, row.clientId, row.leadId]) {
    if (r && typeof r === "object") {
      if (r.mobile) return r.mobile;
      if (r.contactId && typeof r.contactId === "object" && r.contactId.mobile) {
        return r.contactId.mobile;
      }
    }
  }
  return "";
}

function refWhatsApp(row: FollowUp) {
  for (const r of [row.houseId, row.clientId, row.leadId]) {
    if (r && typeof r === "object") {
      if (r.whatsapp) return r.whatsapp;
      if (r.contactId && typeof r.contactId === "object" && r.contactId.whatsapp) {
        return r.contactId.whatsapp;
      }
    }
  }
  return refMobile(row);
}

type Opt = { _id: string; name: string; mobile?: string };

const VIEWS = [
  { id: "all", en: "All", bn: "সব" },
  { id: "overdue", en: "Overdue", bn: "ওভারডিউ" },
  { id: "today", en: "Today", bn: "আজ" },
  { id: "upcoming", en: "Upcoming", bn: "আসন্ন" },
  { id: "scheduled", en: "Scheduled", bn: "শিডিউল" },
  { id: "ongoing", en: "Ongoing", bn: "চলমান" },
  { id: "on_hold", en: "On hold", bn: "হোল্ড" },
  { id: "unreachable", en: "Unreachable", bn: "ধরা যায়নি" },
  { id: "completed", en: "Done", bn: "সম্পন্ন" },
  { id: "missed", en: "Missed", bn: "মিস" },
] as const;

const ACTIONS = [
  { id: "completed", en: "Done", bn: "সম্পন্ন" },
  { id: "ongoing", en: "Ongoing", bn: "চলমান" },
  { id: "on_hold", en: "Hold", bn: "হোল্ড" },
  { id: "unreachable", en: "Unreachable", bn: "ধরা যায়নি" },
  { id: "missed", en: "Missed", bn: "মিস" },
  { id: "scheduled", en: "Scheduled", bn: "শিডিউল" },
] as const;

function viewLabel(id: string, bn: boolean) {
  const row = VIEWS.find((v) => v.id === id);
  return row ? (bn ? row.bn : row.en) : id.replace(/_/g, " ");
}

function partyName(row: FollowUp) {
  return row.clientName || row.leadName || "Follow-up";
}

function partyKind(row: FollowUp, bn: boolean) {
  const client = Boolean(row.kind === "client" || row.clientId || row.houseId);
  return client ? (bn ? "ক্লায়েন্ট" : "Client") : bn ? "লিড" : "Lead";
}

function whenLabel(value: string, bn: boolean) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(bn ? "bn-BD" : "en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function isRowOverdue(row: FollowUp) {
  if (row.status === "completed") return false;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return new Date(row.scheduledAt).getTime() < start.getTime();
}

function priorityStyle(p?: string) {
  if (p === "urgent") return "bg-rose-100 text-rose-700 border-rose-200";
  if (p === "high") return "bg-amber-100 text-amber-800 border-amber-200";
  return "bg-sky-50 text-[#0284C7] border-sky-200";
}

function localDateTime(value?: string) {
  if (!value) return calendarDateTimeDhaka();
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return calendarDateTimeDhaka();
  return calendarDateTimeDhaka(d);
}

function FollowupsInner() {
  const t = useTranslations();
  const locale = useLocale();
  const bn = locale === "bn";
  const searchParams = useSearchParams();
  const presetLeadId = searchParams.get("leadId") || "";
  const presetClientId = searchParams.get("clientId") || "";
  const wantAdd = searchParams.get("add") === "1";
  const initialView = searchParams.get("view") || "all";

  const [rows, setRows] = useState<FollowUp[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [leads, setLeads] = useState<Opt[]>([]);
  const [clients, setClients] = useState<Opt[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState(initialView);
  const [party, setParty] = useState(presetClientId ? "client" : presetLeadId ? "lead" : "all");
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<FollowUp | null>(null);
  const [talk, setTalk] = useState<FollowUp | null>(null);
  const [talkText, setTalkText] = useState("");
  const [actionToast, setActionToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [formKind, setFormKind] = useState<"lead" | "client">(presetClientId ? "client" : "lead");
  const [form, setForm] = useState({
    leadId: presetLeadId,
    clientId: presetClientId,
    scheduledAt: localDateTime(),
    status: "scheduled",
    priority: "high" as "urgent" | "high" | "normal",
    channel: "call" as "call" | "whatsapp" | "visit" | "email" | "meeting",
    notes: "",
  });

  const loadCounts = useCallback(async () => {
    const next: Record<string, number> = {};
    await Promise.all(
      VIEWS.map(async (v) => {
        const params = new URLSearchParams({ view: v.id, limit: "1" });
        if (presetLeadId) params.set("leadId", presetLeadId);
        if (presetClientId) params.set("clientId", presetClientId);
        if (party === "lead" || party === "client") params.set("party", party);
        const res = await fetch(`/api/crm/followups?${params}`);
        const json = await res.json();
        next[v.id] = json.total || 0;
      }),
    );
    setCounts(next);
  }, [presetLeadId, presetClientId, party]);

  const load = useCallback(async () => {
    setLoading(true);
    setMsg("");
    try {
      const params = new URLSearchParams({ limit: "300", view });
      if (q) params.set("q", q);
      if (presetLeadId) params.set("leadId", presetLeadId);
      if (presetClientId) params.set("clientId", presetClientId);
      if (party === "lead" || party === "client") params.set("party", party);
      const [f, l, c] = await Promise.all([
        fetch(`/api/crm/followups?${params}`).then((r) => r.json()),
        fetch("/api/crm/leads?limit=300").then((r) => r.json()),
        fetch("/api/crm/clients?limit=300").then((r) => r.json()),
      ]);
      setRows(f.data || []);
      setLeads(l.data || []);
      setClients(c.data || []);
      await loadCounts();
    } catch {
      setMsg(t("common.error"));
    } finally {
      setLoading(false);
    }
  }, [view, q, t, loadCounts, presetLeadId, presetClientId, party]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function openAdd(kind: "lead" | "client" = formKind) {
    setEditing(null);
    setFormKind(kind);
    setForm({
      leadId: presetLeadId,
      clientId: presetClientId,
      scheduledAt: localDateTime(),
      status: "scheduled",
      priority: "high",
      channel: "call",
      notes: "",
    });
    setOpen(true);
  }

  useEffect(() => {
    if (!wantAdd) return;
    const timer = setTimeout(() => {
      openAdd(presetClientId ? "client" : "lead");
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantAdd, presetLeadId, presetClientId]);

  function openEdit(row: FollowUp) {
    setEditing(row);
    setFormKind(row.clientId || row.houseId || row.kind === "client" ? "client" : "lead");
    setForm({
      leadId: refId(row.leadId),
      clientId: refId(row.clientId),
      scheduledAt: localDateTime(row.scheduledAt),
      status: row.status || "scheduled",
      priority: row.priority || "normal",
      channel: row.channel || "call",
      notes: row.notes || "",
    });
    setOpen(true);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.scheduledAt) {
      setMsg("Date and time are required.");
      return;
    }
    if (formKind === "lead" && !form.leadId) {
      setMsg("Select a lead.");
      return;
    }
    if (formKind === "client" && !form.clientId) {
      setMsg("Select a client.");
      return;
    }
    setBusy(true);
    try {
      const payload = {
        leadId: formKind === "lead" ? form.leadId : form.leadId || undefined,
        clientId: formKind === "client" ? form.clientId : form.clientId || undefined,
        scheduledAt: new Date(form.scheduledAt).toISOString(),
        status: form.status,
        priority: form.priority,
        channel: form.channel,
        notes: form.notes,
      };
      const res = await fetch(editing ? `/api/crm/followups/${editing._id}` : "/api/crm/followups", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setOpen(false);
      await load();
    } catch {
      setMsg(t("common.error"));
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(row: FollowUp, status: string) {
    const res = await fetch(`/api/crm/followups/${row._id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      setMsg(t("common.error"));
      return;
    }
    await load();
  }

  async function quickMcpAction(payload: Record<string, unknown>, label?: string) {
    setBusy(true);
    try {
      await fetch("/api/crm/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (label) setActionToast(label);
      await load();
    } finally {
      setBusy(false);
    }
  }

  function handleOutreach(row: FollowUp, via: "call" | "whatsapp", phone: string) {
    if (via === "call" && phone) {
      void navigator.clipboard?.writeText(phone);
      setActionToast(`Dialing ${partyName(row)} (${phone}) — copied & logged!`);
    } else if (via === "whatsapp") {
      setActionToast(`Opened direct WhatsApp chat with ${partyName(row)}.`);
    }
    void fetch("/api/crm/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "log_outreach", followupId: row._id, via, phone }),
    }).then(() => void load());
  }

  async function addConversation(e: FormEvent) {
    e.preventDefault();
    if (!talk || !talkText.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/crm/followups/${talk._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation: talkText.trim() }),
      });
      if (!res.ok) throw new Error("error");
      setTalkText("");
      setTalk(null);
      await load();
    } catch {
      setMsg(t("common.error"));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: string) {
    if (!window.confirm("Delete this follow-up?")) return;
    const res = await fetch(`/api/crm/followups/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setMsg(t("common.error"));
      return;
    }
    await load();
  }

  const filteredTitle = presetClientId
    ? clients.find((c) => c._id === presetClientId)?.name
    : presetLeadId
      ? leads.find((l) => l._id === presetLeadId)?.name
      : "";

  return (
    <div className="gp-desk space-y-4">
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-4 text-white shadow-[0_18px_42px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #102542 50%, #1E293B 100%)" }}
      >
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#38BDF8]">
              MCP CRM · AUTOMATED FOLLOW-UPS
            </p>
            <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-white">{t("crm.followups")}</h1>
            <p className="mt-0.5 text-xs text-[#CBD5E1]">
              Urgent callback alerts, WhatsApp/Call scheduling, and 1-click completion tracking.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/crm/client-followups"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/15"
            >
              <Users className="h-3.5 w-3.5" /> {t("nav.clientFollowups")}
            </Link>
            <button
              type="button"
              onClick={() => openAdd("lead")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 border border-white/20 px-3 py-2 text-xs font-bold text-white hover:bg-white/15 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Lead Callback
            </button>
            <button
              type="button"
              onClick={() => openAdd("client")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#6366F1] px-4 py-2 text-xs font-extrabold text-white shadow-md hover:opacity-95 cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Client Follow-up
            </button>
          </div>
        </div>
      </section>

      <McpAlertBar onActionComplete={() => void load()} />

      {filteredTitle ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-bold text-[#0284C7]">
          <span>Showing follow-ups for {filteredTitle}.</span>
          <Link href="/crm/followups" className="gp-btn gp-btn-ghost bg-white">Show all</Link>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "all", label: "All" },
            { id: "lead", label: "Leads" },
            { id: "client", label: "Clients" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setParty(tab.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                party === tab.id
                  ? "bg-[#0F172A] text-white"
                  : "border border-[#E2E8F0] bg-white text-[#475569] hover:border-[#0EA5E9]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
          <input
            className="gp-input gp-input-icon-left"
            placeholder="Search name or mobile..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {VIEWS.map((v) => {
          const isOverdueChip = v.id === "overdue" && (counts[v.id] ?? 0) > 0;
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              className={`rounded-full border px-3 py-1 text-xs font-bold transition cursor-pointer ${
                view === v.id
                  ? "border-[#0EA5E9] bg-[#0EA5E9] text-white shadow-sm"
                  : isOverdueChip
                    ? "border-rose-300 bg-rose-50 text-rose-700"
                    : "border-[#E2E8F0] bg-white text-[#475569] hover:border-[#0EA5E9]"
              }`}
            >
              {viewLabel(v.id, bn)} ({counts[v.id] ?? 0})
            </button>
          );
        })}
      </div>

      {actionToast ? (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800">
          <span>
            <Sparkles className="mr-1.5 inline h-3.5 w-3.5" />
            {actionToast}
          </span>
          <button type="button" onClick={() => setActionToast("")} className="hover:underline cursor-pointer">
            Dismiss
          </button>
        </div>
      ) : null}

      {msg ? <AlertBanner tone="error" message={msg} /> : null}

      {loading ? (
        <p className="text-sm text-[#64748B]">{t("common.loading")}</p>
      ) : rows.length === 0 ? (
        <EmptyState message={t("common.noData")} />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => {
            const name = partyName(row);
            const mobile = refMobile(row);
            const whatsapp = refWhatsApp(row);
            const waUrl = buildWhatsAppUrl(whatsapp, buildFollowUpWhatsAppMessage({ partyName: name, notes: row.notes }));
            const telUrl = buildTelUrl(mobile);
            const overdue = isRowOverdue(row);
            return (
              <div
                key={row._id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-sm transition hover:shadow-md space-y-3 ${
                  overdue ? "border-rose-300 bg-rose-50/20" : "border-[#E2E8F0]"
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ClientAvatar name={name} avatarUrl={refAvatar(row)} size="md" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-extrabold text-[#0F172A]">{name}</p>
                        <p className="text-[11px] font-semibold text-[#64748B]">
                          {partyKind(row, bn)} · {whenLabel(row.scheduledAt, bn)}
                        </p>
                        {mobile ? (
                          <p className="font-mono text-[11px] font-bold text-[#0284C7]">{mobile}</p>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {overdue ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 border border-rose-200 px-2 py-0.5 text-[10px] font-extrabold text-rose-700">
                          <AlertTriangle className="h-2.5 w-2.5" /> OVERDUE
                        </span>
                      ) : (
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase ${priorityStyle(row.priority)}`}>
                          {row.priority || "normal"}
                        </span>
                      )}
                      <span className="text-[10px] font-bold uppercase text-[#64748B]">
                        {row.channel || "call"}
                      </span>
                    </div>
                  </div>

                  {row.notes ? (
                    <p className="rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] p-2.5 text-xs text-[#334155]">
                      {row.notes}
                    </p>
                  ) : null}

                  {row.conversations?.length ? (
                    <ul className="space-y-1 border-l-2 border-[#BAE6FD] pl-2.5 text-[11px] text-[#475569]">
                      {row.conversations.slice(-2).map((c, i) => (
                        <li key={i}>
                          <b>{whenLabel(c.at, bn)}:</b> {c.text}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>

                <div className="space-y-2 border-t border-[#F1F5F9] pt-2.5">
                  {/* Direct Call & WhatsApp Chat Row */}
                  <div className="grid grid-cols-2 gap-1.5">
                    {telUrl ? (
                      <a
                        href={telUrl}
                        onClick={() => handleOutreach(row, "call", mobile)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-[#F0F9FF] px-2.5 py-1.5 text-xs font-extrabold text-[#0284C7] transition hover:bg-sky-100 whitespace-nowrap"
                      >
                        <Phone className="h-3.5 w-3.5 shrink-0" /> Call
                      </a>
                    ) : (
                      <span className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1.5 text-[11px] font-semibold text-[#94A3B8]">
                        No Phone
                      </span>
                    )}
                    {waUrl ? (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => handleOutreach(row, "whatsapp", whatsapp)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-extrabold text-emerald-700 transition hover:bg-emerald-100 whitespace-nowrap"
                      >
                        <MessageCircle className="h-3.5 w-3.5 shrink-0" /> WhatsApp
                      </a>
                    ) : (
                      <span className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1.5 text-[11px] font-semibold text-[#94A3B8]">
                        No WhatsApp
                      </span>
                    )}
                  </div>

                  {/* Smart Automated Follow-up Controls */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      className="gp-input min-w-[96px] flex-1 !px-2 !py-1 text-xs font-bold"
                      value={row.status}
                      onChange={(e) => void setStatus(row, e.target.value)}
                    >
                      {ACTIONS.map((a) => (
                        <option key={a.id} value={a.id}>
                          {bn ? a.bn : a.en}
                        </option>
                      ))}
                    </select>
                    {row.status !== "completed" ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void quickMcpAction(
                              { action: "complete_followup", followupId: row._id, scheduleNextDays: 3 },
                              `Completed ${name} & auto-scheduled next (+3 days).`,
                            )
                          }
                          className="gp-btn gp-btn-primary whitespace-nowrap px-2 py-1 text-[11px]"
                          title="Complete & Auto-Schedule +3 Days"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Done +3d
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void quickMcpAction(
                              { action: "call_outcome", followupId: row._id, outcome: "no_answer" },
                              `Marked no answer — auto-retry scheduled in 4 hours for ${name}.`,
                            )
                          }
                          className="gp-btn gp-btn-ghost whitespace-nowrap px-2 py-1 text-[11px] text-amber-700"
                          title="No Answer — Auto-Retry +4h"
                        >
                          <PhoneMissed className="h-3 w-3" /> +4h Retry
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void quickMcpAction(
                              { action: "snooze_followup", followupId: row._id, preset: "tomorrow" },
                              `Rescheduled ${name} to tomorrow 10:30 AM.`,
                            )
                          }
                          className="gp-btn gp-btn-ghost whitespace-nowrap px-2 py-1 text-[11px]"
                        >
                          <CalendarClock className="h-3 w-3" /> Tomorrow
                        </button>
                      </>
                    ) : null}
                    <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]" onClick={() => setTalk(row)} title="Add Note">
                      <MessageSquare className="h-3 w-3" /> Note
                    </button>
                    <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]" onClick={() => openEdit(row)} title="Edit">
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px] text-rose-600" onClick={() => void onDelete(row._id)} title="Delete">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Follow-up Modal */}
      <Modal open={open} title={editing ? "Edit Follow-up" : "Schedule Follow-up"} onClose={() => setOpen(false)}>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={onSubmit}>
          <div className="sm:col-span-2 flex gap-2">
            <button
              type="button"
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                formKind === "lead" ? "bg-[#0F172A] text-white" : "border border-[#E2E8F0] bg-white text-[#475569]"
              }`}
              onClick={() => setFormKind("lead")}
            >
              Lead Callback
            </button>
            <button
              type="button"
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                formKind === "client" ? "bg-[#0F172A] text-white" : "border border-[#E2E8F0] bg-white text-[#475569]"
              }`}
              onClick={() => setFormKind("client")}
            >
              Client Follow-up
            </button>
          </div>
          {formKind === "lead" ? (
            <Field label="Lead *">
              <select className="gp-input" required value={form.leadId} onChange={(e) => setForm({ ...form, leadId: e.target.value })}>
                <option value="">Select lead</option>
                {leads.map((l) => (
                  <option key={l._id} value={l._id}>{l.name}{l.mobile ? ` · ${l.mobile}` : ""}</option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label="Client *">
              <select className="gp-input" required value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })}>
                <option value="">Select client</option>
                {clients.map((c) => (
                  <option key={c._id} value={c._id}>{c.name}{c.mobile ? ` · ${c.mobile}` : ""}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Scheduled Date & Time *">
            <input type="datetime-local" required className="gp-input" value={form.scheduledAt} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} />
          </Field>
          <Field label="Priority Alert">
            <select className="gp-input" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as "urgent" | "high" | "normal" })}>
              <option value="urgent">Urgent Alert</option>
              <option value="high">High</option>
              <option value="normal">Normal</option>
            </select>
          </Field>
          <Field label="Channel">
            <select className="gp-input" value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value as "call" | "whatsapp" | "visit" | "email" | "meeting" })}>
              <option value="call">Phone Call</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="visit">Office Visit</option>
              <option value="meeting">Meeting</option>
              <option value="email">Email</option>
            </select>
          </Field>
          <Field label="Status">
            <select className="gp-input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              {ACTIONS.map((a) => (
                <option key={a.id} value={a.id}>{bn ? a.bn : a.en}</option>
              ))}
            </select>
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <textarea className="gp-input min-h-20" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={busy}>{busy ? "..." : "Save Follow-up"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!talk} title="Add Conversation Note" onClose={() => setTalk(null)}>
        <form className="space-y-3" onSubmit={addConversation}>
          <Field label="Conversation Summary">
            <textarea className="gp-input min-h-24" required value={talkText} onChange={(e) => setTalkText(e.target.value)} placeholder="Write what the client discussed..." />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setTalk(null)}>Cancel</button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={busy}>{busy ? "..." : "Save Note"}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default function CrmFollowupsPage() {
  return (
    <Suspense fallback={<div className="gp-desk p-6 text-sm text-[#64748B]">Loading follow-ups...</div>}>
      <FollowupsInner />
    </Suspense>
  );
}
