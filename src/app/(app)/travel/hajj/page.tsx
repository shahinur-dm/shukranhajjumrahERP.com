"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import {
  AlertTriangle,
  Banknote,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  CreditCard,
  Download,
  Eye,
  FileText,
  Landmark,
  Pencil,
  Plus,
  Printer,
  Search,
  UserPlus,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, TableSkeleton } from "@/components/ui";
import { PaymentAccountFields } from "@/components/travel/PaymentAccountFields";
import { fmtDate, moneyTk, newIdempotencyKey } from "@/components/travel/TravelUI";
import { costComponentsPayload, emptyCostComponents, PackageCostingFields, type CostComponentForm } from "@/components/travel/PackageCostingFields";
import { BRAND } from "@/lib/brand";

type Installment = {
  _id?: string;
  installmentNo?: number;
  title?: string;
  dueDate?: string;
  amountDue?: number;
  amountPaid?: number;
  status?: string;
  paidAt?: string;
};

type SeasonRow = {
  _id: string;
  seasonCode: string;
  seasonYear: number;
  title: string;
  packageName: string;
  defaultPrice: number;
  defaultInstallments: number;
  status: string;
  quota?: number | null;
  totalPassengers?: number;
  totalBilling?: number;
  totalCollected?: number;
  totalRemaining?: number;
};

type RegTask = { taskType?: string; status?: string; flightDate?: string; pnrNumber?: string; ticketNumber?: string };

type RegRow = {
  _id: string;
  seasonId?: { _id?: string; seasonCode?: string; seasonYear?: number; title?: string; packageName?: string; quota?: number | null } | null;
  passengerId?: {
    _id?: string;
    fullName?: string;
    passportNumber?: string;
    paxCode?: string;
    mobile?: string;
    ageCategory?: string;
    agentId?: { name?: string; agentCode?: string } | string | null;
  } | null;
  invoiceId?: { _id?: string; invoiceNo?: string; totalAmount?: number; paidAmount?: number; outstandingAmount?: number; paymentStatus?: string } | null;
  groupName?: string;
  packageName: string;
  totalPackagePrice: number;
  paidAmount: number;
  remainingAmount: number;
  status: string;
  installments: Installment[];
  notes?: string;
  govtRef?: string;
  customFields?: Array<{ key?: string; label?: string; type?: string; value?: string }>;
  tasks?: RegTask[];
  createdAt?: string;
};

type RegDetail = {
  registration: RegRow & { seasonId?: SeasonRow | null };
  payments: Array<{ _id?: string; receiptNo?: string; paymentDate?: string; method?: string; bankName?: string; transactionRef?: string; amount?: number; note?: string }>;
  tasks: RegTask[];
  flights: Array<Record<string, unknown>>;
  activity: Array<{ _id?: string; action?: string; summary?: string; actorName?: string; createdAt?: string }>;
  canManage: boolean;
  canRecordPayment: boolean;
  financials?: {
    grossPackageAmount: number;
    discount: number;
    netPackageAmount: number;
    paidAmount: number;
    dueAmount: number;
    agentCommission: number;
    vendorCosts: number;
    otherDirectCosts: number;
    estimatedContribution: number;
    actualRecognizedContribution: number | null;
    costCompleteness: string;
  };
};

type PassengerOption = { _id: string; fullName: string; paxCode?: string; passportNumber?: string };

const TABS = ["Overview", "Installments", "Financials", "Payment History", "Documents", "Visa & Flights", "Package Details", "Activity"] as const;
type Tab = (typeof TABS)[number];

const TASK_LABELS: Record<string, string> = {
  medical: "Medical",
  ttc: "TTC",
  finger: "Fingerprint",
  clearance: "BMET Clearance",
  ticket: "Ticket",
};
const REQUIRED_TASKS = ["medical", "ttc", "finger", "clearance", "ticket"];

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

function installmentOverdue(inst: Installment, now: number): boolean {
  const remaining = Number(inst.amountDue || 0) - Number(inst.amountPaid || 0);
  return remaining > 0.004 && Boolean(inst.dueDate) && new Date(inst.dueDate as string).getTime() < now;
}

function regOverdue(reg: RegRow, now: number): { amount: number; count: number } {
  let amount = 0;
  let count = 0;
  for (const inst of reg.installments || []) {
    if (installmentOverdue(inst, now)) {
      amount += Number(inst.amountDue || 0) - Number(inst.amountPaid || 0);
      count += 1;
    }
  }
  return { amount: Math.round(amount * 100) / 100, count };
}

function docState(reg: RegRow): { label: string; cls: string; done: number; total: number } {
  const tasks = reg.tasks || [];
  if (tasks.length === 0) return { label: "Not available", cls: "border-slate-200 bg-slate-50 text-slate-500", done: 0, total: REQUIRED_TASKS.length };
  const done = REQUIRED_TASKS.filter((t) => tasks.some((x) => x.taskType === t && x.status === "completed")).length;
  const cls = done === REQUIRED_TASKS.length ? "border-emerald-200 bg-emerald-50 text-emerald-700" : done === 0 ? "border-rose-200 bg-rose-50 text-rose-700" : "border-amber-200 bg-amber-50 text-amber-800";
  return { label: `${done}/${REQUIRED_TASKS.length} completed`, cls, done, total: REQUIRED_TASKS.length };
}

function paymentChip(status: string) {
  const map: Record<string, string> = {
    paid: "border-emerald-200 bg-emerald-50 text-emerald-700",
    partial: "border-amber-200 bg-amber-50 text-amber-800",
    unpaid: "border-rose-200 bg-rose-50 text-rose-700",
  };
  return map[status] || "border-slate-200 bg-slate-50 text-slate-600";
}

export default function HajjManagementPage() {
  const locale = useLocale();
  const bn = locale === "bn";

  const [seasons, setSeasons] = useState<SeasonRow[]>([]);
  const [regs, setRegs] = useState<RegRow[]>([]);
  const [passengers, setPassengers] = useState<PassengerOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const [filters, setFilters] = useState({ seasonId: "", q: "", status: "", dueOnly: false, overdueOnly: false, upcoming: false });
  const [seasonModal, setSeasonModal] = useState(false);
  const [seasonForm, setSeasonForm] = useState({
    seasonYear: String(new Date().getFullYear()),
    title: "",
    packageName: "",
    defaultPrice: "",
    defaultInstallments: "3",
    quota: "",
    notes: "",
  });
  const [seasonCosts, setSeasonCosts] = useState<CostComponentForm[]>(emptyCostComponents);
  const [regModal, setRegModal] = useState(false);
  const [regForm, setRegForm] = useState({
    seasonId: "",
    passengerId: "",
    groupName: "",
    packageName: "",
    totalPackagePrice: "",
    installmentCount: "3",
    govtRef: "",
  });
  const [busy, setBusy] = useState(false);

  const [detail, setDetail] = useState<RegDetail | null>(null);
  const [detailTab, setDetailTab] = useState<Tab>("Overview");
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);

  const [payReg, setPayReg] = useState<RegRow | null>(null);
  const [payForm, setPayForm] = useState({ amount: "", method: "cash" as "cash" | "bank" | "bkash" | "nagad" | "rocket", bankAccountId: "", transactionRef: "", paymentDate: "", note: "" });
  const [payKey, setPayKey] = useState("");
  const [payBusy, setPayBusy] = useState(false);

  const [customFields, setCustomFields] = useState<Array<{ label: string; type: string; value: string }>>([]);
  const [govtRef, setGovtRef] = useState("");
  const [editForm, setEditForm] = useState({ packageName: "", groupName: "", notes: "" });
  const [savingDetail, setSavingDetail] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    setNow(Date.now());
    setLoading(true);
    try {
      const qs = filters.seasonId ? `?seasonId=${encodeURIComponent(filters.seasonId)}` : "";
      const [sRes, rRes, pRes] = await Promise.all([
        fetch("/api/travel/hajj/seasons", { cache: "no-store" }),
        fetch(`/api/travel/hajj/registrations${qs}`, { cache: "no-store" }),
        fetch("/api/travel/passengers?limit=100", { cache: "no-store" }),
      ]);
      if (sRes.ok) setSeasons((await sRes.json()).data || []);
      if (rRes.ok) setRegs((await rRes.json()).data || []);
      if (pRes.ok) setPassengers((await pRes.json()).data || []);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Load failed" });
    } finally {
      setLoading(false);
    }
  }, [filters.seasonId]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    const today = new Date().toISOString().slice(0, 10);
    return regs.filter((r) => {
      if (q) {
        const agent = typeof r.passengerId?.agentId === "object" && r.passengerId?.agentId ? r.passengerId.agentId.name || "" : "";
        const hay = [
          r.passengerId?.fullName || "",
          r.passengerId?.passportNumber || "",
          r.passengerId?.paxCode || "",
          r._id,
          r.govtRef || "",
          r.groupName || "",
          r.packageName || "",
          r.seasonId?.title || "",
          agent,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filters.status && r.status !== filters.status) return false;
      if (filters.dueOnly && !(Number(r.remainingAmount || 0) > 0.004)) return false;
      if (filters.overdueOnly && regOverdue(r, now).count === 0) return false;
      if (filters.upcoming) {
        const ticket = (r.tasks || []).find((t) => t.taskType === "ticket" && t.flightDate);
        if (!ticket || new Date(ticket.flightDate as string).toISOString().slice(0, 10) < today) return false;
      }
      return true;
    });
  }, [regs, filters, now]);

  const kpis = useMemo(() => {
    const overdue = regs.reduce(
      (acc, r) => {
        const o = regOverdue(r, now);
        acc.amount += o.amount;
        acc.count += o.count;
        return acc;
      },
      { amount: 0, count: 0 },
    );
    return {
      registered: regs.length,
      confirmed: regs.filter((r) => r.status === "paid").length,
      billing: regs.reduce((s, r) => s + Number(r.totalPackagePrice || 0), 0),
      collected: regs.reduce((s, r) => s + Number(r.paidAmount || 0), 0),
      outstanding: regs.reduce((s, r) => s + Number(r.remainingAmount || 0), 0),
      overdueAmount: Math.round(overdue.amount * 100) / 100,
      overdueCount: overdue.count,
    };
  }, [regs, now]);

  const quotaInfo = useMemo(() => {
    const configured = seasons.filter((s) => typeof s.quota === "number" && s.quota !== null);
    if (configured.length === 0) return { configured: false, quota: 0, registered: 0 };
    const seasonIds = new Set(configured.map((s) => s._id));
    const quota = configured.reduce((s, x) => s + Number(x.quota || 0), 0);
    const registered = regs.filter((r) => r.seasonId?._id && seasonIds.has(r.seasonId._id)).length;
    return { configured: true, quota, registered };
  }, [seasons, regs]);

  const filteredSummary = useMemo(
    () => ({
      billing: filtered.reduce((s, r) => s + Number(r.totalPackagePrice || 0), 0),
      collected: filtered.reduce((s, r) => s + Number(r.paidAmount || 0), 0),
      outstanding: filtered.reduce((s, r) => s + Number(r.remainingAmount || 0), 0),
    }),
    [filtered],
  );

  async function openDetail(id: string, tab: Tab = "Overview") {
    setDetailOpen(true);
    setDetailTab(tab);
    setDetailLoading(true);
    setDetail(null);
    try {
      const res = await fetch(`/api/travel/hajj/registrations/${id}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not load registration");
      const d: RegDetail = json.data;
      setDetail(d);
      setCustomFields(
        (d.registration.customFields || []).map((f) => ({ label: String(f.label || ""), type: String(f.type || "text"), value: String(f.value ?? "") })),
      );
      setGovtRef(String(d.registration.govtRef || ""));
      setEditForm({
        packageName: d.registration.packageName || "",
        groupName: d.registration.groupName || "",
        notes: d.registration.notes || "",
      });
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Detail load failed" });
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }

  async function createSeason(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/travel/hajj/seasons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...seasonForm,
          seasonYear: Number(seasonForm.seasonYear),
          defaultPrice: Number(seasonForm.defaultPrice || 0),
          defaultInstallments: Number(seasonForm.defaultInstallments || 3),
          quota: seasonForm.quota === "" ? null : Number(seasonForm.quota),
          costComponents: costComponentsPayload(seasonCosts),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      setSeasonModal(false);
      setBanner({ tone: "success", message: `Hajj season "${seasonForm.title}" created.` });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  }

  function openRegister() {
    const season = filters.seasonId ? seasons.find((s) => s._id === filters.seasonId) || seasons[0] : seasons[0];
    setRegForm({
      seasonId: season?._id || "",
      passengerId: "",
      groupName: "",
      packageName: season?.packageName || "",
      totalPackagePrice: String(season?.defaultPrice || ""),
      installmentCount: String(season?.defaultInstallments || 3),
      govtRef: "",
    });
    setRegModal(true);
  }

  async function registerPilgrim(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/travel/hajj/registrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...regForm,
          totalPackagePrice: Number(regForm.totalPackagePrice || 0),
          installmentCount: Number(regForm.installmentCount || 3),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      setRegModal(false);
      setBanner({ tone: "success", message: "Pilgrim registered and Hajj invoice generated automatically." });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  }

  function openPay(reg: RegRow) {
    if (!reg.invoiceId?._id) {
      setBanner({ tone: "error", message: "This registration has no linked invoice." });
      return;
    }
    setPayReg(reg);
    setPayForm({
      amount: String(Math.min(Number(reg.remainingAmount || 0), Number(reg.invoiceId?.outstandingAmount || reg.remainingAmount || 0))),
      method: "cash",
      bankAccountId: "",
      transactionRef: "",
      paymentDate: new Date().toISOString().slice(0, 10),
      note: "",
    });
    setPayKey(newIdempotencyKey("hajj"));
  }

  const payOutstanding = payReg ? Number(payReg.remainingAmount || 0) : 0;

  async function submitPayment() {
    if (!payReg || payBusy) return;
    const amount = Number(payForm.amount || 0);
    if (!(amount > 0)) {
      setBanner({ tone: "error", message: "Enter a payment amount greater than zero." });
      return;
    }
    if (amount > payOutstanding + 0.005) {
      setBanner({ tone: "error", message: "Payment cannot exceed the remaining outstanding amount." });
      return;
    }
    setPayBusy(true);
    try {
      const res = await fetch(`/api/travel/hajj/registrations/${payReg._id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          method: payForm.method,
          bankAccountId: payForm.method === "bank" ? payForm.bankAccountId : undefined,
          transactionRef: payForm.transactionRef,
          paymentDate: payForm.paymentDate,
          note: payForm.note || "Hajj installment payment",
          idempotencyKey: payKey,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Payment failed");
      const receipt = json?.data?.payment?.receiptNo || "";
      const regId = payReg._id;
      setPayReg(null);
      setBanner({ tone: "success", message: `Installment payment of ${moneyTk(amount)} recorded${receipt ? ` (receipt ${receipt})` : ""}.` });
      await load();
      if (detailOpen && detail?.registration._id === regId) await openDetail(regId, detailTab);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Payment failed" });
    } finally {
      setPayBusy(false);
    }
  }

  async function saveCustomFields() {
    if (!detail || savingDetail) return;
    const cleaned = customFields.filter((f) => f.label.trim());
    setSavingDetail(true);
    try {
      const res = await fetch(`/api/travel/hajj/registrations/${detail.registration._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          govtRef,
          customFields: cleaned.map((f) => ({ label: f.label.trim(), type: f.type, value: f.value })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Save failed");
      setBanner({ tone: "success", message: "Registration reference and custom fields saved." });
      await Promise.all([openDetail(detail.registration._id, detailTab), load()]);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Save failed" });
    } finally {
      setSavingDetail(false);
    }
  }

  async function saveEditInfo(e: FormEvent) {
    e.preventDefault();
    if (!detail || savingDetail) return;
    setSavingDetail(true);
    try {
      const res = await fetch(`/api/travel/hajj/registrations/${detail.registration._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageName: editForm.packageName,
          groupName: editForm.groupName,
          notes: editForm.notes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Save failed");
      setBanner({ tone: "success", message: "Registration details updated." });
      await Promise.all([openDetail(detail.registration._id, detailTab), load()]);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Save failed" });
    } finally {
      setSavingDetail(false);
    }
  }

  function printDossier(d: RegDetail) {
    const reg = d.registration;
    const pax = reg.passengerId;
    const agent = typeof pax?.agentId === "object" && pax?.agentId ? pax.agentId.name || "" : "";
    const instRows = (reg.installments || [])
      .map(
        (inst, i) => `<tr><td>${inst.installmentNo || i + 1}</td><td>${escapeHtml(inst.title || "")}</td><td>${escapeHtml(inst.dueDate ? fmtDate(inst.dueDate) : "")}</td><td style="text-align:right">${escapeHtml(moneyTk(inst.amountDue || 0))}</td><td style="text-align:right">${escapeHtml(moneyTk(inst.amountPaid || 0))}</td><td>${installmentOverdue(inst, Date.now()) ? "Overdue" : escapeHtml(inst.status || "")}</td></tr>`,
      )
      .join("");
    const payRows = d.payments
      .map(
        (p) => `<tr><td>${escapeHtml(p.receiptNo || "")}</td><td>${escapeHtml(p.paymentDate ? fmtDate(p.paymentDate) : "")}</td><td>${escapeHtml(p.method || "")}</td><td>${escapeHtml(p.transactionRef || "")}</td><td style="text-align:right">${escapeHtml(moneyTk(p.amount || 0))}</td></tr>`,
      )
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Hajj Dossier — ${escapeHtml(pax?.fullName || "")}</title>
      <style>body{font-family:Arial;margin:18px;color:#0f172a}.head{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0b1120;padding-bottom:10px}h1{font-size:18px;margin:6px 0 2px}.sub{font-size:11px;color:#475569;margin-bottom:12px}table{width:100%;border-collapse:collapse;font-size:10.5px;margin-bottom:12px}th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left}th{background:#f1f5f9}.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:11px;margin-bottom:10px}.box{border:1px solid #cbd5e1;border-radius:6px;padding:8px}@page{size:A4;margin:10mm}</style></head><body>
      <div class="head"><img src="${escapeHtml(BRAND.logoPath)}" style="height:52px" alt="logo"/><div style="text-align:right"><strong>${escapeHtml(BRAND.company)}</strong><br/><span>${escapeHtml(BRAND.documentTagline)}</span></div></div>
      <h1>Hajj Dossier — ${escapeHtml(pax?.fullName || "")}</h1>
      <p class="sub">Passport ${escapeHtml(pax?.passportNumber || "")} · ${escapeHtml(reg.seasonId?.title || "")} · ${escapeHtml(reg.packageName)}${reg.govtRef ? ` · Govt Ref ${escapeHtml(reg.govtRef)}` : ""}${agent ? ` · Agent ${escapeHtml(agent)}` : ""}</p>
      <div class="grid">
        <div class="box"><strong>Total Package Price</strong><br/>${escapeHtml(moneyTk(reg.totalPackagePrice))}</div>
        <div class="box"><strong>Total Received</strong><br/>${escapeHtml(moneyTk(reg.paidAmount))}</div>
        <div class="box"><strong>Remaining Balance</strong><br/>${escapeHtml(moneyTk(reg.remainingAmount))}</div>
        <div class="box"><strong>Collection</strong><br/>${reg.totalPackagePrice > 0 ? Math.round((reg.paidAmount / reg.totalPackagePrice) * 100) : 0}% · ${escapeHtml(reg.status)}</div>
      </div>
      <h3 style="font-size:12px;margin:8px 0 4px">Installment Schedule</h3>
      <table><thead><tr><th>#</th><th>Installment</th><th>Due Date</th><th>Due</th><th>Paid</th><th>Status</th></tr></thead><tbody>${instRows || '<tr><td colspan="6">No installments.</td></tr>'}</tbody></table>
      <h3 style="font-size:12px;margin:8px 0 4px">Payment History</h3>
      <table><thead><tr><th>Receipt</th><th>Date</th><th>Method</th><th>Reference</th><th>Amount</th></tr></thead><tbody>${payRows || '<tr><td colspan="5">No payments recorded.</td></tr>'}</tbody></table>
      </body></html>`;
    printDocument(html);
  }

  const kpiCards = [
    { label: "Registered Pilgrims", value: kpis.registered, hint: "Total registrations in view", icon: Users, color: "#0EA5E9", soft: "#F0F9FF", onClick: () => setFilters({ ...filters, status: "", dueOnly: false, overdueOnly: false }) },
    { label: "Confirmed (Paid in Full)", value: kpis.confirmed, hint: "Registration status: paid", icon: Landmark, color: "#047857", soft: "#ECFDF5", onClick: () => setFilters({ ...filters, status: "paid" }) },
    { label: "Total Package Billing", value: moneyTk(kpis.billing), hint: "Agreed package prices", icon: Wallet, color: "#6D28D9", soft: "#F5F3FF", onClick: () => setFilters({ ...filters, status: "", dueOnly: false }) },
    { label: "Total Collected", value: moneyTk(kpis.collected), hint: "Installment receipts", icon: Wallet, color: "#0F766E", soft: "#F0FDFA", onClick: () => setFilters({ ...filters, status: "", dueOnly: false }) },
    { label: "Remaining Outstanding", value: moneyTk(kpis.outstanding), hint: "Across all registrations", icon: CreditCard, color: "#B45309", soft: "#FFFBEB", onClick: () => setFilters({ ...filters, dueOnly: true }) },
    { label: "Overdue Installments", value: moneyTk(kpis.overdueAmount), hint: `${kpis.overdueCount} installment(s) past due`, icon: AlertTriangle, color: "#BE123C", soft: "#FFF1F2", onClick: () => setFilters({ ...filters, overdueOnly: true }) },
  ];

  const overdueForDetail = detail ? regOverdue(detail.registration, now) : { amount: 0, count: 0 };

  return (
    <div className="gp-desk">
      <div className="no-print space-y-3">
        {/* Hero */}
        <section
          className="relative overflow-hidden rounded-2xl border border-[#1E293B] px-4 py-4 text-white shadow-[0_16px_40px_rgba(11,17,32,0.28)] sm:px-5"
          style={{ background: "linear-gradient(125deg, #0B1120 0%, #0F172A 48%, #0B2B45 100%)" }}
        >
          <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full opacity-40 blur-3xl" style={{ background: "radial-gradient(circle, #B45309 0%, transparent 70%)" }} />
          <div className="relative flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[0.7rem] font-bold uppercase tracking-[0.18em] text-[#FBBF24]">SHUKRAN HAJJ UMRAH · HAJJ OPERATIONS</p>
              <h1 className="mt-1 flex items-center gap-2 text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                <Landmark className="h-5 w-5 text-[#FBBF24]" /> Hajj Registrations &amp; Annual Registry
              </h1>
              <p className="mt-1 max-w-2xl text-xs font-medium text-[#CBD5E1] sm:text-sm">
                Annual Hajj registrations, package billing, installment schedules and pilgrim dossiers.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/travel/umrah" className="gp-btn gp-btn-ghost"><Compass className="h-4 w-4" /> Switch to Umrah Groups</Link>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print A4</button>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setSeasonModal(true)}><CalendarDays className="h-4 w-4" /> New Season</button>
              <button type="button" className="gp-btn gp-btn-primary" onClick={openRegister}><UserPlus className="h-4 w-4" /> Register Pilgrim</button>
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
                className="relative overflow-hidden rounded-xl border border-[#E2E8F0] bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0EA5E9]/50"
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

        {/* Quota strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-[11px]">
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1 font-semibold text-[#475569]">
            {quotaInfo.configured ? (
              <>
                <span>Configured Quota (manual): <b className="text-[#0F172A]">{quotaInfo.quota}</b></span>
                <span>Registered in quota seasons: <b className="text-[#0F172A]">{quotaInfo.registered}</b></span>
                <span>Available Quota: <b className="text-[#0F172A]">{Math.max(0, quotaInfo.quota - quotaInfo.registered)}</b></span>
              </>
            ) : (
              <span>Quota: <b>Not Configured</b> — manually configured quota can be set on a season; no government quota value is assumed.</span>
            )}
          </span>
          <span className="text-[#64748B]">Hajj year: {filters.seasonId ? seasons.find((s) => s._id === filters.seasonId)?.seasonYear || "—" : "All seasons"}</span>
        </div>

        {/* Filters */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
          <span className="inline-flex items-center gap-1 text-[0.68rem] font-extrabold uppercase tracking-wider text-[#64748B]">
            <Search className="h-3.5 w-3.5 text-[#0EA5E9]" /> Search &amp; Filters
          </span>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
              <input className="gp-input gp-input-icon-left" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="Search pilgrim, passport, registration, agent..." aria-label="Search registrations" />
            </div>
            <select className="gp-input" value={filters.seasonId} onChange={(e) => setFilters({ ...filters, seasonId: e.target.value })} aria-label="Hajj season">
              <option value="">All Seasons</option>
              {seasons.map((s) => <option key={s._id} value={s._id}>{s.seasonYear} · {s.title}</option>)}
            </select>
            <select className="gp-input" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} aria-label="Payment status">
              <option value="">All Payment Statuses</option>
              <option value="paid">Paid</option>
              <option value="partial">Partial</option>
              <option value="unpaid">Unpaid</option>
            </select>
            <label className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-[#475569]">
              <input type="checkbox" checked={filters.dueOnly} onChange={(e) => setFilters({ ...filters, dueOnly: e.target.checked })} /> Due balance only
            </label>
            <label className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-[#475569]">
              <input type="checkbox" checked={filters.overdueOnly} onChange={(e) => setFilters({ ...filters, overdueOnly: e.target.checked })} /> Overdue installments
            </label>
            <label className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-[#475569]">
              <input type="checkbox" checked={filters.upcoming} onChange={(e) => setFilters({ ...filters, upcoming: e.target.checked })} /> Upcoming departure
            </label>
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setFilters({ seasonId: "", q: "", status: "", dueOnly: false, overdueOnly: false, upcoming: false })}>
              <X className="h-3.5 w-3.5" /> Clear Filters
            </button>
          </div>
        </div>

        {/* Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-[11px]">
          <span className="font-bold text-[#475569]">
            Showing {filtered.length} of {regs.length} registration(s){bn ? " · নিবন্ধন" : ""}
          </span>
          <span className="flex flex-wrap gap-3 text-[#64748B]">
            <span>Billed <b className="text-[#0F172A]">{moneyTk(filteredSummary.billing)}</b></span>
            <span>Collected <b className="text-emerald-700">{moneyTk(filteredSummary.collected)}</b></span>
            <span>Due <b className="text-rose-700">{moneyTk(filteredSummary.outstanding)}</b></span>
          </span>
        </div>

        {/* Registry table */}
        {loading ? (
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><TableSkeleton rows={6} cols={8} /></div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-4 py-10">
            <EmptyState title="No Hajj registrations found" message="No registrations match the current filters." />
          </div>
        ) : (
          <div className="overflow-auto rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
            <table className="gp-table w-full min-w-[1320px]">
              <thead className="sticky top-0">
                <tr>
                  <th>Pilgrim</th>
                  <th>Passport</th>
                  <th>Registration</th>
                  <th>Season</th>
                  <th>Agent</th>
                  <th>Package</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">Paid</th>
                  <th className="text-right">Due</th>
                  <th>Progress</th>
                  <th>Status</th>
                  <th>Documents</th>
                  <th className="sticky right-0 z-10 bg-[#F8FAFC]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => {
                  const docs = docState(r);
                  const pct = r.totalPackagePrice > 0 ? Math.round((r.paidAmount / r.totalPackagePrice) * 100) : 0;
                  const agent = typeof r.passengerId?.agentId === "object" && r.passengerId?.agentId ? r.passengerId.agentId.name || "" : "";
                  const overdue = regOverdue(r, now);
                  return (
                    <tr key={r._id} className={`hover:bg-[#F8FAFC] ${overdue.count > 0 ? "bg-[#FFF7F7]" : ""}`}>
                      <td>
                        <button type="button" onClick={() => void openDetail(r._id)} className="flex items-center gap-2 text-left">
                          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#FEF3C7] text-[10px] font-extrabold text-[#92400E]">
                            {(r.passengerId?.fullName || "?").split(" ").map((w) => w.charAt(0)).slice(0, 2).join("").toUpperCase()}
                          </span>
                          <span>
                            <span className="block text-xs font-bold text-[#0F172A] hover:text-[#0284C7]">{r.passengerId?.fullName || "—"}</span>
                            <span className="block text-[10px] text-[#64748B]">PAX {r.passengerId?.paxCode || "—"}</span>
                          </span>
                        </button>
                      </td>
                      <td className="font-mono text-xs">{r.passengerId?.passportNumber || "—"}</td>
                      <td className="text-xs">
                        <div className="font-mono font-bold text-[#0F172A]" title={r._id}>{`HJR-${r._id.slice(-6).toUpperCase()}`}</div>
                        {r.govtRef ? <div className="text-[10px] text-[#64748B]">Govt: {r.govtRef}</div> : <div className="text-[10px] text-[#94A3B8]">Govt ref not set</div>}
                      </td>
                      <td className="text-xs">
                        <div className="font-semibold">{r.seasonId?.seasonYear || "—"}</div>
                        <div className="text-[10px] text-[#64748B]">{r.seasonId?.seasonCode || ""}</div>
                      </td>
                      <td className="text-xs">{agent || "Direct"}</td>
                      <td className="text-xs">
                        <div className="font-semibold text-[#0F172A]">{r.packageName}</div>
                        <div className="text-[10px] text-[#64748B]">{r.groupName || ""}</div>
                      </td>
                      <td className="gp-money text-right text-xs">{moneyTk(r.totalPackagePrice)}</td>
                      <td className="gp-money text-right text-xs text-emerald-700">{moneyTk(r.paidAmount)}</td>
                      <td className={`gp-money text-right text-xs font-extrabold ${overdue.count > 0 ? "text-rose-700" : "text-[#0F172A]"}`}>
                        {moneyTk(r.remainingAmount)}
                        {overdue.count > 0 ? <div className="text-[10px] font-bold text-rose-700">{overdue.count} overdue</div> : null}
                      </td>
                      <td>
                        <div className="w-28">
                          <div className="h-1.5 overflow-hidden rounded-full bg-[#E2E8F0]">
                            <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, backgroundColor: pct >= 100 ? "#047857" : pct >= 50 ? "#0EA5E9" : "#B45309" }} />
                          </div>
                          <span className="mt-0.5 block text-[10px] font-bold text-[#64748B]">{pct}%</span>
                        </div>
                      </td>
                      <td>
                        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.65rem] font-extrabold uppercase ${paymentChip(r.status)}`}>{r.status}</span>
                      </td>
                      <td>
                        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.62rem] font-bold ${docs.cls}`}>{docs.label}</span>
                      </td>
                      <td className="sticky right-0 z-10 bg-white">
                        <div className="flex items-center gap-1">
                          <button type="button" className="gp-btn gp-btn-ghost" title="View Dossier" onClick={() => void openDetail(r._id)}><Eye className="h-3.5 w-3.5" /></button>
                          {r.invoiceId?._id ? (
                            <Link href={`/travel/invoices/${r.invoiceId._id}`} className="gp-btn gp-btn-ghost" title="Open invoice"><FileText className="h-3.5 w-3.5" /></Link>
                          ) : null}
                          <button type="button" className="gp-btn gp-btn-ghost" title="Receive installment" onClick={() => openPay(r)}><Banknote className="h-3.5 w-3.5" /></button>
                          <button type="button" className="gp-btn gp-btn-ghost" title="Print dossier" onClick={() => void openDetail(r._id).then(async () => {
                            const res = await fetch(`/api/travel/hajj/registrations/${r._id}`);
                            const json = await res.json().catch(() => ({}));
                            if (json?.data) printDossier(json.data);
                          })}><Printer className="h-3.5 w-3.5" /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* New Season modal */}
      <Modal open={seasonModal} title="New Hajj Season" onClose={() => setSeasonModal(false)} wide scrollBody>
        <form onSubmit={createSeason} className="grid gap-3 sm:grid-cols-2">
          <Field label="Season Year *"><input type="number" required className="gp-input" value={seasonForm.seasonYear} onChange={(e) => setSeasonForm({ ...seasonForm, seasonYear: e.target.value })} /></Field>
          <Field label="Title *"><input required className="gp-input" value={seasonForm.title} onChange={(e) => setSeasonForm({ ...seasonForm, title: e.target.value })} placeholder="e.g. Hajj Season 2027" /></Field>
          <Field label="Package Name *"><input required className="gp-input" value={seasonForm.packageName} onChange={(e) => setSeasonForm({ ...seasonForm, packageName: e.target.value })} /></Field>
          <Field label="Default Price (BDT) *"><input type="number" min="0" step="0.01" required className="gp-input" value={seasonForm.defaultPrice} onChange={(e) => setSeasonForm({ ...seasonForm, defaultPrice: e.target.value })} /></Field>
          <Field label="Default Installments"><input type="number" min="1" max="12" className="gp-input" value={seasonForm.defaultInstallments} onChange={(e) => setSeasonForm({ ...seasonForm, defaultInstallments: e.target.value })} /></Field>
          <Field label="Configured Quota (optional, manual)"><input type="number" min="0" className="gp-input" value={seasonForm.quota} onChange={(e) => setSeasonForm({ ...seasonForm, quota: e.target.value })} placeholder="Leave blank if not configured" /></Field>
          <Field label="Notes"><input className="gp-input sm:col-span-2" value={seasonForm.notes} onChange={(e) => setSeasonForm({ ...seasonForm, notes: e.target.value })} /></Field>
          <PackageCostingFields rows={seasonCosts} onChange={setSeasonCosts} />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setSeasonModal(false)}>Cancel</button>
            <button type="submit" disabled={busy} className="gp-btn gp-btn-primary">{busy ? "Creating..." : "Create Season"}</button>
          </div>
        </form>
      </Modal>

      {/* Register Pilgrim modal */}
      <Modal open={regModal} title="Register Pilgrim" onClose={() => setRegModal(false)} wide scrollBody>
        <form onSubmit={registerPilgrim} className="grid gap-3 sm:grid-cols-2">
          <Field label="Hajj Season *">
            <select required className="gp-input" value={regForm.seasonId} onChange={(e) => {
              const s = seasons.find((x) => x._id === e.target.value);
              setRegForm({ ...regForm, seasonId: e.target.value, packageName: regForm.packageName || s?.packageName || "", totalPackagePrice: regForm.totalPackagePrice || String(s?.defaultPrice || ""), installmentCount: regForm.installmentCount || String(s?.defaultInstallments || 3) });
            }}>
              <option value="">Select season…</option>
              {seasons.map((s) => <option key={s._id} value={s._id}>{s.seasonYear} · {s.title}</option>)}
            </select>
          </Field>
          <Field label="Passenger *">
            <select required className="gp-input" value={regForm.passengerId} onChange={(e) => setRegForm({ ...regForm, passengerId: e.target.value })}>
              <option value="">Select passenger…</option>
              {passengers.map((p) => <option key={p._id} value={p._id}>{p.fullName} · {p.passportNumber || p.paxCode || ""}</option>)}
            </select>
          </Field>
          <Field label="Group Name"><input className="gp-input" value={regForm.groupName} onChange={(e) => setRegForm({ ...regForm, groupName: e.target.value })} /></Field>
          <Field label="Package Name *"><input required className="gp-input" value={regForm.packageName} onChange={(e) => setRegForm({ ...regForm, packageName: e.target.value })} /></Field>
          <Field label="Total Package Price (BDT) *"><input type="number" min="0" step="0.01" required className="gp-input" value={regForm.totalPackagePrice} onChange={(e) => setRegForm({ ...regForm, totalPackagePrice: e.target.value })} /></Field>
          <Field label="Installment Count"><input type="number" min="1" max="12" className="gp-input" value={regForm.installmentCount} onChange={(e) => setRegForm({ ...regForm, installmentCount: e.target.value })} /></Field>
          <Field label="Government Registration Reference (optional)"><input className="gp-input" value={regForm.govtRef} onChange={(e) => setRegForm({ ...regForm, govtRef: e.target.value })} placeholder="Enter only a real reference; no verification is claimed" /></Field>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setRegModal(false)}>Cancel</button>
            <button type="submit" disabled={busy} className="gp-btn gp-btn-primary">{busy ? "Registering..." : "Register Pilgrim"}</button>
          </div>
        </form>
      </Modal>

      {/* Dossier modal */}
      <Modal open={detailOpen} title={detail ? `Hajj Dossier — ${detail.registration.passengerId?.fullName || ""}` : "Hajj Dossier"} onClose={() => setDetailOpen(false)} wide scrollBody>
        {detailLoading || !detail ? (
          <div className="p-4"><TableSkeleton rows={5} cols={4} /></div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-[#0F172A]">
                    {detail.registration.passengerId?.fullName || "—"}
                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.62rem] font-extrabold uppercase ${paymentChip(detail.registration.status)}`}>{detail.registration.status}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#64748B]">
                    Passport {detail.registration.passengerId?.passportNumber || "—"} · {detail.registration.seasonId?.title || "—"} · {detail.registration.packageName}
                    {detail.registration.govtRef ? ` · Govt Ref ${detail.registration.govtRef}` : ""}
                    {typeof detail.registration.passengerId?.agentId === "object" && detail.registration.passengerId?.agentId ? ` · Agent ${detail.registration.passengerId.agentId.name || ""}` : ""}
                  </p>
                  <p className="mt-1 font-mono text-[10px] text-[#64748B]">Registration {`HJR-${detail.registration._id.slice(-6).toUpperCase()}`}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => printDossier(detail)}><Printer className="h-3.5 w-3.5" /> Print Dossier</button>
                  {detail.canRecordPayment && detail.registration.invoiceId?._id ? (
                    <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={() => { openPay(detail.registration); }}><Banknote className="h-3.5 w-3.5" /> Receive Installment</button>
                  ) : null}
                </div>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-4">
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-2.5"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Total Agreed</p><p className="mt-0.5 text-sm font-extrabold">{moneyTk(detail.registration.totalPackagePrice)}</p></div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-2.5"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Received</p><p className="mt-0.5 text-sm font-extrabold text-emerald-700">{moneyTk(detail.registration.paidAmount)}</p></div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-2.5"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Remaining</p><p className="mt-0.5 text-sm font-extrabold text-rose-700">{moneyTk(detail.registration.remainingAmount)}</p></div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-2.5"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Overdue</p><p className="mt-0.5 text-sm font-extrabold text-rose-700">{moneyTk(overdueForDetail.amount)}</p><p className="text-[10px] text-[#64748B]">{overdueForDetail.count} installment(s)</p></div>
              </div>
              <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[#E2E8F0]">
                <div className="h-full rounded-full bg-emerald-600" style={{ width: `${detail.registration.totalPackagePrice > 0 ? Math.min(100, Math.round((detail.registration.paidAmount / detail.registration.totalPackagePrice) * 100)) : 0}%` }} />
              </div>
            </div>

            <div className="flex flex-wrap gap-1 border-b border-[#E2E8F0] pb-1">
              {TABS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setDetailTab(t)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${detailTab === t ? "bg-[#0B1120] text-white" : "text-[#475569] hover:bg-[#F1F5F9]"}`}
                >
                  {t}{t === "Installments" ? ` (${(detail.registration.installments || []).length})` : ""}
                </button>
              ))}
            </div>

            {detailTab === "Overview" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs">
                  <p className="mb-2 text-[0.65rem] font-extrabold uppercase tracking-wider text-[#0284C7]">Registration</p>
                  <dl className="grid grid-cols-[130px_1fr] gap-x-2 gap-y-1.5">
                    <dt className="text-[#64748B]">Pilgrim</dt><dd>{detail.registration.passengerId?.fullName || "—"}</dd>
                    <dt className="text-[#64748B]">PAX Code</dt><dd>{detail.registration.passengerId?.paxCode || "—"}</dd>
                    <dt className="text-[#64748B]">Passport</dt><dd>{detail.registration.passengerId?.passportNumber || "—"}</dd>
                    <dt className="text-[#64748B]">Season</dt><dd>{detail.registration.seasonId?.title || "—"}</dd>
                    <dt className="text-[#64748B]">Package</dt><dd>{detail.registration.packageName}</dd>
                    <dt className="text-[#64748B]">Group</dt><dd>{detail.registration.groupName || "—"}</dd>
                    <dt className="text-[#64748B]">Agent</dt><dd>{typeof detail.registration.passengerId?.agentId === "object" && detail.registration.passengerId?.agentId ? detail.registration.passengerId.agentId.name || "—" : "Direct"}</dd>
                    <dt className="text-[#64748B]">Invoice</dt><dd>{detail.registration.invoiceId?.invoiceNo || "—"}</dd>
                    <dt className="text-[#64748B]">Notes</dt><dd>{detail.registration.notes || "—"}</dd>
                  </dl>
                  {detail.registration.invoiceId?._id ? (
                    <Link href={`/travel/invoices/${detail.registration.invoiceId._id}`} className="gp-btn gp-btn-ghost mt-2 text-xs"><FileText className="h-3.5 w-3.5" /> Open Source Invoice</Link>
                  ) : null}
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
                  <p className="mb-2 text-[0.65rem] font-extrabold uppercase tracking-wider text-[#0284C7]">Next Payment &amp; Custom Fields</p>
                  {(() => {
                    const next = (detail.registration.installments || []).find((i) => Number(i.amountDue || 0) - Number(i.amountPaid || 0) > 0.004);
                    return next ? (
                      <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900">
                        <p className="font-extrabold">{next.title || `Installment ${next.installmentNo}`} · {moneyTk(Number(next.amountDue || 0) - Number(next.amountPaid || 0))} remaining</p>
                        <p>Due {next.dueDate ? fmtDate(next.dueDate) : "—"}</p>
                      </div>
                    ) : (
                      <p className="mb-2 text-[11px] font-semibold text-emerald-700">No unpaid installment.</p>
                    );
                  })()}
                  <Field label="Government Registration Reference">
                    <input className="gp-input" value={govtRef} onChange={(e) => setGovtRef(e.target.value)} placeholder="Enter real reference; no government sync is claimed" disabled={!detail.canManage} />
                  </Field>
                  <div className="mt-2 space-y-1.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wide text-[#64748B]">Custom Fields</p>
                    {customFields.map((f, i) => (
                      <div key={i} className="flex items-center gap-1">
                        <input className="gp-input w-[36%] text-xs" placeholder="Label" value={f.label} onChange={(e) => setCustomFields(customFields.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} disabled={!detail.canManage} />
                        <select className="gp-input w-[24%] text-xs" value={f.type} onChange={(e) => setCustomFields(customFields.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)))} disabled={!detail.canManage} aria-label="Field type">
                          <option value="text">Text</option>
                          <option value="number">Number</option>
                          <option value="date">Date</option>
                          <option value="checkbox">Checkbox</option>
                        </select>
                        <input className="gp-input flex-1 text-xs" placeholder="Value" value={f.value} onChange={(e) => setCustomFields(customFields.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} disabled={!detail.canManage} />
                        {detail.canManage ? (
                          <button type="button" className="gp-btn gp-btn-ghost px-2" title="Remove field" onClick={() => setCustomFields(customFields.filter((_, j) => j !== i))}><X className="h-3.5 w-3.5" /></button>
                        ) : null}
                      </div>
                    ))}
                    {detail.canManage ? (
                      <div className="flex items-center gap-2">
                        <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => setCustomFields([...customFields, { label: "", type: "text", value: "" }])}><Plus className="h-3.5 w-3.5" /> Add field</button>
                        <button type="button" className="gp-btn gp-btn-primary text-xs" disabled={savingDetail} onClick={() => void saveCustomFields()}>{savingDetail ? "Saving..." : "Save Reference & Custom Fields"}</button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            {detailTab === "Installments" ? (
              <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                <table className="gp-table w-full min-w-[760px]">
                  <thead><tr><th>#</th><th>Installment</th><th>Due Date</th><th className="text-right">Amount Due</th><th className="text-right">Amount Received</th><th className="text-right">Remaining</th><th>Status</th></tr></thead>
                  <tbody>
                    {(detail.registration.installments || []).length === 0 ? (
                      <tr><td colSpan={7} className="px-3 py-6 text-center text-xs text-[#64748B]">No installments on this registration.</td></tr>
                    ) : (
                      (detail.registration.installments || []).map((inst, i) => {
                        const remaining = Number(inst.amountDue || 0) - Number(inst.amountPaid || 0);
                        const overdue = installmentOverdue(inst, now);
                        const status = remaining <= 0.004 ? "Paid" : Number(inst.amountPaid || 0) > 0.004 ? "Partial" : overdue ? "Overdue" : "Unpaid";
                        const cls = status === "Paid" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : status === "Partial" ? "border-amber-200 bg-amber-50 text-amber-800" : status === "Overdue" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-slate-200 bg-slate-50 text-slate-600";
                        return (
                          <tr key={String(inst._id || i)}>
                            <td className="text-xs">{inst.installmentNo || i + 1}</td>
                            <td className="text-xs font-semibold">{inst.title || `Installment ${i + 1}`}</td>
                            <td className="text-xs">{inst.dueDate ? fmtDate(inst.dueDate) : "—"}</td>
                            <td className="gp-money text-right text-xs">{moneyTk(inst.amountDue || 0)}</td>
                            <td className="gp-money text-right text-xs text-emerald-700">{moneyTk(inst.amountPaid || 0)}</td>
                            <td className="gp-money text-right text-xs font-bold">{moneyTk(Math.max(0, remaining))}</td>
                            <td><span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.62rem] font-extrabold uppercase ${cls}`}>{status}</span></td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
                <p className="p-2 text-[10px] text-[#64748B]">Unpaid future installments are not marked overdue. Paid history is never edited from this screen.</p>
              </div>
            ) : null}

            {detailTab === "Payment History" ? (
              <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                <table className="gp-table w-full min-w-[720px]">
                  <thead><tr><th>Receipt</th><th>Date</th><th>Method</th><th>Reference</th><th>Note</th><th className="text-right">Amount</th></tr></thead>
                  <tbody>
                    {detail.payments.length === 0 ? (
                      <tr><td colSpan={6} className="px-3 py-6 text-center text-xs text-[#64748B]">No payments recorded yet.</td></tr>
                    ) : (
                      detail.payments.map((p, i) => (
                        <tr key={String(p._id || i)}>
                          <td className="font-mono text-xs font-bold">{p.receiptNo || "—"}</td>
                          <td className="text-xs">{p.paymentDate ? fmtDate(p.paymentDate) : "—"}</td>
                          <td className="text-xs uppercase">{p.method || "—"}</td>
                          <td className="text-xs">{p.transactionRef || "—"}</td>
                          <td className="text-xs">{p.note || "—"}</td>
                          <td className="gp-money text-right text-xs text-emerald-700">{moneyTk(p.amount || 0)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : null}

            {detailTab === "Documents" ? (
              <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                <table className="gp-table w-full min-w-[680px]">
                  <thead><tr><th>Document / Processing</th><th>Status</th><th>PNR / Ticket</th><th>Flight Date</th></tr></thead>
                  <tbody>
                    {detail.tasks.length === 0 ? (
                      <tr><td colSpan={4} className="px-3 py-6 text-center text-xs text-[#64748B]">No processing or document records are available for this pilgrim.</td></tr>
                    ) : (
                      detail.tasks.map((t, i) => (
                        <tr key={i}>
                          <td className="text-xs font-bold">{TASK_LABELS[String(t.taskType)] || String(t.taskType || "")}</td>
                          <td className="text-xs uppercase">{String(t.status || "").replace("_", " ")}</td>
                          <td className="text-xs">{t.pnrNumber || t.ticketNumber || "—"}</td>
                          <td className="text-xs">{t.flightDate ? fmtDate(t.flightDate) : "—"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                <p className="p-2 text-[10px] text-[#64748B]">Document/processing status comes from existing processing records; an uploaded document is not an official government verification.</p>
              </div>
            ) : null}

            {detailTab === "Visa & Flights" ? (
              <div className="space-y-3">
                <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                  <table className="gp-table w-full min-w-[560px]">
                    <thead><tr><th>Pilgrim</th><th>Medical</th><th>TTC</th><th>Fingerprint</th><th>Clearance</th><th>Ticket</th></tr></thead>
                    <tbody>
                      <tr>
                        <td className="text-xs font-bold">{detail.registration.passengerId?.fullName || "—"}</td>
                        {REQUIRED_TASKS.map((type) => {
                          const t = detail.tasks.find((x) => x.taskType === type);
                          const cls = t?.status === "completed" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : t?.status === "rejected" ? "border-rose-200 bg-rose-50 text-rose-700" : t?.status === "in_progress" ? "border-sky-200 bg-sky-50 text-sky-700" : "border-slate-200 bg-slate-50 text-slate-600";
                          return (
                            <td key={type}>
                              {t ? <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${cls}`}>{String(t.status || "").replace("_", " ")}</span> : <span className="text-[10px] text-[#94A3B8]">Not available</span>}
                            </td>
                          );
                        })}
                      </tr>
                    </tbody>
                  </table>
                </div>
                {detail.flights.length === 0 ? (
                  <EmptyState title="No flights assigned" message="This pilgrim is not assigned to any flight segment in the Flight List." />
                ) : (
                  <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                    <table className="gp-table w-full min-w-[760px]">
                      <thead><tr><th>Flight</th><th>Airline</th><th>Route</th><th>Departure</th><th>Arrival</th><th>Type</th><th>Status</th></tr></thead>
                      <tbody>
                        {detail.flights.map((f, i) => (
                          <tr key={String(f._id || i)}>
                            <td className="text-xs font-bold">{String(f.flightNumber || "")} <span className="font-mono text-[10px] text-[#64748B]">{String(f.flightReference || "")}</span></td>
                            <td className="text-xs">{String(f.airlineName || "")}</td>
                            <td className="text-xs">{String(f.departureAirport || "")} → {String(f.arrivalAirport || "")}</td>
                            <td className="text-xs">{f.departureAt ? new Date(String(f.departureAt)).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" }) : "—"}</td>
                            <td className="text-xs">{f.arrivalAt ? new Date(String(f.arrivalAt)).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" }) : "—"}</td>
                            <td className="text-xs uppercase">{String(f.segmentType || "")}</td>
                            <td className="text-xs uppercase">{String(f.status || "")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : null}

            {detailTab === "Financials" ? (
              <div className="grid gap-2 sm:grid-cols-4">
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Gross Package</p><p className="mt-1 text-sm font-extrabold">{moneyTk(detail.financials?.grossPackageAmount || detail.registration.totalPackagePrice)}</p></div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Discount</p><p className="mt-1 text-sm font-extrabold">{moneyTk(detail.financials?.discount || 0)}</p></div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Net Package</p><p className="mt-1 text-sm font-extrabold">{moneyTk(detail.financials?.netPackageAmount || detail.registration.totalPackagePrice)}</p></div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Paid / Due</p><p className="mt-1 text-sm font-extrabold">{moneyTk(detail.financials?.paidAmount || detail.registration.paidAmount)} / {moneyTk(detail.financials?.dueAmount || detail.registration.remainingAmount)}</p></div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Agent Commission</p><p className="mt-1 text-sm font-extrabold">{moneyTk(detail.financials?.agentCommission || 0)}</p></div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Vendor Costs</p><p className="mt-1 text-sm font-extrabold">{moneyTk(detail.financials?.vendorCosts || 0)}</p></div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Estimated Contribution</p><p className="mt-1 text-sm font-extrabold">{moneyTk(detail.financials?.estimatedContribution || 0)}</p></div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><p className="text-[10px] font-extrabold uppercase text-[#64748B]">Recognized Contribution</p><p className="mt-1 text-sm font-extrabold">{detail.financials?.actualRecognizedContribution == null ? "Not recognized" : moneyTk(detail.financials.actualRecognizedContribution)}</p><p className="text-[10px] uppercase text-[#64748B]">{detail.financials?.costCompleteness || "missing"}</p></div>
                <p className="sm:col-span-4 text-[11px] text-[#64748B]">Advance receipts stay as collections until the approved completion and settlement conditions are met. They are not treated as earned revenue here.</p>
              </div>
            ) : null}

            {detailTab === "Package Details" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs">
                  <p className="mb-2 text-[0.65rem] font-extrabold uppercase tracking-wider text-[#0284C7]">Season &amp; Package</p>
                  <dl className="grid grid-cols-[130px_1fr] gap-x-2 gap-y-1.5">
                    <dt className="text-[#64748B]">Season</dt><dd>{detail.registration.seasonId?.seasonCode || "—"} · {detail.registration.seasonId?.title || "—"}</dd>
                    <dt className="text-[#64748B]">Season Package</dt><dd>{detail.registration.seasonId?.packageName || "—"}</dd>
                    <dt className="text-[#64748B]">Season Quota</dt><dd>{typeof detail.registration.seasonId?.quota === "number" ? `Manual quota ${detail.registration.seasonId.quota}` : "Not Configured"}</dd>
                    <dt className="text-[#64748B]">Pilgrim Package</dt><dd>{detail.registration.packageName}</dd>
                    <dt className="text-[#64748B]">Agreed Price</dt><dd className="font-bold">{moneyTk(detail.registration.totalPackagePrice)}</dd>
                    <dt className="text-[#64748B]">Installments</dt><dd>{(detail.registration.installments || []).length}</dd>
                    <dt className="text-[#64748B]">Registration Status</dt><dd className="uppercase">{detail.registration.status}</dd>
                    <dt className="text-[#64748B]">Created</dt><dd>{detail.registration.createdAt ? fmtDate(detail.registration.createdAt) : "—"}</dd>
                  </dl>
                </div>
                <form onSubmit={saveEditInfo} className="rounded-xl border border-[#E2E8F0] bg-white p-3">
                  <p className="mb-2 flex items-center gap-1 text-[0.65rem] font-extrabold uppercase tracking-wider text-[#0284C7]"><Pencil className="h-3.5 w-3.5" /> Edit Registration</p>
                  <div className="space-y-2">
                    <Field label="Package Name"><input className="gp-input" value={editForm.packageName} onChange={(e) => setEditForm({ ...editForm, packageName: e.target.value })} disabled={!detail.canManage} /></Field>
                    <Field label="Group Name"><input className="gp-input" value={editForm.groupName} onChange={(e) => setEditForm({ ...editForm, groupName: e.target.value })} disabled={!detail.canManage} /></Field>
                    <Field label="Notes"><input className="gp-input" value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} disabled={!detail.canManage} /></Field>
                  </div>
                  <p className="mt-2 text-[10px] text-[#64748B]">Agreed price, posted payments and installment amounts are not editable here — use the existing adjustment workflow.</p>
                  {detail.canManage ? (
                    <div className="mt-2 flex justify-end">
                      <button type="submit" disabled={savingDetail} className="gp-btn gp-btn-primary text-xs"><Pencil className="h-3.5 w-3.5" /> {savingDetail ? "Saving..." : "Save Details"}</button>
                    </div>
                  ) : null}
                </form>
              </div>
            ) : null}

            {detailTab === "Activity" ? (
              detail.activity.length === 0 ? (
                <EmptyState title="No activity recorded" message="No audit entries exist for this Hajj registration yet." />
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
        )}
      </Modal>

      {/* Receive Installment modal */}
      <Modal open={Boolean(payReg)} title={payReg ? `Receive Installment — ${payReg.passengerId?.fullName || ""}` : "Receive Installment"} onClose={() => setPayReg(null)} compact>
        {payReg ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitPayment();
            }}
            className="space-y-3"
          >
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
              <div className="flex justify-between gap-2"><span className="text-[#64748B]">Pilgrim</span><b>{payReg.passengerId?.fullName || "—"}</b></div>
              <div className="mt-1 flex justify-between gap-2"><span className="text-[#64748B]">Invoice</span><b>{payReg.invoiceId?.invoiceNo || "—"}</b></div>
              <div className="mt-1 flex justify-between gap-2"><span className="text-[#64748B]">Package</span><b>{payReg.packageName}</b></div>
              <div className="mt-1 flex justify-between gap-2"><span className="text-[#64748B]">Current Outstanding</span><b className="text-rose-700">{moneyTk(payOutstanding)}</b></div>
            </div>
            <Field label="Payment Amount (BDT) *">
              <input type="number" min="0.01" step="0.01" required className="gp-input" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
            </Field>
            <PaymentAccountFields
              method={payForm.method}
              onMethodChange={(method) => setPayForm({ ...payForm, method, bankAccountId: "", transactionRef: "" })}
              bankAccountId={payForm.bankAccountId}
              onBankAccountId={(id) => setPayForm({ ...payForm, bankAccountId: id })}
              transactionRef={payForm.transactionRef}
              onTransactionRef={(v) => setPayForm({ ...payForm, transactionRef: v })}
              amount={Number(payForm.amount || 0)}
              direction="in"
              enabled={Boolean(payReg)}
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Payment Date"><input type="date" className="gp-input" value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} /></Field>
              <Field label="Projected Remaining"><input className="gp-input bg-[#F1F5F9]" readOnly value={moneyTk(Math.max(0, payOutstanding - Number(payForm.amount || 0)))} /></Field>
            </div>
            <Field label="Notes"><input className="gp-input" value={payForm.note} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} placeholder="Optional note" /></Field>
            <div className="flex justify-end gap-2">
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setPayReg(null)}>Cancel</button>
              <button type="submit" disabled={payBusy} className="gp-btn gp-btn-primary">{payBusy ? "Posting..." : "Receive Installment"}</button>
            </div>
            <p className="text-[11px] text-[#64748B]">Uses the existing Hajj payment service — one payment record updates the linked invoice and installment schedule together.</p>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
