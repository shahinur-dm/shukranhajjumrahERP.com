"use client";

import { FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import { AlertTriangle, CalendarClock, CheckCircle2, MessageCircle, Pencil, Phone, PhoneMissed, Plus, Search, Sparkles, Users } from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal } from "@/components/ui";
import { ClientAvatar } from "@/components/crm/ClientAvatar";
import { McpAlertBar } from "@/components/crm/McpAlertBar";
import { buildFollowUpWhatsAppMessage, buildTelUrl, buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { calendarDateTimeDhaka } from "@/lib/utils";

type FollowUp = {
  _id: string;
  leadId?: string;
  leadName?: string;
  clientId?: string | { _id: string; name?: string; mobile?: string; contactId?: string | { _id?: string; mobile?: string; whatsapp?: string; avatarUrl?: string }; avatarUrl?: string };
  clientName?: string;
  houseId?: string | { _id: string; name?: string; mobile?: string; whatsapp?: string; location?: string; avatarUrl?: string };
  kind?: string;
  scheduledAt: string;
  status: string;
  priority?: "urgent" | "high" | "normal";
  channel?: "call" | "whatsapp" | "visit" | "email" | "meeting";
  notes?: string;
  conversations?: { at: string; text: string; userName?: string }[];
};

type House = { _id: string; name: string; mobile?: string; location?: string };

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

const STATUSES = [
  { id: "scheduled", en: "Scheduled", bn: "শিডিউল" },
  { id: "ongoing", en: "Ongoing", bn: "চলমান" },
  { id: "completed", en: "Done", bn: "সম্পন্ন" },
  { id: "missed", en: "Missed", bn: "মিস" },
  { id: "on_hold", en: "On hold", bn: "হোল্ড" },
  { id: "unreachable", en: "Unreachable", bn: "ধরা যায়নি" },
] as const;

function houseName(row: FollowUp) {
  if (row.houseId && typeof row.houseId === "object" && row.houseId.name) return row.houseId.name;
  if (row.clientId && typeof row.clientId === "object" && row.clientId.name) return row.clientId.name;
  return row.clientName || row.leadName || "Follow-up";
}

function houseIdOf(row: FollowUp) {
  if (row.houseId && typeof row.houseId === "object") return row.houseId._id;
  if (typeof row.houseId === "string" && row.houseId) return row.houseId;
  if (row.clientId && typeof row.clientId === "object" && row.clientId.contactId) {
    return typeof row.clientId.contactId === "string"
      ? row.clientId.contactId
      : row.clientId.contactId._id || "";
  }
  return "";
}

function houseMobile(row: FollowUp) {
  if (row.houseId && typeof row.houseId === "object" && row.houseId.mobile) return row.houseId.mobile;
  if (row.clientId && typeof row.clientId === "object") {
    if (row.clientId.mobile) return row.clientId.mobile;
    if (row.clientId.contactId && typeof row.clientId.contactId === "object" && row.clientId.contactId.mobile) {
      return row.clientId.contactId.mobile;
    }
  }
  return "";
}

function houseWhatsApp(row: FollowUp) {
  if (row.houseId && typeof row.houseId === "object" && row.houseId.whatsapp) return row.houseId.whatsapp;
  if (row.clientId && typeof row.clientId === "object" && row.clientId.contactId && typeof row.clientId.contactId === "object" && row.clientId.contactId.whatsapp) {
    return row.clientId.contactId.whatsapp;
  }
  return houseMobile(row);
}

function houseAvatar(row: FollowUp) {
  if (row.houseId && typeof row.houseId === "object" && row.houseId.avatarUrl) return row.houseId.avatarUrl;
  if (row.clientId && typeof row.clientId === "object") {
    if (row.clientId.avatarUrl) return row.clientId.avatarUrl;
    if (row.clientId.contactId && typeof row.clientId.contactId === "object" && row.clientId.contactId.avatarUrl) {
      return row.clientId.contactId.avatarUrl;
    }
  }
  return "";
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

function statusLabel(id: string, bn: boolean) {
  const row = [...VIEWS, ...STATUSES].find((v) => v.id === id);
  return row ? (bn ? row.bn : row.en) : id.replace(/_/g, " ");
}

function FollowupsInner() {
  const locale = useLocale();
  const bn = locale === "bn";
  const searchParams = useSearchParams();
  const presetHouse = searchParams.get("houseId") || "";
  const [rows, setRows] = useState<FollowUp[]>([]);
  const [houses, setHouses] = useState<House[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState("all");
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [actionToast, setActionToast] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    houseId: presetHouse,
    scheduledAt: calendarDateTimeDhaka(),
    status: "scheduled",
    priority: "high" as "urgent" | "high" | "normal",
    channel: "call" as "call" | "whatsapp" | "visit" | "email" | "meeting",
    notes: "",
  });

  const loadCounts = useCallback(async () => {
    const next: Record<string, number> = {};
    await Promise.all(
      VIEWS.map(async (v) => {
        const params = new URLSearchParams({ view: v.id, limit: "1", party: "client" });
        if (presetHouse) params.set("houseId", presetHouse);
        const res = await fetch(`/api/crm/followups?${params}`);
        const json = await res.json();
        next[v.id] = json.total || 0;
      }),
    );
    setCounts(next);
  }, [presetHouse]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: "500", view, party: "client" });
      if (q) params.set("q", q);
      if (presetHouse) params.set("houseId", presetHouse);
      const [f, h] = await Promise.all([
        fetch(`/api/crm/followups?${params}`).then((r) => r.json()),
        fetch("/api/contacts?type=customer&limit=400").then((r) => r.json()),
      ]);
      setRows(Array.isArray(f.data) ? f.data : []);
      setHouses(Array.isArray(h.data) ? h.data : []);
      setMsg(f.error && f.error !== "unauthorized" ? (bn ? "লোড হয়নি" : "Could not load") : "");
      await loadCounts();
    } catch {
      setMsg(bn ? "লোড হয়নি" : "Could not load");
    } finally {
      setLoading(false);
    }
  }, [view, q, presetHouse, bn, loadCounts]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.houseId) {
      setMsg("Select a client");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/crm/followups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          houseId: form.houseId,
          kind: "client",
          scheduledAt: new Date(form.scheduledAt).toISOString(),
          status: form.status,
          priority: form.priority,
          channel: form.channel,
          notes: form.notes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setOpen(false);
      await load();
    } catch {
      setMsg("Could not save follow-up");
    } finally {
      setBusy(false);
    }
  }

  async function patchStatus(id: string, status: string) {
    await fetch(`/api/crm/followups/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    await load();
  }

  async function quickMcpAction(payload: Record<string, unknown>, label: string) {
    setBusy(true);
    try {
      await fetch("/api/crm/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      setActionToast(label);
      await load();
    } finally {
      setBusy(false);
    }
  }

  function handleOutreach(row: FollowUp, via: "call" | "whatsapp", phone: string) {
    const name = houseName(row);
    if (via === "call" && phone) {
      void navigator.clipboard?.writeText(phone);
      setActionToast(`Dialing ${name} (${phone}) — copied & logged!`);
    } else if (via === "whatsapp") {
      setActionToast(`Opened direct WhatsApp chat with ${name}.`);
    }
    void fetch("/api/crm/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "log_outreach", followupId: row._id, via, phone }),
    }).then(() => void load());
  }

  return (
    <div className="gp-desk space-y-4">
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-4 text-white shadow-[0_18px_42px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #162447 50%, #0D3B4C 100%)" }}
      >
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#38BDF8]">
              MCP CRM · CLIENT RETENTION
            </p>
            <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-white">Client follow-ups</h1>
            <p className="mt-0.5 text-xs text-[#CBD5E1]">
              Click a client name to open their full conversation timeline, or resolve urgent callbacks in one click.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/crm/followups"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/15"
            >
              <Users className="h-3.5 w-3.5" /> Lead follow-ups
            </Link>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#10B981] px-4 py-2 text-xs font-extrabold text-white shadow-md hover:opacity-95 cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Add Follow-up
            </button>
          </div>
        </div>
      </section>

      <McpAlertBar onActionComplete={() => void load()} />

      <div className="flex flex-wrap items-center justify-between gap-2">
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
                {statusLabel(v.id, bn)} ({counts[v.id] ?? 0})
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
          <input
            className="gp-input gp-input-icon-left"
            placeholder="Search client or mobile..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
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
        <EmptyState message="Loading client follow-ups..." />
      ) : rows.length === 0 ? (
        <EmptyState message="No client follow-ups found." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => {
            const name = houseName(row);
            const hid = houseIdOf(row);
            const mobile = houseMobile(row);
            const whatsapp = houseWhatsApp(row);
            const waUrl = buildWhatsAppUrl(whatsapp, buildFollowUpWhatsAppMessage({ partyName: name, notes: row.notes }));
            const telUrl = buildTelUrl(mobile);
            const avatar = houseAvatar(row);
            const start = new Date();
            start.setHours(0, 0, 0, 0);
            const overdue = row.status !== "completed" && new Date(row.scheduledAt).getTime() < start.getTime();
            return (
              <div
                key={row._id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-sm space-y-3 ${
                  overdue ? "border-rose-300 bg-rose-50/20" : "border-[#E2E8F0]"
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ClientAvatar name={name} avatarUrl={avatar} size="md" />
                      <div className="min-w-0">
                        {hid ? (
                          <Link href={`/crm/client-followups/${hid}`} className="block truncate text-sm font-extrabold text-[#0284C7] hover:underline">
                            {name}
                          </Link>
                        ) : (
                          <p className="truncate text-sm font-extrabold text-[#0F172A]">{name}</p>
                        )}
                        <p className="text-[11px] font-semibold text-[#64748B]">{whenLabel(row.scheduledAt, bn)}</p>
                        {mobile ? (
                          <p className="font-mono text-[11px] font-bold text-[#0284C7]">{mobile}</p>
                        ) : null}
                      </div>
                    </div>
                    {overdue ? (
                      <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-rose-100 border border-rose-200 px-2 py-0.5 text-[10px] font-extrabold text-rose-700">
                        <AlertTriangle className="h-2.5 w-2.5" /> OVERDUE
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#0284C7]">
                        {statusLabel(row.status, bn)}
                      </span>
                    )}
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

                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      className="gp-input min-w-[96px] flex-1 !px-2 !py-1 text-xs font-bold"
                      value={row.status}
                      onChange={(e) => void patchStatus(row._id, e.target.value)}
                    >
                      {STATUSES.map((s) => (
                        <option key={s.id} value={s.id}>{bn ? s.bn : s.en}</option>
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
                    {hid ? (
                      <Link href={`/crm/client-followups/${hid}`} className="gp-btn gp-btn-ghost whitespace-nowrap px-2 py-1 text-[11px]">
                        <Pencil className="h-3 w-3" /> History
                      </Link>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={open} title="Schedule Client Follow-up" onClose={() => setOpen(false)}>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={onSubmit}>
          <Field label="Client *" className="sm:col-span-2">
            <select className="gp-input" required value={form.houseId} onChange={(e) => setForm({ ...form, houseId: e.target.value })}>
              <option value="">Select client</option>
              {houses.map((h) => (
                <option key={h._id} value={h._id}>
                  {h.name}{h.mobile ? ` · ${h.mobile}` : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Date & Time *">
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
              {STATUSES.map((s) => (
                <option key={s.id} value={s.id}>{bn ? s.bn : s.en}</option>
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
    </div>
  );
}

export default function ClientFollowupsPage() {
  return (
    <Suspense fallback={<div className="gp-desk p-6 text-sm text-[#64748B]">Loading client follow-ups...</div>}>
      <FollowupsInner />
    </Suspense>
  );
}
