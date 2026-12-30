"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Baby,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  FileText,
  Filter,
  GitBranch,
  History,
  Layers,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, PageHeader, TableSkeleton } from "@/components/ui";
import { fmtDate, moneyTk } from "@/components/travel/TravelUI";
import { DynamicPurposeFields } from "@/components/travel/DynamicPurposeFields";
import PurposeFormModal from "@/components/travel/purposes/PurposeFormModal";
import PurposeBuilderTab from "@/components/travel/purposes/PurposeBuilderTab";
import AgePolicyPanel from "@/components/travel/purposes/AgePolicyPanel";
import DevicePanel from "@/components/travel/purposes/DevicePanel";
import ActivityPanel from "@/components/travel/purposes/ActivityPanel";
import { PurposeIcon } from "@/components/travel/purposes/purpose-icons";
import {
  type PurposeCapabilities,
  type PurposeRow,
  type PurposeSummary,
} from "@/components/travel/purposes/purpose-types";
import {
  PURPOSE_FIELD_TYPE_LABELS,
  applyPurposeFieldDefaults,
  normalizePurposeCode,
  type PurposeFieldDef,
} from "@/lib/travel/purpose-schema";

type TabKey = "directory" | "builder" | "age" | "device" | "activity";
type Banner = { tone: "success" | "error" | "info"; message: string } | null;

const TABS: { key: TabKey; label: string; icon: typeof LayoutGrid }[] = [
  { key: "directory", label: "Service Directory", icon: LayoutGrid },
  { key: "builder", label: "Dynamic Form Builder", icon: GitBranch },
  { key: "age", label: "Age Category Policy", icon: Baby },
  { key: "device", label: "Device Integration", icon: Cpu },
  { key: "activity", label: "Activity History", icon: History },
];

const PAGE_SIZE = 12;

function activeFieldCount(fields: PurposeFieldDef[] | undefined): number {
  return (fields || []).filter((f) => !f.archived).length;
}

export default function WorkPurposesPage() {
  const [rows, setRows] = useState<PurposeRow[]>([]);
  const [summary, setSummary] = useState<PurposeSummary | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [caps, setCaps] = useState<PurposeCapabilities>({ canManage: false, canZkteco: false, canViewInvoices: false });
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<Banner>(null);
  const [tab, setTab] = useState<TabKey>("directory");

  // Directory state (kept while switching views/tabs)
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [usageFilter, setUsageFilter] = useState("");
  const [sortBy, setSortBy] = useState<"name" | "usage" | "updated">("name");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [page, setPage] = useState(1);
  const [showCategories, setShowCategories] = useState(false);

  // Modals / drawers
  const [selectedId, setSelectedId] = useState("");
  const [formModal, setFormModal] = useState<{ nonce: number; mode: "create" | "edit"; initial: PurposeRow | null; initialStep: 1 | 2 | 3 } | null>(null);
  const [previewFor, setPreviewFor] = useState<PurposeRow | null>(null);
  const [previewValues, setPreviewValues] = useState<Record<string, string>>({});
  const [relatedFor, setRelatedFor] = useState<PurposeRow | null>(null);
  const [relatedRows, setRelatedRows] = useState<Array<Record<string, unknown>>>([]);
  const [relatedTotal, setRelatedTotal] = useState(0);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [relatedError, setRelatedError] = useState("");
  const [duplicateFor, setDuplicateFor] = useState<PurposeRow | null>(null);
  const [dupName, setDupName] = useState("");
  const [dupCode, setDupCode] = useState("");
  const [dupBusy, setDupBusy] = useState(false);
  const [dupError, setDupError] = useState("");
  const [builderSeed, setBuilderSeed] = useState<{ id: string; nonce: number } | null>(null);
  const [activityFocus, setActivityFocus] = useState<string | null>(null);
  const [busyId, setBusyId] = useState("");
  const nonceRef = useRef(0);
  const nextNonce = () => {
    nonceRef.current += 1;
    return nonceRef.current;
  };

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/travel/purposes", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "error");
      setRows((json.data || []) as PurposeRow[]);
      setSummary((json.summary || null) as PurposeSummary | null);
      setCategories((json.categories || []) as string[]);
      if (json.capabilities) setCaps(json.capabilities as PurposeCapabilities);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Could not load service purposes." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const selected = useMemo(() => rows.find((r) => r._id === selectedId) || null, [rows, selectedId]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rows) map.set(r.category || "other", (map.get(r.category || "other") || 0) + 1);
    return map;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (categoryFilter && (r.category || "other") !== categoryFilter) return false;
      if (statusFilter === "active" && r.isActive === false) return false;
      if (statusFilter === "inactive" && r.isActive !== false) return false;
      if (typeFilter === "system" && !r.isSystem) return false;
      if (typeFilter === "custom" && r.isSystem) return false;
      if (usageFilter === "used" && !(r.usageCount > 0)) return false;
      if (usageFilter === "unused" && r.usageCount > 0) return false;
      if (q) {
        const haystack = [r.name, r.code, r.category, r.description, ...(r.formFields || []).map((f) => `${f.label} ${f.key}`)].join(" ").toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === "usage") return (b.usageCount || 0) - (a.usageCount || 0) || a.name.localeCompare(b.name);
      if (sortBy === "updated") return Date.parse(b.updatedAt || "") - Date.parse(a.updatedAt || "") || a.name.localeCompare(b.name);
      return a.name.localeCompare(b.name);
    });
  }, [rows, query, categoryFilter, statusFilter, typeFilter, usageFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const filtersActive = Boolean(query || categoryFilter || statusFilter || typeFilter || usageFilter);

  function resetFilters() {
    setQuery("");
    setCategoryFilter("");
    setStatusFilter("");
    setTypeFilter("");
    setUsageFilter("");
    setPage(1);
    setShowCategories(false);
  }
  function applyFilter(updater: () => void) {
    updater();
    setPage(1);
  }

  function openCreate() {
    setSelectedId("");
    setFormModal({ nonce: nextNonce(), mode: "create", initial: null, initialStep: 1 });
  }
  function openEdit(row: PurposeRow, step: 1 | 2 | 3 = 1) {
    setSelectedId("");
    setFormModal({ nonce: nextNonce(), mode: "edit", initial: row, initialStep: step });
  }
  function openPreview(row: PurposeRow) {
    setPreviewFor(row);
    setPreviewValues(applyPurposeFieldDefaults(row.formFields || []));
  }
  function openRelated(row: PurposeRow, closeDrawer = false) {
    if (closeDrawer) setSelectedId("");
    setRelatedFor(row);
    setRelatedRows([]);
    setRelatedTotal(0);
    setRelatedError("");
    setRelatedLoading(true);
    void (async () => {
      try {
        const res = await fetch(`/api/travel/invoices?purposeCode=${encodeURIComponent(row.code)}&limit=5`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok) throw new Error(json.message || json.error || "error");
        setRelatedRows((json.data || []) as Array<Record<string, unknown>>);
        setRelatedTotal(Number(json.pagination?.total || 0));
      } catch (err) {
        setRelatedError(err instanceof Error ? err.message : "Could not load related invoices.");
      } finally {
        setRelatedLoading(false);
      }
    })();
  }
  function openDuplicate(row: PurposeRow) {
    setSelectedId("");
    setDuplicateFor(row);
    setDupName(`${row.name} Copy`);
    setDupCode(`${row.code}_copy`);
    setDupError("");
  }
  async function submitDuplicate(e: React.FormEvent) {
    e.preventDefault();
    if (!duplicateFor) return;
    setDupBusy(true);
    setDupError("");
    try {
      const res = await fetch(`/api/travel/purposes/${duplicateFor._id}/duplicate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: dupName, code: dupCode }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Duplicate failed");
      const created = json.data as PurposeRow;
      setDuplicateFor(null);
      setBanner({ tone: "success", message: `Configuration duplicated into "${created.name}" (${created.code}). No invoices, payments or system identity were copied.` });
      await load();
      setSelectedId(created._id);
    } catch (err) {
      setDupError(err instanceof Error ? err.message : "Duplicate failed");
    } finally {
      setDupBusy(false);
    }
  }

  async function toggleActive(row: PurposeRow, fromDrawer = false) {
    const next = row.isActive === false;
    const warning =
      row.isSystem || row.usageCount > 0
        ? `\n\n${row.usageCount > 0 ? `It is referenced by ${row.usageCount} invoice${row.usageCount === 1 ? "" : "s"}. Historical invoices, balances and payments stay intact.` : "This is a default system service."} ${next ? "It will become available for new invoices." : "It will be hidden from new invoice selection."}`
        : "";
    if (!window.confirm(`${next ? "Activate" : "Deactivate"} "${row.name}"?${warning}`)) return;
    setBusyId(row._id);
    try {
      const res = await fetch(`/api/travel/purposes/${row._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: next }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Update failed");
      setBanner({ tone: "success", message: `"${row.name}" ${next ? "activated" : "deactivated"}.` });
      await load();
      if (fromDrawer) setSelectedId(row._id);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Update failed" });
    } finally {
      setBusyId("");
    }
  }

  async function deletePurpose(row: PurposeRow) {
    if (!window.confirm(`Delete unused service "${row.name}"? This cannot be undone. Services used in any invoice are protected.`)) return;
    setBusyId(row._id);
    try {
      const res = await fetch(`/api/travel/purposes/${row._id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Delete failed");
      setSelectedId("");
      setBanner({ tone: "success", message: `Deleted unused service "${row.name}".` });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Delete failed" });
    } finally {
      setBusyId("");
    }
  }

  function handleTab(nextTab: TabKey) {
    if (nextTab === "directory") {
      setTab("directory");
      return;
    }
    if (nextTab === "builder") {
      setTab("builder");
      return;
    }
    if (nextTab === "activity") setActivityFocus(null);
    setTab(nextTab);
  }

  const kpiCards: Array<{
    key: string;
    label: string;
    value: number | string;
    sub?: string;
    icon: typeof Layers;
    accent: string;
    onClick: () => void;
    active?: boolean;
  }> = [
    {
      key: "total",
      label: "Total Services",
      value: summary?.totalServices ?? "—",
      sub: "All configured purposes",
      icon: Layers,
      accent: "from-[#0B1120] to-[#1D4ED8]",
      onClick: resetFilters,
      active: !filtersActive,
    },
    {
      key: "active",
      label: "Active Services",
      value: summary?.activeServices ?? "—",
      sub: "Available for new invoices",
      icon: CheckCircle2,
      accent: "from-[#047857] to-[#0F766E]",
      onClick: () => applyFilter(() => { setStatusFilter("active"); setTypeFilter(""); setUsageFilter(""); setCategoryFilter(""); }),
      active: statusFilter === "active",
    },
    {
      key: "inactive",
      label: "Inactive Services",
      value: summary?.inactiveServices ?? "—",
      sub: "Hidden from new invoice selection",
      icon: AlertCircle,
      accent: "from-[#B45309] to-[#BE123C]",
      onClick: () => applyFilter(() => { setStatusFilter("inactive"); setTypeFilter(""); setUsageFilter(""); setCategoryFilter(""); }),
      active: statusFilter === "inactive",
    },
    {
      key: "categories",
      label: "Service Categories",
      value: summary?.categoryCount ?? "—",
      sub: "Click to browse category counts",
      icon: Tag,
      accent: "from-[#6D28D9] to-[#4F46E5]",
      onClick: () => setShowCategories((v) => !v),
      active: showCategories,
    },
    {
      key: "system",
      label: "Default System Services",
      value: summary?.systemServices ?? "—",
      sub: "Protected system identities",
      icon: ShieldAlert,
      accent: "from-[#334155] to-[#0B1120]",
      onClick: () => applyFilter(() => { setTypeFilter("system"); setStatusFilter(""); setUsageFilter(""); setCategoryFilter(""); }),
      active: typeFilter === "system",
    },
    {
      key: "custom",
      label: "Custom Services",
      value: summary?.customServices ?? "—",
      sub: "Administrator-created services",
      icon: Sparkles,
      accent: "from-[#0284C7] to-[#0EA5E9]",
      onClick: () => applyFilter(() => { setTypeFilter("custom"); setStatusFilter(""); setUsageFilter(""); setCategoryFilter(""); }),
      active: typeFilter === "custom",
    },
    {
      key: "used",
      label: "Services Used in Invoices",
      value: summary?.usedServices ?? "—",
      sub: `${summary?.totalUsageCount ?? 0} total uses · ${summary?.uniqueInvoiceCount ?? 0} unique invoices`,
      icon: FileText,
      accent: "from-[#0F766E] to-[#0284C7]",
      onClick: () => applyFilter(() => { setUsageFilter("used"); setStatusFilter(""); setTypeFilter(""); setCategoryFilter(""); }),
      active: usageFilter === "used",
    },
  ];

  return (
    <div className="gp-desk">
      <PageHeader
        kicker="Shukran Air International · Module 4"
        title="Service & Workflow Management Center"
        subtitle="Manage service purposes, dynamic invoice fields and operational configurations."
        actions={
          caps.canManage ? (
            <button type="button" onClick={openCreate} className="gp-btn gp-btn-primary">
              <Plus className="h-4 w-4" /> New Service / Purpose
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white">
              <ShieldAlert className="h-3.5 w-3.5" /> Read-only access
            </span>
          )
        }
      />

      {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.key}
              type="button"
              onClick={card.onClick}
              className={`group relative overflow-hidden rounded-2xl border bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${card.active ? "border-[#0EA5E9] ring-2 ring-[#0EA5E9]/25" : "border-[#E2E8F0]"}`}
            >
              <span className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${card.accent}`} />
              <span className="flex items-center justify-between gap-2">
                <span className="text-[0.62rem] font-bold uppercase tracking-[0.12em] text-[#64748B]">{card.label}</span>
                <span className={`rounded-lg bg-gradient-to-br ${card.accent} p-1.5 text-white`}><Icon className="h-3.5 w-3.5" /></span>
              </span>
              <span className="mt-1.5 block text-2xl font-extrabold tabular-nums text-[#0F172A]">{String(card.value)}</span>
              {card.sub ? <span className="mt-0.5 block text-[0.64rem] leading-snug text-[#64748B]">{card.sub}</span> : null}
            </button>
          );
        })}
      </div>

      {showCategories ? (
        <div className="mt-3 rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wide text-[#64748B]">Services by category</p>
            <button type="button" onClick={() => setShowCategories(false)} className="rounded-lg p-1 text-[#64748B]"><X className="h-3.5 w-3.5" /></button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" onClick={() => { setCategoryFilter(""); setPage(1); setShowCategories(false); }} className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-xs font-semibold text-[#334155]">
              All categories <span className="text-[#64748B]">({rows.length})</span>
            </button>
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => { setCategoryFilter(category); setPage(1); setShowCategories(false); }}
                className="rounded-full border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs font-semibold capitalize text-[#334155] hover:border-[#0EA5E9]"
              >
                {category} <span className="text-[#64748B]">({categoryCounts.get(category) || 0})</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Tabs */}
      <div className="mt-4 flex gap-1.5 overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white/95 p-1.5 shadow-sm">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => handleTab(t.key)}
              className={`flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${active ? "bg-gradient-to-r from-[#0B1120] to-[#12325B] text-white shadow-sm" : "text-[#475569] hover:bg-[#F1F5F9]"}`}
            >
              <Icon className={`h-4 w-4 ${active ? "text-[#7DD3FC]" : "text-[#64748B]"}`} /> {t.label}
            </button>
          );
        })}
      </div>

      <div className="mt-4">
        {tab === "directory" ? (
          <div className="space-y-4">
            {/* Search & filters */}
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                  <input
                    value={query}
                    onChange={(e) => { setQuery(e.target.value); setPage(1); }}
                    placeholder="Search name, code, category, description or field label"
                    aria-label="Search services"
                    className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] py-2.5 pl-9 pr-3 text-sm text-[#0F172A] outline-none focus:border-[#0EA5E9] focus:bg-white focus:ring-2 focus:ring-[#0EA5E9]/20"
                  />
                </div>
                <select value={categoryFilter} onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }} aria-label="Filter by category" className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-medium capitalize text-[#334155] outline-none focus:border-[#0EA5E9]">
                  <option value="">All categories</option>
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} aria-label="Filter by status" className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-medium text-[#334155] outline-none focus:border-[#0EA5E9]">
                  <option value="">All statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
                <select value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }} aria-label="Filter by service type" className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-medium text-[#334155] outline-none focus:border-[#0EA5E9]">
                  <option value="">All service types</option>
                  <option value="system">Default system</option>
                  <option value="custom">Custom</option>
                </select>
                <select value={usageFilter} onChange={(e) => { setUsageFilter(e.target.value); setPage(1); }} aria-label="Filter by invoice usage" className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-medium text-[#334155] outline-none focus:border-[#0EA5E9]">
                  <option value="">Any usage</option>
                  <option value="used">Used in invoices</option>
                  <option value="unused">Unused</option>
                </select>
                <select value={sortBy} onChange={(e) => setSortBy(e.target.value as "name" | "usage" | "updated")} aria-label="Sort services" className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-medium text-[#334155] outline-none focus:border-[#0EA5E9]">
                  <option value="name">Sort: Name</option>
                  <option value="usage">Sort: Invoice usage</option>
                  <option value="updated">Sort: Last updated</option>
                </select>
                <div className="flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1">
                  <button type="button" onClick={() => setViewMode("cards")} title="Card view" aria-pressed={viewMode === "cards"} className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${viewMode === "cards" ? "bg-white text-[#0F172A] shadow-sm" : "text-[#64748B]"}`}>
                    <LayoutGrid className="h-3.5 w-3.5" /> Cards
                  </button>
                  <button type="button" onClick={() => setViewMode("table")} title="Table view" aria-pressed={viewMode === "table"} className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${viewMode === "table" ? "bg-white text-[#0F172A] shadow-sm" : "text-[#64748B]"}`}>
                    <List className="h-3.5 w-3.5" /> Table
                  </button>
                </div>
                {filtersActive ? (
                  <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-semibold text-[#334155]">
                    <RotateCcw className="h-3.5 w-3.5" /> Clear
                  </button>
                ) : null}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                <span><Filter className="mr-1 inline h-3 w-3" /> {filtered.length} of {rows.length} services{categoryFilter ? ` · category: ${categoryFilter}` : ""}{statusFilter ? ` · ${statusFilter}` : ""}{typeFilter ? ` · ${typeFilter}` : ""}{usageFilter ? ` · ${usageFilter}` : ""}</span>
                <span>Invoice usage counts exclude voided invoices. Sum of uses may exceed unique invoices when one invoice covers multiple services.</span>
              </div>
            </div>

            {loading && !rows.length ? (
              <TableSkeleton rows={6} cols={6} />
            ) : filtered.length === 0 ? (
              <EmptyState title="No services match these filters" message="Try clearing the filters, or create a new service / purpose." />
            ) : (
              <>
                {/* Card view (always visible on mobile) */}
                <div className={`grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 ${viewMode === "table" ? "md:hidden" : ""}`}>
                  {paged.map((row) => {
                    const color = row.color || "#0B1120";
                    const activeFields = activeFieldCount(row.formFields);
                    return (
                      <article
                        key={row._id}
                        onClick={() => setSelectedId(row._id)}
                        className="group relative cursor-pointer overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-[#BAE6FD] hover:shadow-md"
                      >
                        <span className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: color }} />
                        <div className="flex items-start justify-between gap-2">
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border" style={{ backgroundColor: `${color}16`, borderColor: `${color}40`, color }}>
                            <PurposeIcon icon={row.icon} code={row.code} category={row.category} className="h-5 w-5" />
                          </span>
                          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[0.62rem] font-bold ${row.isActive ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${row.isActive ? "bg-emerald-500" : "bg-rose-500"}`} /> {row.isActive ? "Active" : "Inactive"}
                          </span>
                        </div>
                        <h3 className="mt-3 truncate text-base font-bold text-[#0F172A]" title={row.name}>{row.name}</h3>
                        <p className="mt-0.5 truncate text-xs text-[#64748B]" title={row.description}>{row.description || "No description provided"}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[0.62rem] font-semibold capitalize text-[#475569]">{row.category}</span>
                          <span className="rounded-md border border-[#E2E8F0] bg-white px-1.5 py-0.5 font-mono text-[0.6rem] text-[#64748B]">{row.code}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[0.6rem] font-bold ${row.isSystem ? "border border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1]" : "border border-[#DDD6FE] bg-[#F5F3FF] text-[#6D28D9]"}`}>
                            {row.isSystem ? "DEFAULT" : "CUSTOM"}
                          </span>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          <div className="rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] px-2.5 py-1.5">
                            <p className="text-[0.58rem] font-bold uppercase tracking-wide text-[#64748B]">Configured fields</p>
                            <p className="text-sm font-extrabold text-[#0F172A]">{activeFields}{row.formFields?.some((f) => f.archived) ? <span className="ml-1 text-[0.6rem] font-semibold text-[#94A3B8]">+{row.formFields.filter((f) => f.archived).length} archived</span> : null}</p>
                          </div>
                          <div className="rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] px-2.5 py-1.5">
                            <p className="text-[0.58rem] font-bold uppercase tracking-wide text-[#64748B]">Invoice usage</p>
                            <p className="text-sm font-extrabold text-[#0F172A]">{row.usageCount}<span className="ml-1 text-[0.62rem] font-semibold text-[#64748B]">invoice{row.usageCount === 1 ? "" : "s"}</span></p>
                          </div>
                        </div>
                        <div className="mt-3 flex items-center gap-1.5">
                          <button type="button" onClick={(e) => { e.stopPropagation(); setSelectedId(row._id); }} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]">
                            <Eye className="h-3.5 w-3.5" /> View Details
                          </button>
                          {caps.canManage ? (
                            <button type="button" onClick={(e) => { e.stopPropagation(); openEdit(row); }} title={`Edit ${row.name}`} aria-label={`Edit ${row.name}`} className="inline-flex items-center justify-center rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-[#334155] hover:bg-[#F8FAFC]">
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>

                {/* Table view for desktop */}
                <div className={`${viewMode === "table" ? "hidden md:block" : "hidden"} overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-sm`}>
                  <div className="overflow-x-auto">
                    <table className="gp-table w-full min-w-[980px]">
                      <thead>
                        <tr>
                          <th>Purpose / Service</th>
                          <th>Code</th>
                          <th>Category</th>
                          <th>Configured Fields</th>
                          <th>Invoice Usage</th>
                          <th>Service Type</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paged.map((row) => (
                          <tr key={row._id}>
                            <td>
                              <button type="button" onClick={() => setSelectedId(row._id)} className="flex max-w-[320px] items-start gap-2 text-left">
                                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border" style={{ backgroundColor: `${row.color || "#0B1120"}14`, color: row.color || "#0B1120" }}>
                                  <PurposeIcon icon={row.icon} code={row.code} category={row.category} className="h-4 w-4" />
                                </span>
                                <span className="min-w-0">
                                  <span className="block truncate font-bold text-[#0F172A]">{row.name}</span>
                                  {row.description ? <span className="block truncate text-xs text-[#64748B]">{row.description}</span> : null}
                                </span>
                              </button>
                            </td>
                            <td className="font-mono text-xs">{row.code}</td>
                            <td className="capitalize">{row.category}</td>
                            <td>
                              <div className="flex max-w-[260px] flex-wrap gap-1">
                                {(row.formFields || []).filter((f) => !f.archived).slice(0, 3).map((f) => (
                                  <span key={f.key} className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[0.66rem] font-semibold">{f.label}</span>
                                ))}
                                {activeFieldCount(row.formFields) > 3 ? <span className="text-xs text-[#64748B]">+{activeFieldCount(row.formFields) - 3}</span> : null}
                                {activeFieldCount(row.formFields) === 0 ? <span className="text-xs text-[#94A3B8]">No fields</span> : null}
                              </div>
                            </td>
                            <td className="gp-money">{row.usageCount}</td>
                            <td>{row.isSystem ? <span className="rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-0.5 text-[0.64rem] font-bold text-[#0369A1]">DEFAULT</span> : <span className="rounded-full border border-[#DDD6FE] bg-[#F5F3FF] px-2 py-0.5 text-[0.64rem] font-bold text-[#6D28D9]">CUSTOM</span>}</td>
                            <td><span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[0.64rem] font-bold ${row.isActive ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}><span className={`h-1.5 w-1.5 rounded-full ${row.isActive ? "bg-emerald-500" : "bg-rose-500"}`} />{row.isActive ? "Active" : "Inactive"}</span></td>
                            <td>
                              <div className="flex items-center gap-1">
                                <button type="button" title="View details" aria-label={`View ${row.name}`} onClick={() => setSelectedId(row._id)} className="rounded-lg border border-[#E2E8F0] bg-white p-1.5 text-[#475569] hover:bg-[#F0F9FF] hover:text-[#0369A1]"><Eye className="h-4 w-4" /></button>
                                {caps.canManage ? (
                                  <>
                                    <button type="button" title="Edit service" aria-label={`Edit ${row.name}`} onClick={() => openEdit(row)} className="rounded-lg border border-[#E2E8F0] bg-white p-1.5 text-[#475569] hover:bg-[#F0F9FF] hover:text-[#0369A1]"><Pencil className="h-4 w-4" /></button>
                                    <button type="button" title={row.isActive ? "Deactivate service" : "Activate service"} aria-label={`${row.isActive ? "Deactivate" : "Activate"} ${row.name}`} disabled={busyId === row._id} onClick={() => void toggleActive(row)} className={`rounded-lg border p-1.5 ${row.isActive ? "border-rose-200 text-rose-600" : "border-emerald-200 text-emerald-600"} disabled:opacity-40`}><Power className="h-4 w-4" /></button>
                                  </>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {totalPages > 1 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-sm">
                    <p className="text-xs text-[#64748B]">Page {safePage} of {totalPages} · {filtered.length} services</p>
                    <div className="flex items-center gap-2">
                      <button type="button" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /> Previous</button>
                      <button type="button" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-40">Next <ChevronRight className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}

        {tab === "builder" ? (
          <PurposeBuilderTab
            key={builderSeed?.nonce || "builder-auto"}
            rows={rows}
            initialServiceId={builderSeed?.id || null}
            onChanged={async (message) => { setBanner({ tone: "success", message }); await load(); }}
          />
        ) : null}

        {tab === "age" ? <AgePolicyPanel canManage={caps.canManage} /> : null}
        {tab === "device" ? <DevicePanel canZkteco={caps.canZkteco} /> : null}
        {tab === "activity" ? <ActivityPanel key={activityFocus || "activity-all"} purposes={rows} initialEntityId={activityFocus} /> : null}
      </div>

      {/* Service details drawer */}
      {selected ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#0B1120]/55 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`Service details: ${selected.name}`}>
          <button type="button" aria-label="Close service details" onClick={() => setSelectedId("")} className="flex-1 cursor-default" />
          <aside className="flex h-full w-full max-w-xl flex-col overflow-hidden bg-[#F8FAFC] shadow-2xl">
            <div className="relative shrink-0 overflow-hidden bg-gradient-to-br from-[#0B1120] via-[#0F1F3D] to-[#0B355C] px-5 py-5 text-white">
              <button type="button" onClick={() => setSelectedId("")} aria-label="Close service details" className="absolute right-3 top-3 rounded-lg p-1.5 text-white/80 hover:bg-white/10"><X className="h-4 w-4" /></button>
              <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-[#7DD3FC]">Service Details</p>
              <div className="mt-2 flex items-start gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-white/10">
                  <PurposeIcon icon={selected.icon} code={selected.code} category={selected.category} className="h-6 w-6 text-[#7DD3FC]" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-xl font-extrabold tracking-tight">{selected.name}</h2>
                  <p className="mt-0.5 font-mono text-xs text-[#CBD5E1]">{selected.code}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <span className={`rounded-full px-2 py-0.5 text-[0.62rem] font-bold ${selected.isActive ? "bg-emerald-400/20 text-emerald-100" : "bg-rose-400/20 text-rose-100"}`}>{selected.isActive ? "Active" : "Inactive"}</span>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[0.62rem] font-bold capitalize text-[#E2E8F0]">{selected.category}</span>
                    <span className="rounded-full bg-[#0EA5E9]/25 px-2 py-0.5 text-[0.62rem] font-bold text-[#BAE6FD]">{selected.isSystem ? "DEFAULT SYSTEM" : "CUSTOM"}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
              {selected.description ? <p className="text-sm leading-relaxed text-[#334155]">{selected.description}</p> : <p className="text-sm italic text-[#94A3B8]">No description.</p>}
              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2"><p className="text-[0.58rem] font-bold uppercase tracking-wide text-[#64748B]">Invoices</p><p className="mt-0.5 text-base font-extrabold text-[#0F172A]">{selected.usageCount}</p></div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2"><p className="text-[0.58rem] font-bold uppercase tracking-wide text-[#64748B]">Active fields</p><p className="mt-0.5 text-base font-extrabold text-[#0F172A]">{activeFieldCount(selected.formFields)}</p></div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2"><p className="text-[0.58rem] font-bold uppercase tracking-wide text-[#64748B]">Schema version</p><p className="mt-0.5 text-base font-extrabold text-[#0F172A]">v{selected.schemaVersion || 1}</p></div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2"><p className="text-[0.58rem] font-bold uppercase tracking-wide text-[#64748B]">Last updated</p><p className="mt-0.5 text-xs font-semibold text-[#0F172A]">{fmtDate(selected.updatedAt || selected.createdAt)}</p></div>
              </div>

              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-[#64748B]">Quick Actions</p>
                  {caps.canManage ? null : <span className="text-[0.62rem] font-semibold text-[#64748B]">Read-only role</span>}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {caps.canManage ? (
                    <>
                      <button type="button" onClick={() => openEdit(selected, 1)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs font-semibold text-[#334155]"><Pencil className="h-3.5 w-3.5" /> Edit Service</button>
                      <button type="button" onClick={() => { setSelectedId(""); setBuilderSeed({ id: selected._id, nonce: nextNonce() }); setTab("builder"); }} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs font-semibold text-[#334155]"><SlidersHorizontal className="h-3.5 w-3.5" /> Configure Fields</button>
                    </>
                  ) : null}
                  <button type="button" onClick={() => openPreview(selected)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs font-semibold text-[#334155]"><Eye className="h-3.5 w-3.5" /> Preview Invoice Form</button>
                  {caps.canViewInvoices ? (
                    <button type="button" onClick={() => openRelated(selected, true)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs font-semibold text-[#334155]"><FileText className="h-3.5 w-3.5" /> View Related Invoices</button>
                  ) : null}
                  {caps.canManage ? (
                    <button type="button" onClick={() => openDuplicate(selected)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs font-semibold text-[#334155]"><Copy className="h-3.5 w-3.5" /> Duplicate Configuration</button>
                  ) : null}
                  <button type="button" onClick={() => { setActivityFocus(selected._id); setTab("activity"); setSelectedId(""); }} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs font-semibold text-[#334155]"><History className="h-3.5 w-3.5" /> View Activity History</button>
                  {caps.canManage ? (
                    <button type="button" disabled={busyId === selected._id} onClick={() => void toggleActive(selected, true)} className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold disabled:opacity-40 ${selected.isActive ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
                      <Power className="h-3.5 w-3.5" /> {selected.isActive ? "Deactivate" : "Activate"}
                    </button>
                  ) : null}
                  {caps.canManage && !selected.isSystem && selected.usageCount === 0 ? (
                    <button type="button" disabled={busyId === selected._id} onClick={() => void deletePurpose(selected)} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-2.5 py-2 text-xs font-semibold text-rose-600 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" /> Delete Unused</button>
                  ) : null}
                </div>
                {caps.canManage && selected.usageCount > 0 && !selected.isActive ? (
                  <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[0.68rem] font-medium text-amber-900">Inactive service — it is hidden from new invoice selection, but its {selected.usageCount} invoice{selected.usageCount === 1 ? "" : "s"}, balances and payment history remain intact.</p>
                ) : null}
                {selected.isSystem ? <p className="mt-2 text-[0.68rem] text-[#64748B]">Default system service: the code is protected and this service cannot be deleted.</p> : null}
              </div>

              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-[#64748B]">Configured Fields ({activeFieldCount(selected.formFields)})</p>
                {(selected.formFields || []).filter((f) => !f.archived).length === 0 ? (
                  <p className="mt-2 text-xs text-[#64748B]">No dynamic fields configured.</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {selected.formFields.filter((f) => !f.archived).map((f) => (
                      <div key={f.key} className="rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-[#0F172A]">{f.label}</span>
                          <span className="rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-0.5 text-[0.58rem] font-bold text-[#0369A1]">{PURPOSE_FIELD_TYPE_LABELS[f.type] || f.type}</span>
                          {f.required ? <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[0.58rem] font-bold text-rose-700">Required</span> : null}
                          {f.condition ? <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[0.58rem] font-bold text-violet-700">Conditional</span> : null}
                        </div>
                        <p className="mt-0.5 font-mono text-[0.62rem] text-[#94A3B8]">{f.key}</p>
                        {f.helpText ? <p className="mt-1 text-[0.68rem] text-[#64748B]">{f.helpText}</p> : null}
                        {f.options?.length ? <p className="mt-1 text-[0.66rem] text-[#64748B]">Options ({f.options.length}): {f.options.slice(0, 6).join(", ")}{f.options.length > 6 ? "…" : ""}</p> : null}
                        {f.condition ? (
                          <p className="mt-1 text-[0.66rem] text-[#64748B]">
                            {f.condition.action === "require" ? "Required when" : f.condition.action === "hide" ? "Hidden when" : "Shown when"} “{selected.formFields.find((x) => x.key === f.condition?.field)?.label || f.condition.field}” {f.condition.operator.replace(/_/g, " ")}{f.condition.value ? `: ${f.condition.value}` : ""}.
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
                {(selected.formFields || []).some((f) => f.archived) ? (
                  <div className="mt-2 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 text-[0.68rem] text-[#64748B]">
                    Archived fields ({selected.formFields.filter((f) => f.archived).length}):{" "}
                    {selected.formFields.filter((f) => f.archived).map((f) => `${f.label} (${f.key})`).join(", ")}. Their historical invoice values remain stored by key.
                  </div>
                ) : null}
              </div>

              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-[0.68rem] leading-relaxed text-amber-900">
                <p className="flex items-center gap-1.5 text-xs font-bold"><ShieldAlert className="h-3.5 w-3.5" /> Historical &amp; dependency protection</p>
                <ul className="mt-1 list-inside list-disc space-y-0.5">
                  <li>Invoice values are stored by stable field keys in <span className="font-mono">serviceDetails</span>; renaming a label never rewrites history.</li>
                  <li>Removed fields are archived, not deleted. Existing invoices keep their original values and amounts.</li>
                  <li>New required fields apply only to newly created invoices; historical invoices are never re-validated.</li>
                  <li>Deactivating a service preserves all invoices, balances, payments and reports.</li>
                </ul>
              </div>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Create / Edit wizard */}
      {formModal ? (
        <PurposeFormModal
          key={formModal.nonce}
          mode={formModal.mode}
          initial={formModal.initial}
          initialStep={formModal.initialStep}
          categories={categories}
          onClose={() => setFormModal(null)}
          onSaved={async (message, saved) => {
            setFormModal(null);
            setBanner({ tone: "success", message });
            await load();
            if (saved?._id) setSelectedId(saved._id);
          }}
        />
      ) : null}

      {/* Invoice form preview modal */}
      {previewFor ? (
        <Modal open title={`Invoice Form Preview — ${previewFor.name}`} onClose={() => setPreviewFor(null)} wide scrollBody>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2 text-xs font-medium text-[#0C4A6E]">
              <span>Preview only — this does not create an invoice, record a payment or change a passenger.</span>
              <span className="rounded-full border border-[#BAE6FD] bg-white/70 px-2 py-0.5 font-mono text-[0.62rem]">{previewFor.code}</span>
            </div>
            {previewFor.description ? <p className="text-xs text-[#475569]">{previewFor.description}</p> : null}
            {previewFor.formFields.filter((f) => !f.archived).length ? (
              <DynamicPurposeFields
                fields={previewFor.formFields}
                values={previewValues}
                onChange={(key, value) => setPreviewValues((prev) => ({ ...prev, [key]: value }))}
                purposeCode={previewFor.code}
                idPrefix="purpose-preview-modal"
              />
            ) : (
              <p className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-6 text-center text-sm text-[#64748B]">This service has no active dynamic fields.</p>
            )}
            {previewFor.formFields.some((f) => f.archived) ? (
              <p className="text-[0.68rem] text-[#64748B]">Archived fields are hidden from new invoice forms but kept for historical invoices.</p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2 border-t border-[#E2E8F0] pt-3">
              <button type="button" onClick={() => setPreviewFor(null)} className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-semibold text-[#334155]">Close Preview</button>
              {caps.canManage ? (
                <button type="button" onClick={() => { const p = previewFor; setPreviewFor(null); openEdit(p, 2); }} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-4 py-2 text-sm font-semibold text-white">
                  <SlidersHorizontal className="h-4 w-4" /> Configure Fields
                </button>
              ) : null}
            </div>
          </div>
        </Modal>
      ) : null}

      {/* Related invoices modal */}
      {relatedFor ? (
        <Modal open title={`Related Invoices — ${relatedFor.name}`} onClose={() => setRelatedFor(null)} wide scrollBody>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#475569]">
              <span>Read-only list using the existing Smart Invoices API. Total related invoices: <b>{relatedTotal}</b>.</span>
              <Link href="/travel/invoices" className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155]">
                Open Smart Invoices <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
            {relatedLoading ? (
              <div className="px-2 py-6 text-sm text-[#64748B]">Loading related invoices…</div>
            ) : relatedError ? (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{relatedError}</div>
            ) : relatedRows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-8 text-center text-sm text-[#64748B]">No invoices have used this service yet.</div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0]">
                <div className="overflow-x-auto">
                  <table className="gp-table w-full min-w-[720px]">
                    <thead>
                      <tr><th>Invoice</th><th>Date</th><th>Passenger / Client</th><th>Total</th><th>Outstanding</th><th>Status</th><th /></tr>
                    </thead>
                    <tbody>
                      {relatedRows.map((inv) => {
                        const passenger = (inv.passengerId as { fullName?: string; paxCode?: string } | undefined) || {};
                        const agent = (inv.agentId as { name?: string } | undefined) || {};
                        const id = String(inv._id || "");
                        return (
                          <tr key={id}>
                            <td className="font-mono text-xs">{String(inv.invoiceNo || "")}</td>
                            <td className="text-xs">{fmtDate(inv.invoiceDate as string | undefined)}</td>
                            <td className="text-xs">{passenger.fullName || agent.name || stageClient(inv)}</td>
                            <td className="gp-money text-xs">{moneyTk(Number(inv.totalAmount || 0))}</td>
                            <td className="gp-money text-xs">{moneyTk(Number(inv.outstandingAmount || 0))}</td>
                            <td className="text-xs"><span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[0.62rem] font-bold uppercase text-[#475569]">{String(inv.paymentStatus || "—").replace(/_/g, " ")}</span></td>
                            <td><Link href={`/travel/invoices/${id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-[#0369A1] underline">Open <ArrowRight className="h-3 w-3" /></Link></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            <div className="flex justify-end border-t border-[#E2E8F0] pt-3">
              <button type="button" onClick={() => setRelatedFor(null)} className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-semibold text-[#334155]">Close</button>
            </div>
          </div>
        </Modal>
      ) : null}

      {/* Duplicate modal */}
      {duplicateFor ? (
        <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-[#0B1120]/55 p-4 backdrop-blur-sm">
          <form onSubmit={submitDuplicate} className="my-12 w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
            <div className="flex items-center justify-between rounded-t-2xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-5 py-4">
              <div>
                <p className="text-[0.6rem] font-bold uppercase tracking-[0.2em] text-[#7DD3FC]">Duplicate configuration</p>
                <h3 className="text-base font-bold text-white">{duplicateFor.name}</h3>
              </div>
              <button type="button" onClick={() => setDuplicateFor(null)} aria-label="Close duplicate dialog" className="rounded-lg p-1.5 text-white/80 hover:bg-white/10"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3 px-5 py-4">
              <p className="text-xs leading-relaxed text-[#475569]">Creates a new custom service with the same description, category, visual settings and active field definitions (excluding archived fields). Invoices, payments, passengers, balances, orders, registrations, activity logs and system identity are never copied.</p>
              <Field label="New service name *">
                <input required className="gp-input" value={dupName} onChange={(e) => setDupName(e.target.value)} />
              </Field>
              <Field label="New unique service code *">
                <input required className="gp-input font-mono" value={dupCode} onChange={(e) => setDupCode(normalizePurposeCode(e.target.value))} />
                <p className="mt-1 text-[0.66rem] text-[#64748B]">Codes are permanent identifiers. The original code is <span className="font-mono">{duplicateFor.code}</span>.</p>
              </Field>
              {dupError ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{dupError}</div> : null}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#E2E8F0] px-5 py-3">
              <button type="button" onClick={() => setDuplicateFor(null)} className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-semibold text-[#334155]">Cancel</button>
              <button type="submit" disabled={dupBusy} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {dupBusy ? "Duplicating…" : "Create Duplicate"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}

/** Safe client label for invoice rows when only clientType is available (never exposes private data). */
function stageClient(inv: Record<string, unknown>): string {
  const type = String(inv.clientType || "").toLowerCase();
  if (type === "agent") return "Agent client";
  if (type === "direct") return "Direct client";
  return "—";
}
