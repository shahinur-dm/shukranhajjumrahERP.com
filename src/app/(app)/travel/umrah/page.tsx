"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import {
  Activity,
  ArrowUpRight,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  Eye,
  FileText,
  Landmark,
  Pencil,
  Plane,
  Plus,
  Printer,
  Search,
  UserPlus,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, TableSkeleton } from "@/components/ui";
import { fmtDate, moneyTk } from "@/components/travel/TravelUI";
import { costComponentsPayload, emptyCostComponents, PackageCostingFields, type CostComponentForm } from "@/components/travel/PackageCostingFields";
import { BRAND } from "@/lib/brand";
import PassengerSearchSelect, { type ActiveMembershipLite, type PassengerLite } from "@/components/travel/PassengerSearchSelect";
import RecordPaymentModal, { type PayInvoiceLike } from "@/components/travel/RecordPaymentModal";
import GroupFlightsTab from "@/components/travel/group/GroupFlightsTab";

type GroupRow = {
  _id: string;
  groupCode: string;
  groupName: string;
  travelMonth: string;
  departureDate?: string;
  returnDate?: string;
  packageName: string;
  packagePrice: number;
  paxLimit: number;
  status: string;
  isActive?: boolean;
  tier?: string;
  airline?: string;
  makkahHotel?: string;
  madinahHotel?: string;
  makkahDistance?: string;
  madinahDistance?: string;
  foodIncluded?: string;
  transport?: string;
  notes?: string;
  occupiedSeats: number;
  availableSeats: number;
  totalGroupPrice: number;
  totalBilling: number;
  totalCollected: number;
  totalOutstanding: number;
};

type MemberRow = {
  _id: string;
  packageSubOption?: string;
  agreedPrice: number;
  notes?: string;
  assignedAt?: string;
  passengerId?: {
    _id?: string;
    fullName?: string;
    passportNumber?: string;
    passportExpiryDate?: string;
    paxCode?: string;
    mobile?: string;
    ageCategory?: string;
    gender?: string;
    photoName?: string;
    agentId?: { name?: string; agentCode?: string } | string | null;
  } | null;
  invoiceId?: {
    _id?: string;
    invoiceNo?: string;
    subtotal?: number;
    discount?: number;
    tax?: number;
    totalAmount?: number;
    paidAmount?: number;
    outstandingAmount?: number;
    paymentStatus?: string;
    dueDate?: string;
  } | null;
  tasks?: Array<{ taskType?: string; status?: string; pnrNumber?: string; ticketNumber?: string; flightDate?: string }>;
  flights?: Array<Record<string, unknown>>;
};

type DetailData = {
  group: GroupRow;
  summary: {
    occupiedSeats: number;
    availableSeats: number;
    totalGroupPrice: number;
    totalBilling: number;
    totalCollected: number;
    totalOutstanding: number;
    totalDiscounts?: number;
    estimatedDirectCosts?: number;
    actualDirectCosts?: number;
    agentCommissions?: number;
    vendorPayables?: number;
    estimatedGroupProfit?: number;
    recognizedGroupContribution?: number | null;
    profitMargin?: number | null;
    costCompleteness?: string;
  };
  members: MemberRow[];
  sharedCosts?: Array<{
    _id: string;
    costNo: string;
    serviceType: string;
    description?: string;
    totalCost: number;
    basis: string;
    vendorId?: { name?: string; vendorCode?: string } | null;
    vendorBillId?: { _id?: string; billNo?: string; totalCost?: number; paidAmount?: number; outstandingAmount?: number; status?: string } | null;
    allocations?: Array<{ passengerId?: { fullName?: string; paxCode?: string } | null; invoiceId?: { invoiceNo?: string } | null; weight?: number; amount: number }>;
  }>;
  flights: Array<Record<string, unknown>>;
  activity: Array<{ _id?: string; action?: string; summary?: string; actorName?: string; createdAt?: string }>;
  canManage: boolean;
  canRecordPayment?: boolean;
  canApplyDiscount?: boolean;
  isAdmin: boolean;
  canViewSms?: boolean;
  canManageSms?: boolean;
};

type PassengerOption = {
  _id: string;
  fullName: string;
  paxCode?: string;
  passportNumber?: string;
  mobile?: string;
};

const TABS = ["Overview", "Members", "Financials", "Visa & Documents", "Flights", "Activity"] as const;

function occupancyColor(pct: number) {
  if (pct >= 100) return "#BE123C";
  if (pct >= 85) return "#B45309";
  if (pct >= 50) return "#0F766E";
  return "#0EA5E9";
}

function statusChip(status: string, isActive: boolean) {
  if (!isActive) return { label: "Inactive", cls: "border-slate-300 bg-slate-100 text-slate-600" };
  const map: Record<string, string> = {
    open: "border-emerald-200 bg-emerald-50 text-emerald-700",
    full: "border-amber-200 bg-amber-50 text-amber-800",
    departed: "border-sky-200 bg-sky-50 text-sky-700",
    completed: "border-slate-300 bg-slate-100 text-slate-600",
    cancelled: "border-rose-200 bg-rose-50 text-rose-700",
  };
  return { label: status.charAt(0).toUpperCase() + status.slice(1), cls: map[status] || "border-slate-200 bg-slate-50 text-slate-600" };
}

function taskLabel(taskType: string) {
  return { medical: "Medical", ttc: "TTC", finger: "Fingerprint", clearance: "BMET Clearance", ticket: "Ticket" }[taskType] || taskType;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function printDocument(html: string) {
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  if (!doc) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => iframe.remove(), 60_000);
  }, 400);
}

function downloadCsv(filename: string, header: string[], rows: Array<Array<string | number>>) {
  const cell = (v: unknown) => {
    let text = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
    return text;
  };
  const csv = "\uFEFF" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function UmrahGroupsPage() {
  const locale = useLocale();
  const bn = locale === "bn";

  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [selectedPax, setSelectedPax] = useState<PassengerLite | null>(null);
  const [blocked, setBlocked] = useState<{ passenger: PassengerLite | null; membership: ActiveMembershipLite } | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [canManage, setCanManage] = useState(true);

  const [filters, setFilters] = useState({ q: "", month: "", status: "", soldOut: false, outstanding: false, upcoming: false });
  const [view, setView] = useState<"table" | "cards">("table");

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    groupName: "",
    travelMonth: new Date().toISOString().slice(0, 7),
    departureDate: "",
    returnDate: "",
    packageName: "",
    packagePrice: "",
    paxLimit: "40",
    airline: "",
    tier: "standard",
    makkahHotel: "",
    madinahHotel: "",
    notes: "",
  });
  const [createCosts, setCreateCosts] = useState<CostComponentForm[]>(emptyCostComponents);
  const [editCosts, setEditCosts] = useState<CostComponentForm[]>(emptyCostComponents);

  const [detail, setDetail] = useState<DetailData | null>(null);
  const [detailTab, setDetailTab] = useState<(typeof TABS)[number]>("Overview");
  const [detailOpen, setDetailOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [assignForm, setAssignForm] = useState({ passengerId: "", packageSubOption: "", agreedPrice: "" });
  const [assigning, setAssigning] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<Record<string, string>>({});
  const [payCtx, setPayCtx] = useState<{ invoice: PayInvoiceLike; passengerId?: string } | null>(null);
  const [agents, setAgents] = useState<Array<{ _id: string; name: string; agentCode?: string }>>([]);
  const [payLoadingId, setPayLoadingId] = useState("");

  const [sharedCostOpen, setSharedCostOpen] = useState(false);
  const [sharedCostBusy, setSharedCostBusy] = useState(false);
  const [vendorOptions, setVendorOptions] = useState<Array<{ _id: string; name: string; vendorCode?: string }>>([]);
  const [sharedCostForm, setSharedCostForm] = useState({
    vendorId: "",
    serviceType: "hotel",
    description: "",
    totalCost: "",
    basis: "equal",
  });
  const [editBusy, setEditBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const gRes = await fetch("/api/travel/umrah/groups", { cache: "no-store" });
      const gJson = await gRes.json().catch(() => ({}));
      if (gRes.ok) {
        setGroups(gJson.data || []);
        setIsAdmin(Boolean(gJson.isAdmin));
        setCanManage(gJson.canManage !== false);
      }
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Load failed" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gid = params.get("groupId");
    if (!gid) return;
    const t = setTimeout(() => {
      void openDetail(gid, "Members");
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function openMemberPay(member: MemberRow) {
    const invoiceId = member.invoiceId?._id;
    if (!invoiceId || payLoadingId) return;
    setPayLoadingId(member._id);
    try {
      const [invRes, agRes] = await Promise.all([
        fetch(`/api/travel/invoices/${invoiceId}`, { cache: "no-store" }),
        agents.length ? Promise.resolve(null) : fetch("/api/travel/agents", { cache: "no-store" }),
      ]);
      const invJson = await invRes.json().catch(() => ({}));
      if (!invRes.ok || !invJson.data) {
        throw new Error(invJson.message || invJson.error || "Could not load linked invoice.");
      }
      if (agRes && agRes.ok) {
        const agJson = await agRes.json().catch(() => ({}));
        if (Array.isArray(agJson.data)) setAgents(agJson.data);
      }
      setPayCtx({
        invoice: invJson.data as PayInvoiceLike,
        passengerId: member.passengerId?._id,
      });
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Could not open payment modal." });
    } finally {
      setPayLoadingId("");
    }
  }

  const monthOptions = useMemo(() => [...new Set(groups.map((g) => g.travelMonth))].sort().reverse(), [groups]);

  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    const todayKey = new Date().toISOString().slice(0, 10);
    return groups.filter((g) => {
      if (q) {
        const hay = `${g.groupName} ${g.groupCode} ${g.packageName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filters.month && g.travelMonth !== filters.month) return false;
      if (filters.status && g.status !== filters.status) return false;
      if (filters.soldOut && !(g.availableSeats <= 0 || g.status === "full")) return false;
      if (filters.outstanding && !(g.totalOutstanding > 0)) return false;
      if (filters.upcoming) {
        if (!g.departureDate) return false;
        const dep = new Date(g.departureDate).toISOString().slice(0, 10);
        if (dep < todayKey) return false;
      }
      return true;
    });
  }, [groups, filters]);

  const kpis = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const active = groups.filter((g) => (g.isActive ?? true) && ["open", "full"].includes(g.status));
    return {
      activeGroups: active.length,
      booked: groups.reduce((s, g) => s + (g.occupiedSeats || 0), 0),
      remaining: groups.reduce((s, g) => s + (g.availableSeats || 0), 0),
      soldOut: groups.filter((g) => g.availableSeats <= 0 || g.status === "full").length,
      billing: groups.reduce((s, g) => s + (g.totalBilling || 0), 0),
      collected: groups.reduce((s, g) => s + (g.totalCollected || 0), 0),
      outstanding: groups.reduce((s, g) => s + (g.totalOutstanding || 0), 0),
      upcoming: groups.filter((g) => {
        if (!g.departureDate) return false;
        const dep = new Date(g.departureDate).toISOString().slice(0, 10);
        return dep >= todayKey;
      }).length,
    };
  }, [groups]);

  const filteredSummary = useMemo(
    () => ({
      billing: filtered.reduce((s, g) => s + (g.totalBilling || 0), 0),
      collected: filtered.reduce((s, g) => s + (g.totalCollected || 0), 0),
      outstanding: filtered.reduce((s, g) => s + (g.totalOutstanding || 0), 0),
    }),
    [filtered],
  );

  async function openDetail(groupId: string, tab: (typeof TABS)[number] = "Overview") {
    try {
      const res = await fetch(`/api/travel/umrah/groups/${groupId}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || "Could not load group");
      setDetail(json.data);
      setDetailTab(tab);
      setDetailOpen(true);
      setMemberSearch("");
      setAssignForm({ passengerId: "", packageSubOption: "", agreedPrice: String(json.data.group.packagePrice || "") });
      setSelectedPax(null);
      setBlocked(null);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Group load failed" });
    }
  }

  function openCreate() {
    setForm({
      groupName: "",
      travelMonth: new Date().toISOString().slice(0, 7),
      departureDate: "",
      returnDate: "",
      packageName: "",
      packagePrice: "",
      paxLimit: "40",
      airline: "",
      tier: "standard",
      makkahHotel: "",
      madinahHotel: "",
      notes: "",
    });
    setCreateOpen(true);
  }

  async function createGroup(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/travel/umrah/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          packagePrice: Number(form.packagePrice || 0),
          paxLimit: Number(form.paxLimit || 1),
          costComponents: costComponentsPayload(createCosts),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      setCreateOpen(false);
      setBanner({ tone: "success", message: `Umrah group "${form.groupName}" created.` });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setSaving(false);
    }
  }

  function openEdit(group: GroupRow) {
    setEditForm({
      groupName: group.groupName || "",
      travelMonth: group.travelMonth || "",
      departureDate: group.departureDate ? new Date(group.departureDate).toISOString().slice(0, 10) : "",
      returnDate: group.returnDate ? new Date(group.returnDate).toISOString().slice(0, 10) : "",
      packageName: group.packageName || "",
      packagePrice: String(group.packagePrice ?? ""),
      paxLimit: String(group.paxLimit ?? ""),
      status: group.status || "open",
      airline: group.airline || "",
      tier: group.tier || "standard",
      makkahHotel: group.makkahHotel || "",
      madinahHotel: group.madinahHotel || "",
      notes: group.notes || "",
    });
    const saved = Array.isArray((group as GroupRow & { costComponents?: Array<{ key?: string; amount?: number; basis?: CostComponentForm["basis"]; quantity?: number }> }).costComponents)
      ? (group as GroupRow & { costComponents?: Array<{ key?: string; amount?: number; basis?: CostComponentForm["basis"]; quantity?: number }> }).costComponents || []
      : [];
    setEditCosts(emptyCostComponents().map((row) => {
      const match = saved.find((item) => item.key === row.key);
      return match ? { ...row, amount: String(match.amount ?? ""), basis: match.basis || row.basis, quantity: String(match.quantity ?? 1) } : row;
    }));
    setEditOpen(true);
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!detail?.group || editBusy) return;
    setEditBusy(true);
    try {
      const res = await fetch(`/api/travel/umrah/groups/${detail.group._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...editForm,
          packagePrice: Number(editForm.packagePrice || 0),
          paxLimit: Number(editForm.paxLimit || 1),
          costComponents: costComponentsPayload(editCosts),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Update failed");
      setEditOpen(false);
      setBanner({ tone: "success", message: "Group updated." });
      await Promise.all([openDetail(detail.group._id, detailTab), load()]);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Update failed" });
    } finally {
      setEditBusy(false);
    }
  }

  async function toggleActive(group: GroupRow) {
    if (!isAdmin) {
      setBanner({ tone: "error", message: "Only the highest administrator can activate or deactivate a group." });
      return;
    }
    const next = group.isActive === false;
    try {
      const res = await fetch(`/api/travel/umrah/groups/${group._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: next }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Update failed");
      setBanner({ tone: "success", message: `Group ${next ? "activated" : "deactivated"}. Historical members, invoices and payments are preserved.` });
      await load();
      if (detail && detail.group._id === group._id) await openDetail(group._id, detailTab);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Update failed" });
    }
  }

  const selectedPassenger = selectedPax;
  const expectedRemaining = detail ? Math.max(0, detail.group.paxLimit - detail.summary.occupiedSeats - 1) : 0;

  async function assignPassenger(e: FormEvent) {
    e.preventDefault();
    if (!detail || assigning) return;
    if (!assignForm.passengerId) {
      setBanner({ tone: "error", message: "Select a passenger first." });
      return;
    }
    setAssigning(true);
    try {
      const res = await fetch(`/api/travel/umrah/groups/${detail.group._id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          passengerId: assignForm.passengerId,
          packageSubOption: assignForm.packageSubOption,
          agreedPrice: assignForm.agreedPrice ? Number(assignForm.agreedPrice) : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.error === "already_in_active_group" && json.details) {
          setBlocked({ passenger: selectedPax, membership: json.details as ActiveMembershipLite });
          return;
        }
        throw new Error(json.message || json.error || "Could not assign passenger");
      }
      setBanner({ tone: "success", message: "Passenger assigned and group invoice generated automatically." });
      setAssignForm({ passengerId: "", packageSubOption: "", agreedPrice: String(detail.group.packagePrice || "") });
      setSelectedPax(null);
      await Promise.all([openDetail(detail.group._id, "Members"), load()]);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Assignment error" });
    } finally {
      setAssigning(false);
    }
  }

  async function removeMember(memberId: string) {
    if (!detail) return;
    if (!window.confirm("Remove this passenger from the group? An unpaid group invoice will be voided.")) return;
    try {
      const res = await fetch(`/api/travel/umrah/groups/${detail.group._id}/members?memberId=${memberId}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Remove failed");
      setBanner({ tone: "success", message: "Passenger removed from the group." });
      await Promise.all([openDetail(detail.group._id, "Members"), load()]);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Remove failed" });
    }
  }

  async function openSharedCostModal() {
    if (!detail) return;
    try {
      const res = await fetch("/api/travel/vendors", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not load vendors.");
      setVendorOptions(Array.isArray(json.data) ? json.data : []);
      setSharedCostForm({ vendorId: "", serviceType: "hotel", description: "", totalCost: "", basis: "equal" });
      setSharedCostOpen(true);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Could not load vendors." });
    }
  }

  async function createSharedCost(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setSharedCostBusy(true);
    try {
      const res = await fetch(`/api/travel/umrah/groups/${detail.group._id}/shared-costs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...sharedCostForm,
          totalCost: Number(sharedCostForm.totalCost),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not allocate shared cost.");
      setSharedCostOpen(false);
      setBanner({ tone: "success", message: "Shared cost allocated across group passengers and its vendor bill posted once." });
      await Promise.all([openDetail(detail.group._id, "Financials"), load()]);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Could not allocate shared cost." });
    } finally {
      setSharedCostBusy(false);
    }
  }

  function memberRows(data: DetailData): Array<{ m: MemberRow; original: number; discount: number; net: number; paid: number; due: number; billed: number; status: string }> {
    return data.members.map((m) => {
      const original = Number(m.invoiceId?.subtotal ?? m.agreedPrice ?? 0);
      const discount = Number(m.invoiceId?.discount ?? 0);
      const net = Number(m.invoiceId?.totalAmount ?? original);
      const paid = Number(m.invoiceId?.paidAmount ?? 0);
      const due = Number(m.invoiceId?.outstandingAmount ?? Math.max(0, net - paid));
      return {
        m,
        original,
        discount,
        net,
        paid,
        due,
        billed: net,
        status: m.invoiceId?.paymentStatus || (due <= 0.004 && net > 0 ? "paid" : paid > 0 ? "partial" : "unpaid"),
      };
    });
  }

  function printManifest(data: DetailData) {
    const rows = data.members
      .map(
        (m, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(m.passengerId?.fullName)}</td><td>${escapeHtml(m.passengerId?.paxCode || "")}</td><td>${escapeHtml(m.passengerId?.passportNumber || "")}</td><td>${escapeHtml(m.passengerId?.passportExpiryDate ? fmtDate(m.passengerId.passportExpiryDate) : "")}</td><td>${escapeHtml(m.packageSubOption || "")}</td><td>${escapeHtml(m.passengerId?.mobile || "")}</td><td style="text-align:right">${escapeHtml(moneyTk(m.agreedPrice || 0))}</td></tr>`,
      )
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Umrah Passenger Manifest — ${escapeHtml(data.group.groupName)}</title>
      <style>body{font-family:Arial;margin:18px;color:#0f172a}.head{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0b1120;padding-bottom:10px}h1{font-size:18px;margin:6px 0 2px}.sub{font-size:11px;color:#475569;margin-bottom:12px}table{width:100%;border-collapse:collapse;font-size:10.5px}th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left}th{background:#f1f5f9}thead{display:table-header-group}tr{page-break-inside:avoid}@page{size:A4 portrait;margin:10mm}</style></head><body>
      <div class="head"><img src="${escapeHtml(BRAND.logoPath)}" style="height:52px" alt="logo"/><div style="text-align:right"><strong>${escapeHtml(BRAND.company)}</strong><br/><span>${escapeHtml(BRAND.documentTagline)}</span></div></div>
      <h1>Umrah Passenger Manifest — ${escapeHtml(data.group.groupName)}</h1>
      <p class="sub">${escapeHtml(data.group.groupCode)} · ${escapeHtml(data.group.packageName)} · Travel ${escapeHtml(data.group.travelMonth)}${data.group.departureDate ? ` · ${escapeHtml(fmtDate(data.group.departureDate))}${data.group.returnDate ? ` → ${escapeHtml(fmtDate(data.group.returnDate))}` : ""}` : ""} · ${data.summary.occupiedSeats}/${data.group.paxLimit} seats · ${escapeHtml(data.group.airline || "Airline not set")}</p>
      <table><thead><tr><th>#</th><th>Passenger</th><th>PAX Code</th><th>Passport</th><th>Passport Expiry</th><th>Sub-package</th><th>Mobile</th><th>Agreed Price</th></tr></thead><tbody>${rows || '<tr><td colspan="8">No members yet.</td></tr>'}</tbody></table>
      </body></html>`;
    printDocument(html);
  }

  function exportMembersCsv(data: DetailData) {
    downloadCsv(
      `umrah-manifest-${data.group.groupCode}.csv`,
      ["SL", "Passenger", "PAX Code", "Passport", "Passport Expiry", "Agent", "Sub Package", "Agreed Price", "Billed", "Paid", "Due", "Invoice", "Payment Status"],
      data.members.map((m, i) => [
        i + 1,
        m.passengerId?.fullName || "",
        m.passengerId?.paxCode || "",
        m.passengerId?.passportNumber || "",
        m.passengerId?.passportExpiryDate ? fmtDate(m.passengerId.passportExpiryDate) : "",
        (m.passengerId?.agentId as { name?: string } | null)?.name || "",
        m.packageSubOption || "",
        m.agreedPrice || 0,
        m.invoiceId?.totalAmount || 0,
        m.invoiceId?.paidAmount || 0,
        m.invoiceId?.outstandingAmount || 0,
        m.invoiceId?.invoiceNo || "",
        m.invoiceId?.paymentStatus || "",
      ]),
    );
  }

  const kpiCards = [
    { label: "Active Groups", value: kpis.activeGroups, hint: "Open or full & active", icon: Building2, color: "#0EA5E9", soft: "#F0F9FF", onClick: () => setFilters((f) => ({ ...f, status: f.status === "open" ? "" : "open" })), active: filters.status === "open" },
    { label: "Total Booked Passengers", value: kpis.booked, hint: "Occupied seats across groups", icon: Users, color: "#0F766E", soft: "#F0FDFA", onClick: () => setFilters((f) => ({ ...f, soldOut: false, status: "" })), active: false },
    { label: "Remaining Capacity", value: kpis.remaining, hint: "Available seats", icon: Users, color: "#1D4ED8", soft: "#EFF6FF", onClick: () => setFilters((f) => ({ ...f, soldOut: false })), active: false },
    { label: "Sold Out Groups", value: kpis.soldOut, hint: "No seats available", icon: CalendarDays, color: "#BE123C", soft: "#FFF1F2", onClick: () => setFilters((f) => ({ ...f, soldOut: !f.soldOut })), active: filters.soldOut },
    { label: "Total Billing", value: moneyTk(kpis.billing), hint: "Issued invoices", icon: Wallet, color: "#6D28D9", soft: "#F5F3FF", onClick: () => setFilters((f) => ({ ...f, outstanding: false })), active: false },
    { label: "Total Collected", value: moneyTk(kpis.collected), hint: "Received payments", icon: Wallet, color: "#047857", soft: "#ECFDF5", onClick: () => setFilters((f) => ({ ...f, outstanding: false })), active: false },
    { label: "Total Outstanding", value: moneyTk(kpis.outstanding), hint: "Due from members", icon: Wallet, color: "#BE123C", soft: "#FFF1F2", onClick: () => setFilters((f) => ({ ...f, outstanding: !f.outstanding })), active: filters.outstanding },
    { label: "Upcoming Departures", value: kpis.upcoming, hint: "Departure date in future", icon: Plane, color: "#B45309", soft: "#FFFBEB", onClick: () => setFilters((f) => ({ ...f, upcoming: !f.upcoming })), active: filters.upcoming },
  ];

  const activeTab = detailTab;
  const rowsForDetail = detail ? memberRows(detail) : [];
  const visibleMembers = detail
    ? rowsForDetail.filter(({ m }) => {
        const q = memberSearch.trim().toLowerCase();
        if (!q) return true;
        return `${m.passengerId?.fullName || ""} ${m.passengerId?.paxCode || ""} ${m.passengerId?.passportNumber || ""}`.toLowerCase().includes(q);
      })
    : [];

  function gauge(pct: number, size = 92) {
    const clamp = Math.max(0, Math.min(100, pct));
    const color = occupancyColor(clamp);
    return (
      <div
        className="grid shrink-0 place-items-center rounded-full"
        style={{ width: size, height: size, background: `conic-gradient(${color} ${clamp * 3.6}deg, #E2E8F0 0deg)` }}
        role="img"
        aria-label={`Capacity occupancy ${clamp}%`}
      >
        <div className="grid place-items-center rounded-full bg-white" style={{ width: size - 16, height: size - 16 }}>
          <span className="text-sm font-extrabold text-[#0F172A]">{clamp}%</span>
        </div>
      </div>
    );
  }

  return (
    <div className="gp-desk">
      <div className="no-print space-y-3">
        {/* Hero */}
        <section
          className="relative overflow-hidden rounded-2xl border border-[#1E293B] px-4 py-4 text-white shadow-[0_16px_40px_rgba(11,17,32,0.28)] sm:px-5"
          style={{ background: "linear-gradient(125deg, #0B1120 0%, #0F172A 48%, #0B2B45 100%)" }}
        >
          <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full opacity-40 blur-3xl" style={{ background: "radial-gradient(circle, #0EA5E9 0%, transparent 70%)" }} />
          <div className="relative flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[0.7rem] font-bold uppercase tracking-[0.18em] text-[#38BDF8]">SHUKRAN HAJJ UMRAH · UMRAH OPERATIONS</p>
              <h1 className="mt-1 flex items-center gap-2 text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                <Users className="h-5 w-5 text-[#38BDF8]" /> Umrah Groups &amp; Seat Tracker
              </h1>
              <p className="mt-1 max-w-2xl text-xs font-medium text-[#CBD5E1] sm:text-sm">
                Monthly Umrah groups, capacity enforcement, auto-invoice generation and group financial summaries.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/travel/hajj" className="gp-btn gp-btn-ghost"><Landmark className="h-4 w-4" /> Switch to Hajj Management</Link>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print A4</button>
              {canManage ? (
                <button type="button" className="gp-btn gp-btn-primary" onClick={openCreate}><Plus className="h-4 w-4" /> New Umrah Group</button>
              ) : null}
            </div>
          </div>
        </section>

        {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

        {/* KPI cards */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {kpiCards.map((c) => {
            const Icon = c.icon;
            return (
              <button
                key={c.label}
                type="button"
                onClick={c.onClick}
                aria-pressed={c.active}
                className="relative overflow-hidden rounded-xl border bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0EA5E9]/50"
                style={{ borderColor: c.active ? c.color : "#E2E8F0", boxShadow: c.active ? `0 0 0 2px ${c.color}33` : undefined }}
              >
                <div className="pointer-events-none absolute inset-y-0 left-0 w-1" style={{ backgroundColor: c.color }} />
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[0.64rem] font-extrabold uppercase tracking-wider" style={{ color: c.color }}>{c.label}</p>
                    <p className="gp-money mt-0.5 truncate text-base font-extrabold text-[#0F172A]">{c.value}</p>
                    <p className="mt-0.5 truncate text-[11px] text-[#64748B]">{c.hint}</p>
                  </div>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border" style={{ backgroundColor: c.soft, borderColor: "#E2E8F0" }}>
                    <Icon className="h-4 w-4" style={{ color: c.color }} />
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Filters */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[0.68rem] font-extrabold uppercase tracking-wider text-[#64748B]">
              <Search className="h-3.5 w-3.5 text-[#0EA5E9]" /> Search &amp; Filters
            </span>
            <div className="flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[11px] font-bold">
              <button type="button" onClick={() => setView("table")} className={`rounded-md px-2.5 py-1 ${view === "table" ? "bg-[#0B1120] text-white" : "text-[#475569] hover:bg-white"}`}>Table</button>
              <button type="button" onClick={() => setView("cards")} className={`rounded-md px-2.5 py-1 ${view === "cards" ? "bg-[#0B1120] text-white" : "text-[#475569] hover:bg-white"}`}>Cards</button>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
              <input className="gp-input gp-input-icon-left" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="Search group name, code or package..." aria-label="Search groups" />
            </div>
            <select className="gp-input" value={filters.month} onChange={(e) => setFilters({ ...filters, month: e.target.value })} aria-label="Travel month">
              <option value="">All Months</option>
              {monthOptions.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <select className="gp-input" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} aria-label="Status">
              <option value="">All Statuses</option>
              {["open", "full", "departed", "completed", "cancelled"].map((s) => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
            </select>
            <label className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-[#475569]">
              <input type="checkbox" checked={filters.soldOut} onChange={(e) => setFilters({ ...filters, soldOut: e.target.checked })} /> Sold out only
            </label>
            <label className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-[#475569]">
              <input type="checkbox" checked={filters.outstanding} onChange={(e) => setFilters({ ...filters, outstanding: e.target.checked })} /> With outstanding
            </label>
            <label className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-[#475569]">
              <input type="checkbox" checked={filters.upcoming} onChange={(e) => setFilters({ ...filters, upcoming: e.target.checked })} /> Upcoming departure
            </label>
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setFilters({ q: "", month: "", status: "", soldOut: false, outstanding: false, upcoming: false })}>
              <X className="h-3.5 w-3.5" /> Clear Filters
            </button>
          </div>
        </div>

        {/* Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-[11px]">
          <span className="font-bold text-[#475569]">
            Showing {filtered.length} of {groups.length} group(s)
            {bn ? " · সমষ্টি" : ""}
          </span>
          <span className="flex flex-wrap gap-3 text-[#64748B]">
            <span>Billed <b className="text-[#0F172A]">{moneyTk(filteredSummary.billing)}</b></span>
            <span>Collected <b className="text-emerald-700">{moneyTk(filteredSummary.collected)}</b></span>
            <span>Outstanding <b className="text-rose-700">{moneyTk(filteredSummary.outstanding)}</b></span>
          </span>
        </div>

        {/* Table / Cards */}
        {loading ? (
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><TableSkeleton rows={6} cols={8} /></div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-4 py-10">
            <EmptyState title="No Umrah groups found" message="No groups match the current filters." />
          </div>
        ) : view === "table" ? (
          <div className="overflow-auto rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
            <table className="gp-table w-full min-w-[1180px]">
              <thead className="sticky top-0">
                <tr>
                  <th>Group</th>
                  <th>Month / Dates</th>
                  <th>Package</th>
                  <th>Seats</th>
                  <th>Occupancy</th>
                  <th className="text-right">Rate</th>
                  <th className="text-right">Billing</th>
                  <th className="text-right">Collected</th>
                  <th className="text-right">Outstanding</th>
                  <th>Status</th>
                  <th className="sticky right-0 z-10 bg-[#F8FAFC]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((g) => {
                  const pct = g.paxLimit > 0 ? Math.round((g.occupiedSeats / g.paxLimit) * 100) : 0;
                  const chip = statusChip(g.status, g.isActive ?? true);
                  return (
                    <tr key={g._id} className={`hover:bg-[#F8FAFC] ${g.isActive === false ? "opacity-70" : ""}`}>
                      <td>
                        <button type="button" onClick={() => void openDetail(g._id)} className="text-left font-bold text-[#0F172A] hover:text-[#0284C7]">
                          {g.groupName}
                        </button>
                        <div className="font-mono text-[10px] text-[#64748B]">{g.groupCode}</div>
                      </td>
                      <td className="text-xs">
                        <div className="font-bold text-[#0F172A]">{g.travelMonth}</div>
                        <div className="text-[10px] text-[#64748B]">
                          {g.departureDate ? fmtDate(g.departureDate) : "—"} → {g.returnDate ? fmtDate(g.returnDate) : "—"}
                        </div>
                      </td>
                      <td className="text-xs">
                        <div className="font-semibold text-[#0F172A]">{g.packageName}</div>
                        <div className="text-[10px] text-[#64748B]">{g.airline || "Airline not set"}</div>
                      </td>
                      <td className="text-xs">
                        <div className="font-extrabold text-[#0F172A]">{g.occupiedSeats} / {g.paxLimit}</div>
                        <div className={`text-[10px] font-bold ${g.availableSeats <= 0 ? "text-rose-700" : "text-emerald-700"}`}>
                          {g.availableSeats <= 0 ? "Sold out" : `${g.availableSeats} available`}
                        </div>
                      </td>
                      <td>
                        <div className="w-24">
                          <div className="h-1.5 overflow-hidden rounded-full bg-[#E2E8F0]">
                            <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, backgroundColor: occupancyColor(pct) }} />
                          </div>
                          <span className="mt-0.5 block text-[10px] font-bold text-[#64748B]">{pct}%</span>
                        </div>
                      </td>
                      <td className="gp-money text-right text-xs">{moneyTk(g.packagePrice)}</td>
                      <td className="gp-money text-right text-xs">{moneyTk(g.totalBilling)}</td>
                      <td className="gp-money text-right text-xs text-emerald-700">{moneyTk(g.totalCollected)}</td>
                      <td className="gp-money text-right text-xs font-extrabold text-rose-700">{moneyTk(g.totalOutstanding)}</td>
                      <td>
                        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.65rem] font-extrabold uppercase ${chip.cls}`}>{chip.label}</span>
                      </td>
                      <td className="sticky right-0 z-10 bg-white">
                        <div className="flex items-center gap-1">
                          <button type="button" className="gp-btn gp-btn-ghost" title="View group details" onClick={() => void openDetail(g._id)}><Eye className="h-3.5 w-3.5" /></button>
                          <button type="button" className="gp-btn gp-btn-ghost" title="Roster &amp; Pax" onClick={() => void openDetail(g._id, "Members")}><UserPlus className="h-3.5 w-3.5" /></button>
                          {canManage ? (
                            <button type="button" className="gp-btn gp-btn-ghost" title="Edit group" onClick={() => { void openDetail(g._id).then(() => openEdit(g)); }}><Pencil className="h-3.5 w-3.5" /></button>
                          ) : null}
                          {isAdmin ? (
                            <button
                              type="button"
                              className="gp-btn gp-btn-ghost"
                              title={g.isActive === false ? "Activate group" : "Deactivate group"}
                              onClick={() => void toggleActive(g)}
                            >
                              {g.isActive === false ? "Activate" : "Deactivate"}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((g) => {
              const pct = g.paxLimit > 0 ? Math.round((g.occupiedSeats / g.paxLimit) * 100) : 0;
              const chip = statusChip(g.status, g.isActive ?? true);
              return (
                <button
                  key={g._id}
                  type="button"
                  onClick={() => void openDetail(g._id)}
                  className="rounded-xl border border-[#E2E8F0] bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-[#0EA5E9] hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-extrabold text-[#0F172A]">{g.groupName}</p>
                      <p className="font-mono text-[10px] text-[#64748B]">{g.groupCode}</p>
                    </div>
                    <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[0.62rem] font-extrabold uppercase ${chip.cls}`}>{chip.label}</span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-[#475569]">{g.packageName} · {g.airline || "Airline not set"}</p>
                  <p className="mt-0.5 text-[11px] text-[#64748B]">{g.travelMonth} · {g.departureDate ? fmtDate(g.departureDate) : "—"} → {g.returnDate ? fmtDate(g.returnDate) : "—"}</p>
                  <div className="mt-2 flex items-center gap-3">
                    {gauge(pct, 58)}
                    <div className="min-w-0 flex-1 space-y-0.5 text-[11px]">
                      <div className="flex justify-between"><span className="text-[#64748B]">Seats</span><b>{g.occupiedSeats}/{g.paxLimit}</b></div>
                      <div className="flex justify-between"><span className="text-[#64748B]">Available</span><b className={g.availableSeats <= 0 ? "text-rose-700" : "text-emerald-700"}>{g.availableSeats}</b></div>
                      <div className="flex justify-between"><span className="text-[#64748B]">Outstanding</span><b className="text-rose-700">{moneyTk(g.totalOutstanding)}</b></div>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between border-t border-[#F1F5F9] pt-2 text-[10px] text-[#64748B]">
                    <span>Rate {moneyTk(g.packagePrice)}</span>
                    <span className="inline-flex items-center gap-1 font-bold text-[#0284C7]">Open details <ArrowUpRight className="h-3 w-3" /></span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Create modal */}
      <Modal open={createOpen} title="New Umrah Group" onClose={() => setCreateOpen(false)} wide scrollBody>
        <form onSubmit={createGroup} className="grid gap-3 sm:grid-cols-2">
          <Field label="Group Name *"><input required className="gp-input" value={form.groupName} onChange={(e) => setForm({ ...form, groupName: e.target.value })} /></Field>
          <Field label="Travel Month *"><input type="month" required className="gp-input" value={form.travelMonth} onChange={(e) => setForm({ ...form, travelMonth: e.target.value })} /></Field>
          <Field label="Departure Date"><input type="date" className="gp-input" value={form.departureDate} onChange={(e) => setForm({ ...form, departureDate: e.target.value })} /></Field>
          <Field label="Return Date"><input type="date" className="gp-input" value={form.returnDate} onChange={(e) => setForm({ ...form, returnDate: e.target.value })} /></Field>
          <Field label="Package Name *"><input required className="gp-input" value={form.packageName} onChange={(e) => setForm({ ...form, packageName: e.target.value })} /></Field>
          <Field label="Airline"><input className="gp-input" value={form.airline} onChange={(e) => setForm({ ...form, airline: e.target.value })} placeholder="e.g. Biman Bangladesh Airlines" /></Field>
          <Field label="Package Price (BDT) *"><input type="number" min="0" step="0.01" required className="gp-input" value={form.packagePrice} onChange={(e) => setForm({ ...form, packagePrice: e.target.value })} /></Field>
          <Field label="Pax Limit *"><input type="number" min="1" required className="gp-input" value={form.paxLimit} onChange={(e) => setForm({ ...form, paxLimit: e.target.value })} /></Field>
          <Field label="Makkah Hotel"><input className="gp-input" value={form.makkahHotel} onChange={(e) => setForm({ ...form, makkahHotel: e.target.value })} /></Field>
          <Field label="Madinah Hotel"><input className="gp-input" value={form.madinahHotel} onChange={(e) => setForm({ ...form, madinahHotel: e.target.value })} /></Field>
          <Field label="Notes"><input className="gp-input sm:col-span-2" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <PackageCostingFields rows={createCosts} onChange={setCreateCosts} />
          <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" disabled={saving} className="gp-btn gp-btn-primary">{saving ? "Creating..." : "Create Group"}</button>
          </div>
        </form>
      </Modal>

      {/* Detail modal */}
      <Modal
        open={detailOpen && Boolean(detail)}
        title={detail ? `${detail.group.groupName} · ${detail.group.groupCode}` : "Umrah Group"}
        onClose={() => setDetailOpen(false)}
        wide
        scrollBody
      >
        {detail ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div className="flex items-center gap-3">
                {gauge(detail.group.paxLimit > 0 ? Math.round((detail.summary.occupiedSeats / detail.group.paxLimit) * 100) : 0, 96)}
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-[#0F172A]">
                    {detail.group.groupName}
                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.62rem] font-extrabold uppercase ${statusChip(detail.group.status, detail.group.isActive ?? true).cls}`}>
                      {statusChip(detail.group.status, detail.group.isActive ?? true).label}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#64748B]">
                    {detail.group.packageName} · {moneyTk(detail.group.packagePrice)} / pax · {detail.group.travelMonth}
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    {detail.group.departureDate ? fmtDate(detail.group.departureDate) : "—"} → {detail.group.returnDate ? fmtDate(detail.group.returnDate) : "—"}
                    {detail.group.airline ? ` · ${detail.group.airline}` : ""}
                    {detail.group.makkahHotel ? ` · Makkah: ${detail.group.makkahHotel}` : ""}
                    {detail.group.madinahHotel ? ` · Madinah: ${detail.group.madinahHotel}` : ""}
                  </p>
                  <p className="mt-1 text-[11px] font-bold text-[#475569]">
                    {detail.summary.occupiedSeats}/{detail.group.paxLimit} seats · {detail.summary.availableSeats} available · {detail.group.paxLimit > 0 ? Math.round((detail.summary.occupiedSeats / detail.group.paxLimit) * 100) : 0}% occupied
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {detail.canManage ? (
                  <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => openEdit(detail.group)}><Pencil className="h-3.5 w-3.5" /> Edit Group</button>
                ) : null}
                {detail.isAdmin ? (
                  <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => void toggleActive(detail.group)}>
                    {detail.group.isActive === false ? "Activate" : "Deactivate"}
                  </button>
                ) : null}
                <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => printManifest(detail)}><Printer className="h-3.5 w-3.5" /> Print Manifest</button>
                <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => exportMembersCsv(detail)}><Download className="h-3.5 w-3.5" /> Export Members</button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1 border-b border-[#E2E8F0] pb-1">
              {TABS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setDetailTab(t)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${activeTab === t ? "bg-[#0B1120] text-white" : "text-[#475569] hover:bg-[#F1F5F9]"}`}
                >
                  {t}{t === "Members" ? ` (${detail.summary.occupiedSeats})` : ""}
                </button>
              ))}
            </div>

            {activeTab === "Overview" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
                  <p className="mb-2 text-[0.65rem] font-extrabold uppercase tracking-wider text-[#0284C7]">Package &amp; Travel</p>
                  <dl className="grid grid-cols-[130px_1fr] gap-x-2 gap-y-1.5 text-xs">
                    <dt className="text-[#64748B]">Package</dt><dd>{detail.group.packageName}</dd>
                    <dt className="text-[#64748B]">Package Price</dt><dd className="font-bold">{moneyTk(detail.group.packagePrice)}</dd>
                    <dt className="text-[#64748B]">Travel Month</dt><dd>{detail.group.travelMonth}</dd>
                    <dt className="text-[#64748B]">Departure</dt><dd>{detail.group.departureDate ? fmtDate(detail.group.departureDate) : "—"}</dd>
                    <dt className="text-[#64748B]">Return</dt><dd>{detail.group.returnDate ? fmtDate(detail.group.returnDate) : "—"}</dd>
                    <dt className="text-[#64748B]">Airline / Route</dt><dd>{detail.group.airline || "Not set"}</dd>
                    <dt className="text-[#64748B]">Tier</dt><dd>{detail.group.tier || "standard"}</dd>
                    <dt className="text-[#64748B]">Makkah Hotel</dt><dd>{detail.group.makkahHotel || "Not set"}</dd>
                    <dt className="text-[#64748B]">Madinah Hotel</dt><dd>{detail.group.madinahHotel || "Not set"}</dd>
                    <dt className="text-[#64748B]">Notes</dt><dd>{detail.group.notes || "—"}</dd>
                  </dl>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
                  <p className="mb-2 text-[0.65rem] font-extrabold uppercase tracking-wider text-[#0284C7]">Financial Summary</p>
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between"><span className="text-[#64748B]">Total Package Commitment</span><b>{moneyTk(detail.summary.totalGroupPrice)}</b></div>
                    <div className="flex justify-between"><span className="text-[#64748B]">Total Billed (invoices)</span><b>{moneyTk(detail.summary.totalBilling)}</b></div>
                    <div className="flex justify-between"><span className="text-[#64748B]">Total Collected</span><b className="text-emerald-700">{moneyTk(detail.summary.totalCollected)}</b></div>
                    <div className="flex justify-between border-t border-[#E2E8F0] pt-1.5"><span className="font-bold text-[#0F172A]">Outstanding</span><b className="text-rose-700">{moneyTk(detail.summary.totalOutstanding)}</b></div>
                    <div className="flex justify-between"><span className="text-[#64748B]">Collection Rate</span><b>{detail.summary.totalBilling > 0 ? Math.round((detail.summary.totalCollected / detail.summary.totalBilling) * 100) : 0}%</b></div>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E2E8F0]">
                    <div className="h-full rounded-full bg-emerald-600" style={{ width: `${detail.summary.totalBilling > 0 ? Math.min(100, Math.round((detail.summary.totalCollected / detail.summary.totalBilling) * 100)) : 0}%` }} />
                  </div>
                  <p className="mt-2 text-[10px] text-[#64748B]">Estimated package commitment is based on agreed member prices; billing comes from issued invoices.</p>
                </div>
              </div>
            ) : null}

            {activeTab === "Members" ? (
              <div className="space-y-2">
                {detail.canManage && detail.group.isActive !== false ? (
                  <form onSubmit={assignPassenger} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <p className="mb-2 flex items-center gap-1 text-xs font-extrabold text-[#0F172A]"><UserPlus className="h-3.5 w-3.5 text-[#0284C7]" /> Add Member</p>
                    <div className="grid gap-2 sm:grid-cols-4">
                      <div className="sm:col-span-2">
                        <Field label="Passenger">
                          <PassengerSearchSelect
                            selectedId={assignForm.passengerId}
                            selectedLabel={selectedPax ? `${selectedPax.fullName} · ${selectedPax.paxCode || "No PAX"}` : ""}
                            onSelect={(p) => {
                              setSelectedPax(p);
                              setAssignForm((f) => ({ ...f, passengerId: p._id }));
                            }}
                            onClear={() => {
                              setSelectedPax(null);
                              setAssignForm((f) => ({ ...f, passengerId: "" }));
                            }}
                            onBlocked={(p, membership) => setBlocked({ passenger: p, membership })}
                            placeholder="Search name, passport, mobile or PAX code..."
                          />
                        </Field>
                      </div>
                      <Field label="Sub-package"><input className="gp-input" value={assignForm.packageSubOption} onChange={(e) => setAssignForm({ ...assignForm, packageSubOption: e.target.value })} placeholder="Optional" /></Field>
                      <Field label="Agreed Price (BDT)"><input type="number" min="0" step="0.01" className="gp-input" value={assignForm.agreedPrice} onChange={(e) => setAssignForm({ ...assignForm, agreedPrice: e.target.value })} /></Field>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[#475569]">
                        {selectedPassenger ? `${selectedPassenger.fullName} · ${selectedPassenger.paxCode || "No PAX"}` : "Select a passenger"}
                        {" "}· After saving: {detail.summary.occupiedSeats + 1}/{detail.group.paxLimit} booked, {expectedRemaining} available
                      </span>
                      <button type="submit" disabled={assigning || detail.summary.availableSeats <= 0} className="gp-btn gp-btn-primary text-xs" title={detail.summary.availableSeats <= 0 ? "Group capacity is full" : "Assign passenger"}>
                        {assigning ? "Assigning..." : detail.summary.availableSeats <= 0 ? "Group Full" : "Assign & Generate Invoice"}
                      </button>
                    </div>
                    <p className="mt-1 text-[10px] text-[#64748B]">Existing automatic group invoice generation is used — no additional invoice is created by this screen.</p>
                  </form>
                ) : null}

                <div className="rounded-xl border border-[#E2E8F0] bg-white p-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                    <input className="gp-input gp-input-icon-left" value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} placeholder="Search members by name, PAX code or passport..." aria-label="Search members" />
                  </div>
                </div>

                <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                  <table className="gp-table w-full min-w-[1180px]">
                    <thead><tr><th>Member</th><th>Passport</th><th>Agent</th><th>Sub Package</th><th className="text-right">Package Amount</th><th className="text-right">Discount</th><th className="text-right">Net Payable</th><th className="text-right">Paid</th><th className="text-right">Due</th><th>Status</th><th className="sticky right-0 z-10 bg-[#F8FAFC]">Actions</th></tr></thead>
                    <tbody>
                      {visibleMembers.length === 0 ? (
                        <tr><td colSpan={11} className="px-3 py-6 text-center text-xs text-[#64748B]">No members match the current search.</td></tr>
                      ) : (
                        visibleMembers.map(({ m, original, discount, net, paid, due, status }) => (
                          <tr key={m._id} className="hover:bg-[#F8FAFC]">
                            <td>
                              <div className="flex items-center gap-2">
                                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#E0F2FE] text-[10px] font-extrabold text-[#0369A1]">
                                  {(m.passengerId?.fullName || "?").split(" ").map((w) => w.charAt(0)).slice(0, 2).join("").toUpperCase()}
                                </span>
                                <div>
                                  <p className="text-xs font-bold text-[#0F172A]">{m.passengerId?.fullName || "—"}</p>
                                  <p className="text-[10px] text-[#64748B]">PAX {m.passengerId?.paxCode || "—"}{m.passengerId?.mobile ? ` · ${m.passengerId.mobile}` : ""}</p>
                                </div>
                              </div>
                            </td>
                            <td className="text-xs">
                              <div className="font-mono">{m.passengerId?.passportNumber || "—"}</div>
                              <div className="text-[10px] text-[#64748B]">Exp {m.passengerId?.passportExpiryDate ? fmtDate(m.passengerId.passportExpiryDate) : "—"}</div>
                            </td>
                            <td className="text-xs">{typeof m.passengerId?.agentId === "object" && m.passengerId?.agentId ? (m.passengerId.agentId.name || "—") : "Direct"}</td>
                            <td className="text-xs">{m.packageSubOption || "—"}</td>
                            <td className="gp-money text-right text-xs">
                              {moneyTk(original)}
                              {m.invoiceId?.subtotal == null ? <div className="text-[9px] text-[#94A3B8]">agreed price</div> : null}
                            </td>
                            <td className="gp-money text-right text-xs text-[#6D28D9]">{moneyTk(discount)}</td>
                            <td className="gp-money text-right text-xs">{moneyTk(net)}</td>
                            <td className="gp-money text-right text-xs text-emerald-700">{moneyTk(paid)}</td>
                            <td className="gp-money text-right text-xs font-extrabold text-rose-700">{moneyTk(due)}</td>
                            <td>
                              <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.62rem] font-extrabold uppercase ${due <= 0.004 && net > 0 ? "border-emerald-200 bg-emerald-50 text-emerald-700" : paid > 0 ? "border-amber-200 bg-amber-50 text-amber-800" : "border-rose-200 bg-rose-50 text-rose-700"}`}>{status}</span>
                            </td>
                            <td className="sticky right-0 z-10 bg-white">
                              <div className="flex items-center gap-1">
                                {m.invoiceId?._id ? (
                                  <>
                                    <Link
                                      href={`/travel/invoices/${m.invoiceId._id}?returnTo=umrah&groupId=${detail.group._id}`}
                                      onClick={() => setDetailOpen(false)}
                                      className="gp-btn gp-btn-ghost"
                                      title="Open invoice"
                                    >
                                      <FileText className="h-3.5 w-3.5" />
                                    </Link>
                                    {detail.canRecordPayment !== false && due > 0.004 ? (
                                      <button
                                        type="button"
                                        className="gp-btn gp-btn-primary px-2 py-1 text-[11px]"
                                        disabled={payLoadingId === m._id}
                                        onClick={() => void openMemberPay(m)}
                                      >
                                        <CreditCard className="h-3.5 w-3.5" /> {payLoadingId === m._id ? "..." : "Pay"}
                                      </button>
                                    ) : null}
                                  </>
                                ) : (
                                  <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">No invoice</span>
                                )}
                                {detail.canManage ? (
                                  <button type="button" className="gp-btn gp-btn-ghost" title="Remove from group" onClick={() => void removeMember(m._id)}><X className="h-3.5 w-3.5" /></button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <p className="text-[10px] text-[#64748B]">Figures come from the linked invoice of each member: Package Amount = original agreed amount, Discount = approved discounts, Net Payable = package minus discount, Paid = actual posted payments, Due = remaining receivable. Historical billing is never recalculated when the group price changes.</p>
              </div>
            ) : null}

            {activeTab === "Financials" ? (
              <div className="space-y-3">
                <div className="grid gap-2 sm:grid-cols-4">
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Total Billing</p><p className="mt-1 text-base font-extrabold">{moneyTk(detail.summary.totalBilling)}</p></div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Collected</p><p className="mt-1 text-base font-extrabold text-emerald-700">{moneyTk(detail.summary.totalCollected)}</p></div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Outstanding</p><p className="mt-1 text-base font-extrabold text-rose-700">{moneyTk(detail.summary.totalOutstanding)}</p></div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Collection Rate</p><p className="mt-1 text-base font-extrabold">{detail.summary.totalBilling > 0 ? Math.round((detail.summary.totalCollected / detail.summary.totalBilling) * 100) : 0}%</p></div>
                </div>
                <div className="grid gap-2 sm:grid-cols-4">
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Discounts</p><p className="mt-1 text-sm font-extrabold">{moneyTk(detail.summary.totalDiscounts || 0)}</p></div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Estimated Direct Cost</p><p className="mt-1 text-sm font-extrabold">{moneyTk(detail.summary.estimatedDirectCosts || 0)}</p></div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Actual Direct Cost</p><p className="mt-1 text-sm font-extrabold">{moneyTk(detail.summary.actualDirectCosts || 0)}</p></div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Agent Commission</p><p className="mt-1 text-sm font-extrabold">{moneyTk(detail.summary.agentCommissions || 0)}</p></div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Vendor Payable</p><p className="mt-1 text-sm font-extrabold">{moneyTk(detail.summary.vendorPayables || 0)}</p></div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Estimated Profit</p><p className="mt-1 text-sm font-extrabold">{moneyTk(detail.summary.estimatedGroupProfit || 0)}</p></div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Recognized Contribution</p><p className="mt-1 text-sm font-extrabold">{detail.summary.recognizedGroupContribution == null ? "Not recognized" : moneyTk(detail.summary.recognizedGroupContribution)}</p></div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Cost Completeness</p><p className="mt-1 text-sm font-extrabold uppercase">{detail.summary.costCompleteness || "missing"}</p></div>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-[#E2E8F0]">
                  <div className="h-full rounded-full bg-emerald-600" style={{ width: `${detail.summary.totalBilling > 0 ? Math.min(100, Math.round((detail.summary.totalCollected / detail.summary.totalBilling) * 100)) : 0}%` }} />
                </div>
                <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                  <table className="gp-table w-full min-w-[760px]">
                    <thead><tr><th>Member</th><th>Invoice</th><th>Due Date</th><th className="text-right">Billed</th><th className="text-right">Paid</th><th className="text-right">Outstanding</th><th>Status</th></tr></thead>
                    <tbody>
                      {rowsForDetail.length === 0 ? (
                        <tr><td colSpan={7} className="px-3 py-6 text-center text-xs text-[#64748B]">No invoices yet.</td></tr>
                      ) : (
                        rowsForDetail.map(({ m, billed, paid, due }) => (
                          <tr key={m._id}>
                            <td className="text-xs font-bold">{m.passengerId?.fullName || "—"}</td>
                            <td className="text-xs">
                              {m.invoiceId?._id ? (
                                <Link
                                  href={`/travel/invoices/${m.invoiceId._id}?returnTo=umrah&groupId=${detail.group._id}`}
                                  onClick={() => setDetailOpen(false)}
                                  className="font-mono font-bold text-[#0284C7] hover:underline"
                                >
                                  {m.invoiceId.invoiceNo}
                                </Link>
                              ) : "—"}
                            </td>
                            <td className="text-xs">{m.invoiceId?.dueDate ? fmtDate(m.invoiceId.dueDate) : "—"}</td>
                            <td className="gp-money text-right text-xs">{moneyTk(billed)}</td>
                            <td className="gp-money text-right text-xs text-emerald-700">{moneyTk(paid)}</td>
                            <td className="gp-money text-right text-xs font-bold text-rose-700">{moneyTk(due)}</td>
                            <td className="text-xs uppercase">{m.invoiceId?.paymentStatus || "—"}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#0F172A]">Shared Group Costs</h3>
                      <p className="text-[11px] text-[#64748B]">Each source vendor bill posts cost once; the selected basis allocates it across all group passengers, and the allocations must sum exactly to the source cost.</p>
                    </div>
                    {detail.canManage ? (
                      <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={() => void openSharedCostModal()}>
                        <Plus className="h-3.5 w-3.5" /> Allocate Shared Cost
                      </button>
                    ) : null}
                  </div>
                  <div className="mt-2 overflow-auto">
                    <table className="gp-table w-full min-w-[860px]">
                      <thead><tr><th>Cost No</th><th>Vendor / Bill</th><th>Cost Type</th><th>Basis</th><th className="text-right">Source Cost</th><th>Passenger Allocation</th></tr></thead>
                      <tbody>
                        {(detail.sharedCosts || []).length === 0 ? (
                          <tr><td colSpan={6} className="px-3 py-4 text-center text-xs text-[#64748B]">No shared group costs allocated yet.</td></tr>
                        ) : (detail.sharedCosts || []).map((cost) => (
                          <tr key={cost._id}>
                            <td className="font-mono text-xs">{cost.costNo}</td>
                            <td className="text-xs">
                              <div>{cost.vendorId?.name || "—"}</div>
                              <div className="font-mono text-[10px] text-[#64748B]">{cost.vendorBillId?.billNo || "—"}</div>
                            </td>
                            <td className="text-xs capitalize">{String(cost.serviceType || "other").replace("_", " ")}</td>
                            <td className="text-xs">{String(cost.basis || "").replace("_", " ")}</td>
                            <td className="gp-money text-right text-xs">{moneyTk(cost.totalCost)}</td>
                            <td className="text-[11px] text-[#475569]">
                              {(cost.allocations || []).map((a, idx) => (
                                <div key={`${cost._id}-${idx}`}>{a.passengerId?.fullName || "—"}: {moneyTk(a.amount)}</div>
                              ))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : null}

            {activeTab === "Visa & Documents" ? (
              <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                <table className="gp-table w-full min-w-[820px]">
                  <thead><tr><th>Member</th><th>Medical</th><th>TTC</th><th>Fingerprint</th><th>BMET Clearance</th><th>Ticket</th></tr></thead>
                  <tbody>
                    {detail.members.length === 0 ? (
                      <tr><td colSpan={6} className="px-3 py-6 text-center text-xs text-[#64748B]">No members yet.</td></tr>
                    ) : (
                      detail.members.map((m) => {
                        const task = (type: string) => (m.tasks || []).find((t) => t.taskType === type);
                        const chipFor = (type: string) => {
                          const t = task(type);
                          if (!t && type === "ticket") {
                            const pnr = (m.tasks || []).find((x) => x.taskType === "ticket");
                            return <span className="text-[10px] text-[#94A3B8]">Not available</span>;
                          }
                          if (!t) return <span className="text-[10px] text-[#94A3B8]">Not started</span>;
                          const cls = t.status === "completed" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : t.status === "rejected" ? "border-rose-200 bg-rose-50 text-rose-700" : t.status === "in_progress" ? "border-sky-200 bg-sky-50 text-sky-700" : "border-slate-200 bg-slate-50 text-slate-600";
                          return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${cls}`}>{(t.status || "").replace("_", " ")}</span>;
                        };
                        return (
                          <tr key={m._id}>
                            <td className="text-xs font-bold">{m.passengerId?.fullName || "—"}</td>
                            <td>{chipFor("medical")}</td>
                            <td>{chipFor("ttc")}</td>
                            <td>{chipFor("finger")}</td>
                            <td>{chipFor("clearance")}</td>
                            <td>{chipFor("ticket")}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            ) : null}

            {activeTab === "Flights" ? (
              <GroupFlightsTab
                groupId={detail.group._id}
                groupName={detail.group.groupName}
                groupCode={detail.group.groupCode}
                members={detail.members
                  .map((m) => ({ passengerId: String(m.passengerId?._id || ""), fullName: String(m.passengerId?.fullName || ""), paxCode: m.passengerId?.paxCode || "" }))
                  .filter((m) => m.passengerId)}
                flights={detail.flights}
                canManage={detail.canManage}
                canViewSms={Boolean(detail.canViewSms)}
                canManageSms={Boolean(detail.canManageSms)}
                onRefresh={async () => {
                  await openDetail(detail.group._id, "Flights");
                }}
                onMessage={(tone, message) => setBanner({ tone, message })}
              />
            ) : null}

            {activeTab === "Activity" ? (
              detail.activity.length === 0 ? (
                <EmptyState title="No activity recorded" message="No audit entries exist for this group yet." />
              ) : (
                <ol className="space-y-1.5">
                  {detail.activity.map((a, i) => (
                    <li key={String(a._id || i)} className="flex items-start justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs">
                      <div>
                        <p className="font-bold text-[#0F172A]">{String(a.summary || a.action || "")}</p>
                        <p className="text-[10px] text-[#64748B]">{String(a.actorName || "System")} · {String(a.action || "")}</p>
                      </div>
                      <span className="shrink-0 text-[10px] text-[#64748B]">{a.createdAt ? new Date(String(a.createdAt)).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" }) : ""}</span>
                    </li>
                  ))}
                </ol>
              )
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Blocked membership warning */}
      <Modal open={Boolean(blocked)} title="Passenger Already Assigned" onClose={() => setBlocked(null)} compact>
        {blocked ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              <p className="font-extrabold">{blocked.passenger?.fullName || "This passenger"} belongs to another active Umrah group.</p>
              <p className="mt-0.5">A passenger cannot hold two active group memberships at the same time. The existing membership is preserved — nothing was changed, refunded or invoiced.</p>
            </div>
            <dl className="grid grid-cols-[130px_1fr] gap-x-2 gap-y-1.5 rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs">
              <dt className="text-[#64748B]">Current group</dt><dd className="font-bold text-[#0F172A]">{blocked.membership.groupName}</dd>
              <dt className="text-[#64748B]">Group reference</dt><dd className="font-mono">{blocked.membership.groupCode}</dd>
              <dt className="text-[#64748B]">Travel period</dt><dd>{blocked.membership.travelMonth} · {blocked.membership.departureDate ? fmtDate(blocked.membership.departureDate) : "—"} → {blocked.membership.returnDate ? fmtDate(blocked.membership.returnDate) : "—"}</dd>
              <dt className="text-[#64748B]">Membership status</dt><dd className="uppercase">{blocked.membership.groupStatus}</dd>
              <dt className="text-[#64748B]">Passport</dt><dd className="font-mono">{blocked.passenger?.passportNumber || "—"}</dd>
              <dt className="text-[#64748B]">PAX code</dt><dd>{blocked.passenger?.paxCode || "—"}</dd>
            </dl>
            <p className="text-[11px] text-[#64748B]">If the passenger genuinely needs to move to another future group, cancel/complete the existing membership first (subject to the existing refund/invoice rules) or use the existing authorized transfer handling. This screen never silently removes a passenger from another group.</p>
            <div className="flex justify-end gap-2">
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setBlocked(null)}>Cancel</button>
              <button
                type="button"
                className="gp-btn gp-btn-primary"
                onClick={() => {
                  const target = blocked.membership.groupId;
                  setBlocked(null);
                  void openDetail(target, "Members");
                }}
              >
                View Existing Group
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Edit modal */}
      <Modal open={editOpen} title="Edit Umrah Group" onClose={() => setEditOpen(false)} wide scrollBody>
        <form onSubmit={saveEdit} className="grid gap-3 sm:grid-cols-2">
          <Field label="Group Name *"><input required className="gp-input" value={editForm.groupName || ""} onChange={(e) => setEditForm({ ...editForm, groupName: e.target.value })} /></Field>
          <Field label="Travel Month *"><input type="month" required className="gp-input" value={editForm.travelMonth || ""} onChange={(e) => setEditForm({ ...editForm, travelMonth: e.target.value })} /></Field>
          <Field label="Departure Date"><input type="date" className="gp-input" value={editForm.departureDate || ""} onChange={(e) => setEditForm({ ...editForm, departureDate: e.target.value })} /></Field>
          <Field label="Return Date"><input type="date" className="gp-input" value={editForm.returnDate || ""} onChange={(e) => setEditForm({ ...editForm, returnDate: e.target.value })} /></Field>
          <Field label="Package Name *"><input required className="gp-input" value={editForm.packageName || ""} onChange={(e) => setEditForm({ ...editForm, packageName: e.target.value })} /></Field>
          <Field label="Airline"><input className="gp-input" value={editForm.airline || ""} onChange={(e) => setEditForm({ ...editForm, airline: e.target.value })} /></Field>
          <Field label="Package Price (BDT) *"><input type="number" min="0" step="0.01" required className="gp-input" value={editForm.packagePrice || ""} onChange={(e) => setEditForm({ ...editForm, packagePrice: e.target.value })} /></Field>
          <Field label="Pax Limit *"><input type="number" min="1" required className="gp-input" value={editForm.paxLimit || ""} onChange={(e) => setEditForm({ ...editForm, paxLimit: e.target.value })} /></Field>
          <Field label="Status">
            <select className="gp-input" value={editForm.status || "open"} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}>
              {["open", "full", "departed", "completed", "cancelled"].map((s) => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
            </select>
          </Field>
          <Field label="Tier"><input className="gp-input" value={editForm.tier || ""} onChange={(e) => setEditForm({ ...editForm, tier: e.target.value })} /></Field>
          <Field label="Makkah Hotel"><input className="gp-input" value={editForm.makkahHotel || ""} onChange={(e) => setEditForm({ ...editForm, makkahHotel: e.target.value })} /></Field>
          <Field label="Madinah Hotel"><input className="gp-input" value={editForm.madinahHotel || ""} onChange={(e) => setEditForm({ ...editForm, madinahHotel: e.target.value })} /></Field>
          <Field label="Notes"><input className="gp-input sm:col-span-2" value={editForm.notes || ""} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} /></Field>
          <PackageCostingFields rows={editCosts} onChange={setEditCosts} />
          <p className="text-[11px] text-[#64748B] sm:col-span-2">Changing the package price does not change historical invoices or already agreed member prices.</p>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setEditOpen(false)}>Cancel</button>
            <button type="submit" disabled={editBusy} className="gp-btn gp-btn-primary">{editBusy ? "Saving..." : "Save Changes"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={sharedCostOpen} title="Allocate Shared Group Cost" onClose={() => { if (!sharedCostBusy) setSharedCostOpen(false); }} wide>
        <form onSubmit={createSharedCost} className="space-y-3">
          <p className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#475569]">
            A vendor bill is created for the source cost once. Passenger allocations are computed from existing group membership and the explicit basis; no second purchase or cost ledger is created.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Vendor *">
              <select required className="gp-input" value={sharedCostForm.vendorId} onChange={(e) => setSharedCostForm({ ...sharedCostForm, vendorId: e.target.value })}>
                <option value="">Select vendor</option>
                {vendorOptions.map((v) => <option key={v._id} value={v._id}>{v.name}{v.vendorCode ? ` (${v.vendorCode})` : ""}</option>)}
              </select>
            </Field>
            <Field label="Cost Type *">
              <select required className="gp-input" value={sharedCostForm.serviceType} onChange={(e) => setSharedCostForm({ ...sharedCostForm, serviceType: e.target.value })}>
                {["air_ticket", "visa", "hotel", "food", "moallem", "transport", "stamping", "manpower", "medical", "other"].map((s) => (
                  <option key={s} value={s}>{s.replace("_", " ")}</option>
                ))}
              </select>
            </Field>
            <Field label="Allocation Basis *">
              <select required className="gp-input" value={sharedCostForm.basis} onChange={(e) => setSharedCostForm({ ...sharedCostForm, basis: e.target.value })}>
                <option value="equal">Equal per passenger</option>
                <option value="agreed_price">Member agreed package price</option>
                <option value="invoice_amount">Member invoice value</option>
              </select>
            </Field>
            <Field label="Source Cost (BDT) *">
              <input type="number" min="0.01" step="0.01" required className="gp-input" value={sharedCostForm.totalCost} onChange={(e) => setSharedCostForm({ ...sharedCostForm, totalCost: e.target.value })} />
            </Field>
          </div>
          <Field label="Description"><input className="gp-input" value={sharedCostForm.description} onChange={(e) => setSharedCostForm({ ...sharedCostForm, description: e.target.value })} placeholder="e.g. Makkah hotel 12 nights for group" /></Field>
          <p className="text-[11px] text-[#64748B]">Members without an invoice still receive an allocation, but that share stays outside invoice profit until that passenger is invoiced.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={sharedCostBusy} onClick={() => setSharedCostOpen(false)}>Cancel</button>
            <button type="submit" disabled={sharedCostBusy || !detail?.members.length} className="gp-btn gp-btn-primary">{sharedCostBusy ? "Allocating..." : "Create Bill & Allocate"}</button>
          </div>
        </form>
      </Modal>

      <RecordPaymentModal
        open={Boolean(payCtx)}
        invoice={payCtx?.invoice || null}
        defaultPassengerId={payCtx?.passengerId}
        canApplyDiscount={Boolean(detail?.canApplyDiscount)}
        agents={agents}
        onClose={() => setPayCtx(null)}
        onCommitted={(message) => {
          setBanner({ tone: "success", message });
          if (detail?.group._id) void Promise.all([openDetail(detail.group._id, "Members"), load()]);
        }}
        onPaid={(message) => {
          setPayCtx(null);
          setBanner({ tone: "success", message });
          if (detail?.group._id) void Promise.all([openDetail(detail.group._id, "Members"), load()]);
        }}
      />
    </div>
  );
}
