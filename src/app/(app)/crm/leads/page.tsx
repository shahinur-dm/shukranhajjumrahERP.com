"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  Columns3,
  Download,
  Flame,
  List,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  Webhook,
  Zap,
} from "lucide-react";
import { EmptyState, Field, Modal } from "@/components/ui";
import { ClientAvatar, ClientPhotoPicker } from "@/components/crm/ClientAvatar";
import { McpAlertBar } from "@/components/crm/McpAlertBar";
import { buildFollowUpWhatsAppMessage, buildTelUrl, buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { formatBDT, formatDateBD } from "@/lib/utils";

type LeadAdReferral = {
  sourceType?: string;
  sourceId?: string;
  sourceUrl?: string;
  headline?: string;
  body?: string;
  ctwaClid?: string;
  adName?: string;
  campaignName?: string;
};

type WhatsAppMsgRow = {
  _id: string;
  wamid?: string;
  waPhone: string;
  direction: "inbound" | "outbound";
  messageType: string;
  text?: string;
  mediaId?: string;
  mediaMimeType?: string;
  mediaFileName?: string;
  mediaCaption?: string;
  referral?: LeadAdReferral;
  deliveryStatus?: string;
  assignedEmployeeName?: string;
  isAutoReply?: boolean;
  serviceIntent?: string;
  timestamp: string;
};

type Lead = {
  _id: string;
  name: string;
  mobile?: string;
  whatsapp?: string;
  email?: string;
  source?: string;
  company?: string;
  product?: string;
  ownerName?: string;
  rating?: string;
  status?: string;
  notes?: string;
  nextFollowUp?: string;
  avatarUrl?: string;
  estimatedBudget?: number;
  mcpScore?: number;
  urgencyLevel?: string;
  whatsappMessageCount?: number;
  lastInboundMessageAt?: string;
  isReturningCustomer?: boolean;
  adReferral?: LeadAdReferral;
};

const emptyForm = {
  name: "",
  mobile: "",
  whatsapp: "",
  email: "",
  source: "WhatsApp",
  company: "",
  product: "Umrah Package",
  ownerName: "Shukran Admin",
  rating: "warm",
  status: "open",
  estimatedBudget: "",
  autoFollowUpHours: "2",
  avatarUrl: "",
  notes: "",
};

const BOARD_GROUPS = [
  { key: "hot", label: "Hot / Urgent", grad: "from-rose-500 to-orange-500", bg: "bg-rose-50/60 border-rose-200" },
  { key: "warm", label: "Warm Pipeline", grad: "from-amber-500 to-yellow-500", bg: "bg-amber-50/60 border-amber-200" },
  { key: "cold", label: "Cold / Nurturing", grad: "from-sky-500 to-indigo-500", bg: "bg-sky-50/60 border-sky-200" },
];

export default function CrmLeadsPage() {
  const t = useTranslations();
  const router = useRouter();
  const [rows, setRows] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [rating, setRating] = useState("all");
  const [source, setSource] = useState("all");
  const [product, setProduct] = useState("all");
  const [ownerFilter, setOwnerFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "board">("table");
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<Lead | null>(null);
  const [viewFollows, setViewFollows] = useState<{ _id: string; scheduledAt: string; status: string; notes?: string; clientName?: string }[]>([]);
  const [viewWaMsgs, setViewWaMsgs] = useState<WhatsAppMsgRow[]>([]);
  const [loadingWaMsgs, setLoadingWaMsgs] = useState(false);
  const [editing, setEditing] = useState<Lead | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setMsg("");
    try {
      const params = new URLSearchParams({ limit: "400" });
      if (q) params.set("q", q);
      if (status !== "all") params.set("status", status);
      if (rating !== "all") params.set("rating", rating);
      if (source !== "all") params.set("source", source);
      if (product !== "all") params.set("product", product);
      if (ownerFilter !== "all") params.set("ownerName", ownerFilter);
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      const res = await fetch(`/api/crm/leads?${params}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setRows(json.data || []);
    } catch {
      setMsg(t("common.error"));
    } finally {
      setLoading(false);
    }
  }, [q, status, rating, source, product, ownerFilter, fromDate, toDate, t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const sources = useMemo(() => {
    const base = new Set<string>(["WhatsApp", "WhatsApp Organic", "WhatsApp Ads"]);
    for (const r of rows) if (r.source) base.add(r.source);
    return Array.from(base);
  }, [rows]);
  const owners = useMemo(
    () => Array.from(new Set(rows.map((r) => r.ownerName).filter(Boolean))) as string[],
    [rows],
  );
  const products = useMemo(
    () => Array.from(new Set(rows.map((r) => r.product).filter(Boolean))) as string[],
    [rows],
  );

  const counts = useMemo(() => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    return {
      total: rows.length,
      open: rows.filter((r) => r.status === "open").length,
      hot: rows.filter((r) => r.rating === "hot").length,
      warm: rows.filter((r) => r.rating === "warm").length,
      cold: rows.filter((r) => r.rating === "cold").length,
      won: rows.filter((r) => r.status === "won").length,
      overdue: rows.filter(
        (r) =>
          r.status === "open" &&
          r.nextFollowUp &&
          new Date(r.nextFollowUp).getTime() < todayStart.getTime(),
      ).length,
      budgetTotal: rows.reduce((s, r) => s + Number(r.estimatedBudget || 0), 0),
    };
  }, [rows]);

  function openAdd() {
    setEditing(null);
    setForm(emptyForm);
    setOpen(true);
  }

  function openEdit(row: Lead) {
    setEditing(row);
    setForm({
      name: row.name || "",
      mobile: row.mobile || "",
      whatsapp: row.whatsapp || "",
      email: row.email || "",
      source: row.source || "",
      company: row.company || "",
      product: row.product || "",
      ownerName: row.ownerName || "",
      rating: row.rating || "warm",
      status: row.status || "open",
      estimatedBudget: row.estimatedBudget ? String(row.estimatedBudget) : "",
      autoFollowUpHours: "0",
      avatarUrl: row.avatarUrl || "",
      notes: row.notes || "",
    });
    setOpen(true);
    setView(null);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setMsg("Name is required.");
      return;
    }
    setBusy(true);
    setMsg("");
    try {
      const payload = {
        ...form,
        estimatedBudget: Number(form.estimatedBudget || 0),
        autoFollowUpHours: editing ? 0 : Number(form.autoFollowUpHours || 0),
      };
      const res = await fetch(editing ? `/api/crm/leads/${editing._id}` : "/api/crm/leads", {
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

  async function onDelete(id: string) {
    if (!window.confirm("Delete this lead?")) return;
    const res = await fetch(`/api/crm/leads/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setMsg(t("common.error"));
      return;
    }
    await load();
  }

  async function patchStatus(row: Lead, next: string) {
    await fetch(`/api/crm/leads/${row._id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    await load();
  }

  async function patchRating(row: Lead, next: string) {
    await fetch(`/api/crm/leads/${row._id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rating: next }),
    });
    await load();
  }

  async function openView(row: Lead) {
    setView(row);
    setViewWaMsgs([]);
    setLoadingWaMsgs(true);
    try {
      const [followRes, waRes] = await Promise.all([
        fetch(`/api/crm/followups?leadId=${row._id}&limit=50`).then((r) => r.json()),
        fetch(`/api/crm/whatsapp/messages?leadId=${row._id}`).then((r) => (r.ok ? r.json() : { data: [] })),
      ]);
      setViewFollows(followRes.data || []);
      setViewWaMsgs(waRes.data || []);
    } finally {
      setLoadingWaMsgs(false);
    }
  }

  async function convertToClient(row: Lead) {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch(`/api/crm/leads/${row._id}/convert`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      await load();
      if (json.data?._id) router.push(`/crm/followups?clientId=${json.data._id}&add=1`);
    } catch {
      setMsg(t("common.error"));
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const header = ["Name", "Mobile", "WhatsApp", "Email", "Address/Company", "Package", "Source", "Owner", "Rating", "Status", "Budget", "MCP Score"];
    const lines = rows.map((r) =>
      [r.name, r.mobile, r.whatsapp, r.email, r.company, r.product, r.source, r.ownerName, r.rating, r.status, r.estimatedBudget || 0, r.mcpScore || 60]
        .map((v) => `"${String(v || "").replace(/"/g, '""')}"`)
        .join(","),
    );
    const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mcp-crm-leads.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function isLeadOverdue(row: Lead) {
    if (row.status !== "open" || !row.nextFollowUp) return false;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    return new Date(row.nextFollowUp).getTime() < todayStart.getTime();
  }

  return (
    <div className="gp-desk space-y-4">
      {/* Dynamic Colorful Hero */}
      <section
        className="relative overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-4 text-white shadow-[0_18px_42px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #162040 50%, #24194A 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #EC4899 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#38BDF8]">
              <Zap className="h-3.5 w-3.5" /> MCP CRM · LEAD PIPELINE
            </p>
            <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-white">{t("crm.leads")}</h1>
            <p className="mt-0.5 text-xs text-[#CBD5E1]">
              Capture Hajj, Umrah, visa &amp; ticket inquiries, auto-score priority, trigger urgent follow-ups, and convert to clients.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/crm/integrations"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#38BDF8]/40 bg-[#0EA5E9]/20 px-3 py-2 text-xs font-bold text-[#BAE6FD] hover:bg-[#0EA5E9]/30"
            >
              <Webhook className="h-3.5 w-3.5" /> FB &amp; Web Webhooks
            </Link>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/15 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#EC4899] px-4 py-2 text-xs font-extrabold text-white shadow-md hover:opacity-95 cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Add Lead
            </button>
          </div>
        </div>
      </section>

      <McpAlertBar onActionComplete={() => void load()} />

      {/* 4 Colorful KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-white to-[#F0F9FF] p-3.5 shadow-sm">
          <span className="text-[11px] font-extrabold uppercase text-[#0284C7]">Total / Open Leads</span>
          <p className="gp-money mt-1 text-2xl font-extrabold text-[#0F172A]">
            {counts.total} <span className="text-sm font-bold text-[#0284C7]">({counts.open} open)</span>
          </p>
          <p className="text-[11px] text-[#64748B]">Pipeline value: {formatBDT(counts.budgetTotal)}</p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-gradient-to-br from-white to-[#FFF1F2] p-3.5 shadow-sm">
          <span className="text-[11px] font-extrabold uppercase text-rose-700">Hot Leads</span>
          <p className="gp-money mt-1 text-2xl font-extrabold text-rose-700">{counts.hot}</p>
          <p className="text-[11px] text-[#64748B]">High conversion urgency</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-white to-[#FFFBEB] p-3.5 shadow-sm">
          <span className="text-[11px] font-extrabold uppercase text-amber-800">Overdue Follow-ups</span>
          <p className="gp-money mt-1 text-2xl font-extrabold text-amber-800">{counts.overdue}</p>
          <p className="text-[11px] text-[#64748B]">Need immediate callback</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-white to-[#ECFDF5] p-3.5 shadow-sm">
          <span className="text-[11px] font-extrabold uppercase text-emerald-700">Converted Won</span>
          <p className="gp-money mt-1 text-2xl font-extrabold text-emerald-700">{counts.won}</p>
          <p className="text-[11px] text-[#64748B]">Warm {counts.warm} · Cold {counts.cold}</p>
        </div>
      </div>

      {msg ? <p className="text-sm font-semibold text-rose-600">{msg}</p> : null}

      {/* Compact Search, Filter & View Bar */}
      <div className="space-y-2 rounded-2xl border border-[#E2E8F0] bg-white p-2.5 shadow-sm">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(190px,2fr)_repeat(4,minmax(0,1fr))_auto] items-center">
          <div className="relative min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
            <input
              className="gp-input gp-input-icon-left"
              placeholder="Search name, mobile, email..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <select className="gp-input text-xs" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All statuses</option>
            <option value="open">Open</option>
            <option value="won">Won</option>
            <option value="lost">Lost</option>
          </select>
          <select className="gp-input text-xs" value={rating} onChange={(e) => setRating(e.target.value)}>
            <option value="all">All ratings</option>
            <option value="hot">Hot</option>
            <option value="warm">Warm</option>
            <option value="cold">Cold</option>
          </select>
          <select className="gp-input text-xs" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="all">All sources</option>
            {sources.map((s) => (
              <option key={s} value={s}>{s === "WhatsApp" ? "WhatsApp (All)" : s}</option>
            ))}
          </select>
          <select className="gp-input text-xs" value={product} onChange={(e) => setProduct(e.target.value)}>
            <option value="all">All packages</option>
            {products.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <div className="flex items-center justify-self-end gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold cursor-pointer ${
                viewMode === "table" ? "bg-white text-[#0F172A] shadow-sm" : "text-[#64748B]"
              }`}
            >
              <List className="h-3.5 w-3.5" /> Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold cursor-pointer ${
                viewMode === "board" ? "bg-white text-[#0F172A] shadow-sm" : "text-[#64748B]"
              }`}
            >
              <Columns3 className="h-3.5 w-3.5" /> Board
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-[#F1F5F9] pt-2 text-xs">
          <select className="gp-input max-w-[185px] text-xs" value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)}>
            <option value="all">All Sales Employees</option>
            {owners.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
          <input type="date" className="gp-input max-w-[150px] text-xs" value={fromDate} onChange={(e) => setFromDate(e.target.value)} title="From Date" />
          <input type="date" className="gp-input max-w-[150px] text-xs" value={toDate} onChange={(e) => setToDate(e.target.value)} title="To Date" />
          {(ownerFilter !== "all" || fromDate || toDate || source !== "all") ? (
            <button
              type="button"
              onClick={() => {
                setOwnerFilter("all");
                setFromDate("");
                setToDate("");
                setSource("all");
              }}
              className="gp-btn gp-btn-ghost text-xs"
            >
              Reset
            </button>
          ) : null}
        </div>
      </div>

      {loading ? <p className="text-sm text-[#64748B]">{t("common.loading")}</p> : null}
      {!loading && rows.length === 0 ? <EmptyState message={t("common.noData")} /> : null}

      {!loading && rows.length > 0 && viewMode === "board" ? (
        <div className="grid gap-4 lg:grid-cols-3">
          {BOARD_GROUPS.map((grp) => {
            const list = rows.filter((r) => (r.rating || "warm") === grp.key);
            return (
              <div key={grp.key} className={`rounded-2xl border p-3 space-y-2.5 ${grp.bg}`}>
                <div className="flex items-center justify-between">
                  <span className={`inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r ${grp.grad} px-3 py-1 text-xs font-extrabold text-white shadow-sm`}>
                    <Flame className="h-3 w-3" /> {grp.label}
                  </span>
                  <span className="text-xs font-extrabold text-[#475569]">{list.length}</span>
                </div>
                {list.length === 0 ? (
                  <p className="rounded-xl bg-white/70 p-4 text-center text-xs text-[#64748B]">No leads here</p>
                ) : (
                  list.map((row) => {
                    const overdue = isLeadOverdue(row);
                    return (
                      <div key={row._id} className="rounded-xl border border-white bg-white p-3 shadow-sm space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <ClientAvatar name={row.name} avatarUrl={row.avatarUrl} size="sm" />
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => void openView(row)}
                                className="block truncate text-left text-xs font-extrabold text-[#0F172A] hover:text-[#0284C7] cursor-pointer"
                              >
                                {row.name}
                              </button>
                              <p className="truncate text-[11px] text-[#64748B]">{row.product || row.company || "Inquiry"}</p>
                            </div>
                          </div>
                          <span className="shrink-0 rounded-full bg-[#F0F9FF] border border-[#BAE6FD] px-2 py-0.5 text-[10px] font-extrabold text-[#0284C7]">
                            {row.mcpScore ?? 65} pts
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                          <span className="font-semibold text-[#475569]">{row.mobile || "—"}</span>
                          {Number(row.estimatedBudget || 0) > 0 ? (
                            <span className="gp-money font-bold text-emerald-700">{formatBDT(row.estimatedBudget || 0)}</span>
                          ) : null}
                        </div>
                        {overdue ? (
                          <div className="flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-[10px] font-extrabold text-rose-700">
                            <AlertTriangle className="h-3 w-3" /> Follow-up Overdue ({formatDateBD(row.nextFollowUp!)})
                          </div>
                        ) : null}
                        <div className="flex flex-wrap gap-1 pt-1 border-t border-[#F1F5F9]">
                          <Link href={`/crm/followups?leadId=${row._id}&add=1`} className="gp-btn gp-btn-ghost whitespace-nowrap px-2 py-0.5 text-[11px]">
                            Follow up
                          </Link>
                          {row.status !== "won" ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void convertToClient(row)}
                              className="gp-btn gp-btn-primary px-2 py-0.5 text-[11px]"
                            >
                              Convert
                            </button>
                          ) : null}
                          <button type="button" onClick={() => openEdit(row)} className="gp-btn gp-btn-ghost px-2 py-0.5 text-[11px]">
                            Edit
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            );
          })}
        </div>
      ) : null}

      {!loading && rows.length > 0 && viewMode === "table" ? (
        <div className="gp-table-wrap">
          <table className="gp-table w-full [&_th]:!px-2 [&_td]:!px-2 xl:[&_th]:!px-2.5 xl:[&_td]:!px-2.5">
            <thead>
              <tr>
                <th>Lead</th>
                <th>Contact</th>
                <th>Package &amp; Budget</th>
                <th>MCP Score</th>
                <th>Rating</th>
                <th>Status</th>
                <th>Next Follow-up</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const overdue = isLeadOverdue(row);
                const unscheduledHot = row.status === "open" && row.rating === "hot" && !row.nextFollowUp;
                return (
                  <tr key={row._id}>
                    <td className="min-w-[185px]">
                      <div className="flex items-center gap-2.5">
                        <ClientAvatar name={row.name} avatarUrl={row.avatarUrl} size="sm" />
                        <div className="min-w-0 text-left">
                          <button
                            type="button"
                            className="block text-left font-bold leading-snug text-[#0284C7] hover:underline cursor-pointer"
                            onClick={() => void openView(row)}
                          >
                            {row.name}
                          </button>
                          <div className="flex flex-wrap items-center gap-1 text-[11px] leading-tight text-[#64748B]">
                            <span>{[row.company, row.source].filter(Boolean).join(" · ") || "Direct"}</span>
                            {row.source === "WhatsApp Ads" ? (
                              <span className="rounded bg-pink-100 px-1.5 py-0.2 text-[9px] font-extrabold text-pink-700">
                                CTWA AD
                              </span>
                            ) : row.source === "WhatsApp Organic" ? (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.2 text-[9px] font-extrabold text-emerald-700">
                                WA ORGANIC
                              </span>
                            ) : null}
                            {row.ownerName ? <span>· {row.ownerName}</span> : null}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="flex items-center gap-1.5 font-semibold text-[#0F172A]">
                        <span>{row.mobile || "—"}</span>
                        {row.mobile ? (
                          <a href={buildTelUrl(row.mobile)} className="text-[#0284C7]" title="Call">
                            <Phone className="h-3 w-3" />
                          </a>
                        ) : null}
                        {row.whatsapp || row.mobile ? (
                          <a
                            href={buildWhatsAppUrl(
                              row.whatsapp || row.mobile,
                              buildFollowUpWhatsAppMessage({ partyName: row.name, notes: row.notes }),
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-emerald-600"
                            title="WhatsApp"
                          >
                            <MessageCircle className="h-3 w-3" />
                          </a>
                        ) : null}
                      </div>
                      {row.email ? <div className="text-[11px] text-[#64748B]">{row.email}</div> : null}
                    </td>
                    <td>
                      <div className="font-semibold text-[#0F172A]">{row.product || "—"}</div>
                      {Number(row.estimatedBudget || 0) > 0 ? (
                        <div className="gp-money text-[11px] font-bold text-emerald-700">
                          {formatBDT(row.estimatedBudget || 0)}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-0.5 text-[11px] font-extrabold text-[#0284C7]">
                          <Sparkles className="h-2.5 w-2.5" /> {row.mcpScore ?? 60}
                        </span>
                        {overdue ? (
                          <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-700">
                            OVERDUE
                          </span>
                        ) : unscheduledHot ? (
                          <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800">
                            NO TASK
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <select
                        className="gp-input min-w-[84px] !px-2 !py-1 text-xs font-bold"
                        value={row.rating || "warm"}
                        onChange={(e) => void patchRating(row, e.target.value)}
                      >
                        <option value="hot">Hot</option>
                        <option value="warm">Warm</option>
                        <option value="cold">Cold</option>
                      </select>
                    </td>
                    <td>
                      <select
                        className="gp-input min-w-[82px] !px-2 !py-1 text-xs font-bold"
                        value={row.status || "open"}
                        onChange={(e) => void patchStatus(row, e.target.value)}
                      >
                        <option value="open">Open</option>
                        <option value="won">Won</option>
                        <option value="lost">Lost</option>
                      </select>
                    </td>
                    <td className="whitespace-nowrap text-xs">
                      <span className={overdue ? "font-bold text-rose-700" : "text-[#475569]"}>
                        {row.nextFollowUp ? formatDateBD(row.nextFollowUp) : "—"}
                      </span>
                    </td>
                    <td className="whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <Link href={`/crm/followups?leadId=${row._id}&add=1`} className="gp-btn gp-btn-ghost whitespace-nowrap px-2 py-1 text-xs">
                          Follow up
                        </Link>
                        {row.status !== "won" ? (
                          <button type="button" className="gp-btn gp-btn-primary px-2 py-1 text-xs" disabled={busy} onClick={() => void convertToClient(row)}>
                            <UserCheck className="h-3 w-3" /> To client
                          </button>
                        ) : (
                          <Link href={`/crm/followups?leadId=${row._id}`} className="gp-btn gp-btn-ghost px-2 py-1 text-xs">
                            History
                          </Link>
                        )}
                        <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-xs" onClick={() => openEdit(row)}>
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-xs text-rose-600" onClick={() => void onDelete(row._id)}>
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* Add / Edit Lead Modal */}
      <Modal open={open} title={editing ? "Edit Lead" : "Add New Lead"} onClose={() => setOpen(false)} wide>
        <form className="space-y-4" onSubmit={onSubmit}>
          <ClientPhotoPicker
            value={form.avatarUrl}
            onChange={(url) => setForm({ ...form, avatarUrl: url })}
            nameForPreview={form.name || "Lead"}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Lead Name *">
              <input className="gp-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Mobile">
              <input className="gp-input" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
            </Field>
            <Field label="WhatsApp">
              <input className="gp-input" value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} />
            </Field>
            <Field label="Email">
              <input className="gp-input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Package / Service Interest">
              <input className="gp-input" value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })} placeholder="Umrah VIP, Hajj 2027, Air Ticket..." />
            </Field>
            <Field label="Estimated Budget (BDT)">
              <input type="number" min="0" className="gp-input" value={form.estimatedBudget} onChange={(e) => setForm({ ...form, estimatedBudget: e.target.value })} placeholder="160000" />
            </Field>
            <Field label="Location / Company">
              <input className="gp-input" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} />
            </Field>
            <Field label="Source">
              <input className="gp-input" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} placeholder="Facebook Ads, WhatsApp, Referral..." />
            </Field>
            <Field label="Owner">
              <input className="gp-input" value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} />
            </Field>
            <Field label="Rating">
              <select className="gp-input" value={form.rating} onChange={(e) => setForm({ ...form, rating: e.target.value })}>
                <option value="hot">Hot (Urgent)</option>
                <option value="warm">Warm</option>
                <option value="cold">Cold</option>
              </select>
            </Field>
            <Field label="Status">
              <select className="gp-input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="open">Open</option>
                <option value="won">Won</option>
                <option value="lost">Lost</option>
              </select>
            </Field>
            {!editing ? (
              <Field label="MCP Auto Follow-up">
                <select className="gp-input" value={form.autoFollowUpHours} onChange={(e) => setForm({ ...form, autoFollowUpHours: e.target.value })}>
                  <option value="2">Auto-schedule in 2 hours</option>
                  <option value="24">Auto-schedule tomorrow</option>
                  <option value="72">Auto-schedule in 3 days</option>
                  <option value="0">Manual later</option>
                </select>
              </Field>
            ) : null}
            <Field label="Notes" className="sm:col-span-2">
              <textarea className="gp-input min-h-20" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={busy}>
              {busy ? t("common.loading") : "Save Lead"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Lead Details Modal */}
      <Modal open={!!view} title="Lead Profile & Follow-ups" onClose={() => setView(null)}>
        {view ? (
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-3">
              <ClientAvatar name={view.name} avatarUrl={view.avatarUrl} size="lg" />
              <div>
                <p className="text-base font-extrabold text-[#0F172A]">{view.name}</p>
                <p className="text-xs text-[#64748B]">
                  {view.product || "Package Inquiry"} · Score {view.mcpScore ?? 60} pts
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
              <p><b>Mobile:</b> {view.mobile || "—"}</p>
              <p><b>WhatsApp:</b> {view.whatsapp || "—"}</p>
              <p><b>Email:</b> {view.email || "—"}</p>
              <p><b>Source:</b> {view.source || "—"}</p>
              <p><b>Owner:</b> {view.ownerName || "Unassigned"}</p>
              <p><b>Budget:</b> {view.estimatedBudget ? formatBDT(view.estimatedBudget) : "—"}</p>
              <p><b>Location:</b> {view.company || "—"}</p>
              <p><b>Next Follow-up:</b> {view.nextFollowUp ? formatDateBD(view.nextFollowUp) : "—"}</p>
            </div>
            {view.adReferral && (view.adReferral.headline || view.adReferral.sourceId || view.adReferral.ctwaClid) ? (
              <div className="rounded-xl border border-pink-200 bg-pink-50/60 p-2.5 text-xs space-y-0.5">
                <p className="font-extrabold text-pink-800">Click-to-WhatsApp Ad Referral</p>
                {view.adReferral.headline ? <p><b>Ad Headline:</b> {view.adReferral.headline}</p> : null}
                {view.adReferral.campaignName ? <p><b>Campaign:</b> {view.adReferral.campaignName}</p> : null}
                {view.adReferral.sourceId ? <p className="font-mono text-[11px]"><b>Ad Source ID:</b> {view.adReferral.sourceId}</p> : null}
                {view.adReferral.ctwaClid ? <p className="font-mono text-[11px] truncate"><b>CTWA Click ID:</b> {view.adReferral.ctwaClid}</p> : null}
              </div>
            ) : null}
            {view.notes ? <p className="whitespace-pre-line text-xs text-[#475569]">{view.notes}</p> : null}
            <div className="flex flex-wrap gap-2">
              {view.whatsapp || view.mobile ? (
                <a
                  href={buildWhatsAppUrl(
                    view.whatsapp || view.mobile,
                    buildFollowUpWhatsAppMessage({ partyName: view.name, notes: view.notes }),
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> Open WhatsApp
                </a>
              ) : null}
              <Link href={`/crm/followups?leadId=${view._id}&add=1`} className="gp-btn gp-btn-primary">
                Follow up
              </Link>
              {view.status !== "won" ? (
                <button type="button" className="gp-btn gp-btn-ghost" disabled={busy} onClick={() => void convertToClient(view)}>
                  Convert to client
                </button>
              ) : null}
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => openEdit(view)}>
                Edit
              </button>
            </div>
            <div className="border-t border-[#E2E8F0] pt-2 space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-extrabold uppercase text-emerald-700">
                  WhatsApp Messages ({viewWaMsgs.length})
                </p>
                {view.ownerName ? (
                  <span className="text-[11px] text-[#64748B]">Assigned: {view.ownerName}</span>
                ) : null}
              </div>
              {loadingWaMsgs ? (
                <p className="text-xs text-[#64748B]">Loading WhatsApp messages...</p>
              ) : viewWaMsgs.length === 0 ? (
                <p className="text-xs text-[#64748B]">No WhatsApp Cloud API messages recorded for this lead yet.</p>
              ) : (
                <div className="max-h-56 overflow-y-auto space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                  {viewWaMsgs.map((m) => (
                    <div
                      key={m._id}
                      className={`rounded-xl p-2 text-xs border ${
                        m.direction === "outbound"
                          ? "ml-6 bg-emerald-50 border-emerald-200"
                          : "mr-6 bg-white border-[#E2E8F0]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[#64748B] mb-1">
                        <span className="font-extrabold uppercase text-[#0F172A]">
                          {m.direction === "outbound" ? (m.isAutoReply ? "Auto Reply" : "Outbound") : "Inbound"} · {m.waPhone}
                        </span>
                        <span>
                          {formatDateBD(m.timestamp)} {m.deliveryStatus ? `· ${m.deliveryStatus}` : ""}
                        </span>
                      </div>
                      {m.text ? <p className="text-[#0F172A] whitespace-pre-line">{m.text}</p> : null}
                      {m.mediaId ? (
                        <p className="mt-1 inline-block rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-700">
                          Attachment ({m.messageType}): {m.mediaFileName || m.mediaMimeType || m.mediaId}
                        </p>
                      ) : null}
                      {m.referral?.headline ? (
                        <p className="mt-1 text-[10px] font-semibold text-pink-700">
                          Ad Referral: {m.referral.headline}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="border-t border-[#E2E8F0] pt-2">
              <p className="text-xs font-extrabold uppercase text-[#475569]">Follow-ups</p>
              {viewFollows.length === 0 ? (
                <p className="text-xs text-[#64748B]">No follow-ups yet.</p>
              ) : (
                <ul className="mt-1 space-y-1 text-xs">
                  {viewFollows.map((f) => (
                    <li key={f._id}>
                      {formatDateBD(f.scheduledAt)} · <b>{f.status}</b>
                      {f.notes ? ` — ${f.notes}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
