"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  BellRing,
  Camera,
  FileText,
  LayoutGrid,
  List,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
  Wallet,
} from "lucide-react";
import { EmptyState, Modal } from "@/components/ui";
import { ClientAvatar, ClientPhotoPicker } from "@/components/crm/ClientAvatar";
import { McpAlertBar } from "@/components/crm/McpAlertBar";
import { buildFollowUpWhatsAppMessage, buildTelUrl, buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { formatBDT } from "@/lib/utils";
import { useDebouncedValue } from "@/lib/hooks";

type Customer = {
  _id: string;
  name: string;
  nameBn?: string;
  mobile?: string;
  phone?: string;
  whatsapp?: string;
  address?: string;
  city?: string;
  location?: string;
  contactPerson?: string;
  group?: string;
  nid?: string;
  bin?: string;
  tin?: string;
  creditLimit?: number;
  balance?: number;
  openingBalance?: number;
  email?: string;
  notes?: string;
  avatarUrl?: string;
  mcpPriority?: "urgent" | "high" | "normal";
  tags?: string[];
  lat?: number;
  lng?: number;
};

type FormState = {
  name: string;
  nameBn: string;
  contactPerson: string;
  group: string;
  mobile: string;
  phone: string;
  whatsapp: string;
  email: string;
  location: string;
  city: string;
  address: string;
  nid: string;
  bin: string;
  tin: string;
  creditLimit: string;
  openingBalance: string;
  notes: string;
  avatarUrl: string;
  mcpPriority: "urgent" | "high" | "normal";
  tagsText: string;
  lat: string;
  lng: string;
};

const emptyForm: FormState = {
  name: "",
  nameBn: "",
  contactPerson: "",
  group: "",
  mobile: "",
  phone: "",
  whatsapp: "",
  email: "",
  location: "",
  city: "",
  address: "",
  nid: "",
  bin: "",
  tin: "",
  creditLimit: "0",
  openingBalance: "0",
  notes: "",
  avatarUrl: "",
  mcpPriority: "normal",
  tagsText: "",
  lat: "",
  lng: "",
};

const CUSTOMER_GROUPS = [
  "Hajj VIP",
  "Hajj",
  "Umrah",
  "Air Ticket",
  "Work Visa",
  "Corporate",
  "VIP",
  "Residential",
  "AMC",
  "Dealer",
  "Wholesale",
  "Retail",
];

function priorityBadge(p?: string) {
  if (p === "urgent") return "border-rose-200 bg-rose-50 text-rose-700";
  if (p === "high") return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-sky-200 bg-sky-50 text-[#0284C7]";
}

export default function CustomersPage() {
  const t = useTranslations();
  const locale = useLocale();
  const bn = locale === "bn";
  const [rows, setRows] = useState<Customer[]>([]);
  const [q, setQ] = useState("");
  const [groupFilter, setGroupFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const debouncedQ = useDebouncedValue(q, 300);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ type: "customer", limit: "200" });
      if (debouncedQ.trim()) qs.set("q", debouncedQ.trim());
      const res = await fetch(`/api/contacts?${qs}`);
      const json = await res.json();
      if (!res.ok) throw new Error("load_failed");
      setRows(json.data || []);
    } catch {
      setMessage(t("common.error"));
    } finally {
      setLoading(false);
    }
  }, [debouncedQ, t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setMessage("");
    setModalOpen(true);
  }

  function openEdit(row: Customer) {
    setEditing(row);
    setForm({
      name: row.name || "",
      nameBn: row.nameBn || "",
      contactPerson: row.contactPerson || "",
      group: row.group || "",
      mobile: row.mobile || "",
      phone: row.phone || "",
      whatsapp: row.whatsapp || "",
      email: row.email || "",
      location: row.location || "",
      city: row.city || "",
      address: row.address || "",
      nid: row.nid || "",
      bin: row.bin || "",
      tin: row.tin || "",
      creditLimit: String(row.creditLimit ?? 0),
      openingBalance: String(row.openingBalance ?? 0),
      notes: row.notes || "",
      avatarUrl: row.avatarUrl || "",
      mcpPriority: row.mcpPriority || "normal",
      tagsText: Array.isArray(row.tags) ? row.tags.join(", ") : "",
      lat: row.lat ? String(row.lat) : "",
      lng: row.lng ? String(row.lng) : "",
    });
    setModalOpen(true);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.mobile.trim()) {
      setMessage(bn ? "নাম ও মোবাইল আবশ্যক" : "Name and mobile are required");
      return;
    }
    setBusy(true);
    setMessage("");
    const tags = form.tagsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const payload: Record<string, unknown> = {
      type: "customer",
      name: form.name.trim(),
      nameBn: form.nameBn.trim(),
      contactPerson: form.contactPerson.trim(),
      group: form.group.trim(),
      mobile: form.mobile.trim(),
      phone: form.phone.trim(),
      whatsapp: form.whatsapp.trim(),
      email: form.email.trim(),
      location: form.location.trim(),
      city: form.city.trim(),
      address: form.address.trim(),
      nid: form.nid.trim(),
      bin: form.bin.trim(),
      tin: form.tin.trim(),
      creditLimit: Number(form.creditLimit || 0),
      openingBalance: Number(form.openingBalance || 0),
      notes: form.notes.trim(),
      avatarUrl: form.avatarUrl,
      mcpPriority: form.mcpPriority,
      tags,
      lat: form.lat.trim() || null,
      lng: form.lng.trim() || null,
    };
    if (!editing) {
      payload.balance = Number(form.openingBalance || 0);
    }
    try {
      const res = await fetch(editing ? `/api/contacts/${editing._id}` : "/api/contacts", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("fail");
      setModalOpen(false);
      await load();
    } catch {
      setMessage(t("common.error"));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: string) {
    if (!confirm(bn ? "কাস্টমার মুছবেন?" : "Delete customer?")) return;
    await fetch(`/api/contacts/${id}`, { method: "DELETE" });
    await load();
  }

  const visibleRows =
    groupFilter === "all"
      ? rows
      : rows.filter((c) => String(c.group || "").toLowerCase() === groupFilter.toLowerCase());
  const totalReceivable = rows.reduce((s, r) => s + Math.max(0, Number(r.balance || 0)), 0);
  const urgentCount = rows.filter((r) => r.mcpPriority === "urgent" || r.mcpPriority === "high").length;
  const photoCount = rows.filter((r) => Boolean(r.avatarUrl)).length;
  const availableGroups = Array.from(new Set(rows.map((r) => r.group).filter(Boolean))) as string[];

  return (
    <div className="gp-desk space-y-4">
      {/* Dynamic Colorful Hero */}
      <section
        className="relative overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-4 text-white shadow-[0_18px_42px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #0F172A 50%, #0B3556 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #0EA5E9 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#38BDF8]">
              <Sparkles className="h-3.5 w-3.5" /> MCP CRM · CLIENT DIRECTORY
            </p>
            <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-white">
              {t("nav.customers")}
            </h1>
            <p className="mt-0.5 text-xs text-[#CBD5E1]">
              Client portraits, priority alerts, follow-ups, and live receivable ledgers in one colorful workspace.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
              <input
                className="w-52 rounded-xl border border-white/15 bg-white/10 py-2 pl-8 pr-3 text-xs font-semibold text-white placeholder-[#94A3B8] focus:border-[#38BDF8] focus:outline-none"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search name, phone, city..."
              />
            </div>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#6366F1] px-4 py-2 text-xs font-extrabold text-white shadow-md hover:opacity-95 cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Add Client
            </button>
          </div>
        </div>
      </section>

      <McpAlertBar onActionComplete={() => void load()} />

      {/* 4 Vibrant Colorful KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-white to-[#F0F9FF] p-3.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase text-[#0284C7]">Total Clients</span>
            <Users className="h-4 w-4 text-[#0284C7]" />
          </div>
          <p className="gp-money mt-1 text-2xl font-extrabold text-[#0F172A]">{rows.length}</p>
          <p className="text-[11px] text-[#64748B]">{availableGroups.length} active segments</p>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-gradient-to-br from-white to-[#FFF1F2] p-3.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase text-rose-700">Total Receivable</span>
            <Wallet className="h-4 w-4 text-rose-600" />
          </div>
          <p className="gp-money mt-1 text-2xl font-extrabold text-rose-700">{formatBDT(totalReceivable, locale)}</p>
          <p className="text-[11px] text-[#64748B]">
            {rows.filter((r) => Number(r.balance || 0) > 0).length} clients with due balance
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-white to-[#FFFBEB] p-3.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase text-amber-800">Priority Alerts</span>
            <BellRing className="h-4 w-4 text-amber-600" />
          </div>
          <p className="gp-money mt-1 text-2xl font-extrabold text-amber-800">{urgentCount}</p>
          <p className="text-[11px] text-[#64748B]">Urgent / High-priority clients</p>
        </div>

        <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-white to-[#F5F3FF] p-3.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase text-violet-700">Client Portraits</span>
            <Camera className="h-4 w-4 text-violet-600" />
          </div>
          <p className="gp-money mt-1 text-2xl font-extrabold text-violet-700">{photoCount}</p>
          <p className="text-[11px] text-[#64748B]">Profiles with photo uploaded</p>
        </div>
      </div>

      {/* Filter & View Switch Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setGroupFilter("all")}
            className={`rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
              groupFilter === "all"
                ? "bg-[#0F172A] text-white"
                : "border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#0EA5E9]"
            }`}
          >
            All ({rows.length})
          </button>
          {availableGroups.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGroupFilter(groupFilter === g ? "all" : g)}
              className={`rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                groupFilter === g
                  ? "bg-gradient-to-r from-[#0EA5E9] to-[#6366F1] text-white"
                  : "border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#0EA5E9]"
              }`}
            >
              {g}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1">
          <button
            type="button"
            onClick={() => setViewMode("cards")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold cursor-pointer ${
              viewMode === "cards" ? "bg-white text-[#0F172A] shadow-sm" : "text-[#64748B]"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" /> Cards
          </button>
          <button
            type="button"
            onClick={() => setViewMode("table")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold cursor-pointer ${
              viewMode === "table" ? "bg-white text-[#0F172A] shadow-sm" : "text-[#64748B]"
            }`}
          >
            <List className="h-3.5 w-3.5" /> Table
          </button>
        </div>
      </div>

      {message ? <p className="text-sm font-semibold text-rose-600">{message}</p> : null}

      {loading ? (
        <EmptyState message={t("app.loading")} />
      ) : visibleRows.length === 0 ? (
        <EmptyState message={t("common.noData")} />
      ) : viewMode === "cards" ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visibleRows.map((c) => {
            const name = bn && c.nameBn ? c.nameBn : c.name;
            const bal = Number(c.balance || 0);
            return (
              <div
                key={c._id}
                className="group relative flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-[#0EA5E9] hover:shadow-md"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <ClientAvatar name={name} avatarUrl={c.avatarUrl} size="lg" />
                      <div className="min-w-0">
                        <Link
                          href={`/contacts/${c._id}/statement`}
                          className="block truncate text-sm font-extrabold text-[#0F172A] hover:text-[#0284C7] hover:underline"
                        >
                          {name}
                        </Link>
                        <p className="truncate text-xs text-[#64748B]">
                          {c.group || "Client"} {c.city ? `· ${c.city}` : ""}
                        </p>
                      </div>
                    </div>
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase ${priorityBadge(c.mcpPriority)}`}>
                      {c.mcpPriority || "normal"}
                    </span>
                  </div>

                  <div className="mt-3 space-y-1 text-xs text-[#475569]">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="h-3.5 w-3.5 text-[#0EA5E9]" /> {c.mobile || "—"}
                        {c.mobile ? (
                          <a href={buildTelUrl(c.mobile)} className="font-bold text-[#0284C7] hover:underline" title={`Call ${c.mobile}`}>
                            Call
                          </a>
                        ) : null}
                      </span>
                      {c.whatsapp || c.mobile ? (
                        <a
                          href={buildWhatsAppUrl(c.whatsapp || c.mobile, buildFollowUpWhatsAppMessage({ partyName: name }))}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline"
                        >
                          <MessageCircle className="h-3 w-3" /> WhatsApp
                        </a>
                      ) : null}
                    </div>
                    {c.address || c.location ? (
                      <p className="flex items-center gap-1.5 truncate text-[11px] text-[#64748B]">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
                        {[c.location, c.city, c.address].filter(Boolean).join(" · ")}
                      </p>
                    ) : null}
                  </div>

                  {Array.isArray(c.tags) && c.tags.length > 0 ? (
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {c.tags.map((tag) => (
                        <span key={tag} className="rounded-md bg-[#F1F5F9] px-2 py-0.5 text-[10px] font-bold text-[#475569]">
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="mt-3 space-y-2 border-t border-[#F1F5F9] pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase text-[#64748B]">Receivable</span>
                      <p className={`gp-money whitespace-nowrap text-sm font-extrabold ${bal > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                        {formatBDT(bal, locale)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button type="button" className="gp-btn gp-btn-ghost px-2 py-1" onClick={() => openEdit(c)} title="Edit">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-rose-600" onClick={() => void onDelete(c._id)} title="Delete">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Link
                      href={`/contacts/${c._id}/statement`}
                      className="gp-btn gp-btn-primary w-full justify-center whitespace-nowrap px-2.5 py-1.5 text-xs"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0" /> Ledger
                    </Link>
                    <Link
                      href={`/crm/client-followups/${c._id}`}
                      className="gp-btn gp-btn-ghost w-full justify-center whitespace-nowrap px-2.5 py-1.5 text-xs"
                    >
                      Follow-up
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr>
                <th>Client</th>
                <th>Contact</th>
                <th>Area</th>
                <th>Group</th>
                <th>Priority</th>
                <th>Receivable</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((c) => {
                const name = bn && c.nameBn ? c.nameBn : c.name;
                return (
                  <tr key={c._id}>
                    <td>
                      <div className="flex items-center gap-2.5">
                        <ClientAvatar name={name} avatarUrl={c.avatarUrl} size="sm" />
                        <div className="min-w-0">
                          <Link href={`/contacts/${c._id}/statement`} className="font-bold text-[#0284C7] hover:underline">
                            {name}
                          </Link>
                          {c.address ? <p className="max-w-[14rem] truncate text-[11px] text-[#64748B]">{c.address}</p> : null}
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="font-semibold">{c.mobile || "—"}</span>
                      {c.whatsapp ? <p className="text-[11px] text-emerald-700">WA {c.whatsapp}</p> : null}
                    </td>
                    <td>{[c.location, c.city].filter(Boolean).join(" · ") || "—"}</td>
                    <td>{c.group || "—"}</td>
                    <td>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase ${priorityBadge(c.mcpPriority)}`}>
                        {c.mcpPriority || "normal"}
                      </span>
                    </td>
                    <td className="gp-money font-bold">{formatBDT(c.balance || 0, locale)}</td>
                    <td>
                      <div className="flex flex-nowrap items-center gap-1">
                        <Link href={`/contacts/${c._id}/statement`} className="gp-btn gp-btn-primary whitespace-nowrap px-2">
                          <FileText className="h-3.5 w-3.5" /> Ledger
                        </Link>
                        <Link href={`/crm/client-followups/${c._id}`} className="gp-btn gp-btn-ghost whitespace-nowrap px-2">
                          Follow-up
                        </Link>
                        <button type="button" className="gp-btn gp-btn-ghost px-2" onClick={() => openEdit(c)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" className="gp-btn gp-btn-ghost px-2 text-rose-600" onClick={() => void onDelete(c._id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Add / Edit Client Modal with Photo Upload */}
      <Modal
        open={modalOpen}
        wide
        title={editing ? "Edit Client" : "Add New Client"}
        onClose={() => {
          if (!busy) {
            setModalOpen(false);
            setEditing(null);
          }
        }}
      >
        <form onSubmit={onSubmit} className="space-y-4">
          <ClientPhotoPicker
            value={form.avatarUrl}
            onChange={(url) => setField("avatarUrl", url)}
            nameForPreview={form.name || "Client"}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className="gp-field-label">Client Name *</span>
              <input className="gp-input" required value={form.name} onChange={(e) => setField("name", e.target.value)} />
            </label>
            <label>
              <span className="gp-field-label">Mobile *</span>
              <input className="gp-input" required value={form.mobile} onChange={(e) => setField("mobile", e.target.value)} />
            </label>
            <label>
              <span className="gp-field-label">WhatsApp</span>
              <input className="gp-input" value={form.whatsapp} onChange={(e) => setField("whatsapp", e.target.value)} />
            </label>
            <label>
              <span className="gp-field-label">Email</span>
              <input className="gp-input" type="email" value={form.email} onChange={(e) => setField("email", e.target.value)} />
            </label>
            <label>
              <span className="gp-field-label">Segment / Group</span>
              <select className="gp-input" value={form.group} onChange={(e) => setField("group", e.target.value)}>
                <option value="">Select group</option>
                {CUSTOMER_GROUPS.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="gp-field-label">MCP Alert Priority</span>
              <select
                className="gp-input"
                value={form.mcpPriority}
                onChange={(e) => setField("mcpPriority", e.target.value as "urgent" | "high" | "normal")}
              >
                <option value="normal">Normal</option>
                <option value="high">High Priority</option>
                <option value="urgent">Urgent Alert</option>
              </select>
            </label>
            <label>
              <span className="gp-field-label">Contact Person</span>
              <input className="gp-input" value={form.contactPerson} onChange={(e) => setField("contactPerson", e.target.value)} />
            </label>
            <label>
              <span className="gp-field-label">City / Area</span>
              <input className="gp-input" value={form.city} onChange={(e) => setField("city", e.target.value)} placeholder="Dhaka, Sylhet..." />
            </label>
            <label className="sm:col-span-2">
              <span className="gp-field-label">Address</span>
              <input className="gp-input" value={form.address} onChange={(e) => setField("address", e.target.value)} />
            </label>
            <label>
              <span className="gp-field-label">Opening Balance (BDT)</span>
              <input type="number" className="gp-input" value={form.openingBalance} onChange={(e) => setField("openingBalance", e.target.value)} />
            </label>
            <label>
              <span className="gp-field-label">Tags (comma separated)</span>
              <input className="gp-input" value={form.tagsText} onChange={(e) => setField("tagsText", e.target.value)} placeholder="Hajj 2027, VIP Family" />
            </label>
            <label className="sm:col-span-2">
              <span className="gp-field-label">Notes</span>
              <input className="gp-input" value={form.notes} onChange={(e) => setField("notes", e.target.value)} />
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={busy} onClick={() => setModalOpen(false)}>
              {t("common.cancel")}
            </button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={busy}>
              {busy ? "Saving..." : t("common.save")}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
