"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  FilePlus2,
  GitBranch,
  History,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  XCircle,
} from "lucide-react";
import { AlertBanner, Field, PageHeader } from "@/components/ui";
import { fmtDate, moneyTk, newIdempotencyKey } from "@/components/travel/TravelUI";

type CostKey =
  | "airline"
  | "hotel"
  | "transportation"
  | "visa"
  | "medical"
  | "agentCommission"
  | "other";
type CostMap = Record<CostKey, number>;

const COST_FIELDS: Array<{ key: CostKey; label: string }> = [
  { key: "airline", label: "Airline / ticket" },
  { key: "hotel", label: "Hotel / accommodation" },
  { key: "transportation", label: "Transportation" },
  { key: "visa", label: "Visa / passport / stamping" },
  { key: "medical", label: "Medical" },
  { key: "agentCommission", label: "Agent commission" },
  { key: "other", label: "Other" },
];
const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  COST_FIELDS.map((field) => [field.key, field.label]),
);

const STATUS_OPTIONS = [
  { value: "draft", label: "Draft" },
  { value: "pending_approval", label: "Pending approval" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "superseded", label: "Superseded" },
];

const PROFIT_LABELS: Record<string, string> = {
  profit: "Profit",
  loss: "Loss",
  break_even: "Break-even",
};

const REVENUE_STATUS_LABELS: Record<string, string> = {
  recognized_on_issue: "Recognized on invoice issue",
  recognized_after_completion: "Recognized after confirmed completion",
  deferred_until_completion: "Deferred until confirmed completion",
  completion_confirmed_recognition_pending: "Completion confirmed — recognition pending",
  voided: "Voided invoice",
};

type ApprovalHistoryEntry = {
  action?: string;
  by?: string;
  byName?: string;
  at?: string;
  reference?: string;
  note?: string;
};

type Estimate = {
  _id: string;
  estimateNo?: string;
  title?: string;
  invoiceId?: string | null;
  passengerId?: string | null;
  agentId?: string | null;
  purposeCode?: string;
  serviceType?: string;
  packageId?: string | null;
  umrahGroupId?: string | null;
  version?: number;
  supersedes?: string | null;
  isCurrent?: boolean;
  status?: string;
  estimatedSellingPrice?: number;
  estimatedCosts?: Partial<CostMap>;
  totalEstimatedCost?: number;
  estimatedProfit?: number;
  estimatedMarginPct?: number | null;
  notes?: string;
  approvalReference?: string;
  submittedBy?: string;
  submittedAt?: string | null;
  approvedBy?: string;
  approvedAt?: string | null;
  rejectedBy?: string;
  rejectedAt?: string | null;
  rejectionReason?: string;
  approvalHistory?: ApprovalHistoryEntry[];
  createdAt?: string;
  updatedAt?: string;
};

type InvoiceSummary = {
  _id: string;
  invoiceNo?: string;
  invoiceDate?: string | null;
  passengerId?: string | null;
  passengerName?: string;
  passengerCode?: string;
  purposeCode?: string;
  purposeName?: string;
  agentId?: string | null;
  umrahGroupId?: string | null;
  groupCode?: string;
  groupName?: string;
  totalAmount?: number;
  actualSellingPrice?: number;
  recognizedRevenue?: number;
  isVoided?: boolean;
};

type Actuals = {
  invoiceId: string;
  invoiceNo?: string;
  invoiceDate?: string | null;
  isVoided?: boolean;
  passengerId?: string | null;
  passengerName?: string;
  passengerCode?: string;
  purposeCode?: string;
  purposeName?: string;
  groupId?: string | null;
  groupCode?: string;
  groupName?: string;
  invoiceTotalAmount?: number;
  actualSellingPrice?: number;
  netServiceValue?: number;
  recognizedRevenue?: number;
  revenueRecognitionMode?: string;
  revenueStatus?: string;
  revenueDeferred?: boolean;
  completion?: {
    status?: string;
    completionDate?: string | null;
    recognizedRevenue?: number;
    confirmedAt?: string | null;
  } | null;
  costs?: Partial<CostMap>;
  actualTotalCost?: number;
  actualProfit?: number;
  recognizedMarginPct?: number | null;
  projectedProfit?: number;
  projectedMarginPct?: number | null;
  costSources?: {
    directVendorBills?: { count?: number; amount?: number };
    sharedGroupCostAllocations?: { count?: number; amount?: number };
    commission?: { count?: number; amount?: number };
  };
  sources?: {
    vendorBills?: Array<{
      billNo?: string;
      serviceType?: string;
      description?: string;
      amount?: number;
      category?: string;
    }>;
    groupCosts?: Array<{
      costNo?: string;
      vendorBillNo?: string;
      serviceType?: string;
      description?: string;
      amount?: number;
      category?: string;
      allocationBasis?: string;
    }>;
    commissions?: Array<{
      commissionNo?: string;
      amount?: number;
      approvalStatus?: string;
      status?: string;
    }>;
  };
  warnings?: string[];
};

type Variance = {
  estimateId: string;
  estimateNo?: string;
  estimateStatus?: string;
  estimateVersion?: number;
  estimatedSellingPrice?: number;
  estimatedTotalCost?: number;
  estimatedProfit?: number;
  estimatedMarginPct?: number | null;
  actualSellingPrice?: number;
  recognizedRevenue?: number;
  actualTotalCost?: number;
  actualProfit?: number;
  projectedProfit?: number;
  recognizedMarginPct?: number | null;
  projectedMarginPct?: number | null;
  costVariance?: number;
  costVariancePct?: number | null;
  costVarianceStatus?: string;
  sellingPriceVariance?: number;
  projectedProfitVariance?: number;
  projectedProfitVarianceStatus?: string;
  realizedProfitVariance?: number;
  realizedProfitVarianceStatus?: string;
  marginVariancePct?: number | null;
};

type ProfitStatus = { realized?: string; projected?: string };

type Row = {
  rowType: "invoice" | "estimate";
  key: string;
  invoiceId?: string | null;
  invoice?: InvoiceSummary | null;
  estimate?: Estimate | null;
  currentEstimate?: Estimate | null;
  approvedEstimate?: Estimate | null;
  estimateId?: string;
  estimateLifecycle?: string;
  estimateState?: string;
  estimateStateLabel?: string;
  actuals?: Actuals | null;
  comparison?: Variance | null;
  estimated: boolean;
  currentEstimateCount?: number;
  approvedEstimateCount?: number;
  approvedEstimateAmbiguous?: boolean;
  profitStatus?: ProfitStatus | null;
};

type Coverage = {
  totalInvoices: number;
  invoicesWithCurrentEstimate: number;
  invoicesWithApprovedCurrentEstimate: number;
  invoicesWithPendingCurrentEstimate: number;
  invoicesWithDraftCurrentEstimate: number;
  invoicesWithRejectedCurrentEstimate: number;
  invoicesWithNoCurrentEstimate: number;
  invoicesWithNoApprovedCurrentEstimate: number;
  invoicesWithMultipleApprovedCurrent: number;
  currentEstimateCount: number;
  currentEstimateStatusCounts?: Record<string, number>;
  approvedSubset: {
    invoiceCount: number;
    estimatedSellingPrice: number;
    estimatedTotalCost: number;
    estimatedProfit: number;
    actualSellingPrice: number;
    recognizedRevenue: number;
    actualTotalCost: number;
    actualProfit: number;
    projectedProfit: number;
    costVariance: number;
    projectedProfitVariance: number;
    realizedProfitVariance: number;
    overEstimatedCostCount: number;
    underEstimatedCostCount: number;
    onTargetEstimatedCostCount: number;
    costVariancePct?: number | null;
    estimatedMarginPct?: number | null;
    projectedMarginPct?: number | null;
    recognizedMarginPct?: number | null;
  };
  allInvoicesActual: {
    invoiceCount: number;
    actualSellingPrice: number;
    recognizedRevenue: number;
    actualTotalCost: number;
    actualProfit: number;
    projectedProfit: number;
    deferredRevenueInvoiceCount: number;
    lossInvoiceCount: number;
    profitInvoiceCount: number;
    projectedMarginPct?: number | null;
    recognizedMarginPct?: number | null;
  };
};

type AggregateRow = {
  key: string;
  label: string;
  invoiceCount: number;
  estimatedInvoiceCount: number;
  estimatedSellingPrice: number;
  estimatedTotalCost: number;
  estimatedProfit: number;
  actualSellingPrice: number;
  recognizedRevenue: number;
  actualTotalCost: number;
  actualProfit: number;
  projectedProfit: number;
  estimatedActualSellingPrice: number;
  estimatedActualTotalCost: number;
  estimatedActualProfit: number;
  estimatedActualProjectedProfit: number;
  costVariance: number;
  projectedProfitVariance: number;
  realizedProfitVariance: number;
  estimatedMarginPct?: number | null;
  projectedMarginPct?: number | null;
  recognizedMarginPct?: number | null;
  costVariancePct?: number | null;
};

type AggregateDimension = "byPassenger" | "byGroup" | "byService" | "byMonth" | "byYear";

const AGGREGATE_LABELS: Record<AggregateDimension, string> = {
  byPassenger: "Passenger",
  byGroup: "Group",
  byService: "Service / purpose",
  byMonth: "Month",
  byYear: "Year",
};

type Aggregates = Record<AggregateDimension, AggregateRow[]>;

type ListResponse = {
  view: "invoices" | "estimates";
  data: Row[];
  history: Estimate[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  coverage: Coverage;
  aggregates: Aggregates;
  filters: Record<string, unknown>;
  capabilities?: { canManage?: boolean };
  assumptions?: Record<string, string>;
};

type DetailResponse = {
  data: Estimate;
  history: Estimate[];
  invoiceId?: string | null;
  invoice?: InvoiceSummary | null;
  actuals?: Actuals | null;
  currentEstimate?: Estimate | null;
  approvedEstimate?: Estimate | null;
  comparison?: Variance | null;
  estimated: boolean;
  comparisonEstimateId?: string | null;
  varianceStatus?: { cost?: string; projectedProfit?: string; realizedProfit?: string } | null;
  profitStatus?: ProfitStatus | null;
};

type InvoiceOption = {
  _id: string;
  invoiceNo?: string;
  passengerId?: string;
  purposeCode?: string;
  purposeName?: string;
  umrahGroupId?: string | null;
  totalAmount?: number;
};
type PassengerOption = { _id: string; fullName?: string; paxCode?: string; passportNumber?: string };
type PurposeOption = { _id?: string; code: string; name?: string };
type GroupOption = { _id: string; groupCode?: string; groupName?: string };
type PackageOption = { _id: string; packageCode?: string; name?: string };

type FormState = {
  title: string;
  invoiceId: string;
  passengerId: string;
  purposeCode: string;
  serviceType: string;
  packageId: string;
  umrahGroupId: string;
  estimatedSellingPrice: string;
  costs: Record<CostKey, string>;
  notes: string;
};

type FilterState = {
  view: "invoices" | "estimates";
  q: string;
  invoiceId: string;
  passengerId: string;
  purposeCode: string;
  serviceType: string;
  status: string;
  isCurrent: string;
  from: string;
  to: string;
};

type WorkbenchMode = "new" | "edit" | "revise" | "view";

function emptyCosts(): CostMap {
  return {
    airline: 0,
    hotel: 0,
    transportation: 0,
    visa: 0,
    medical: 0,
    agentCommission: 0,
    other: 0,
  };
}

function emptyForm(): FormState {
  return {
    title: "",
    invoiceId: "",
    passengerId: "",
    purposeCode: "",
    serviceType: "",
    packageId: "",
    umrahGroupId: "",
    estimatedSellingPrice: "",
    costs: {
      airline: "",
      hotel: "",
      transportation: "",
      visa: "",
      medical: "",
      agentCommission: "",
      other: "",
    },
    notes: "",
  };
}

function defaultFilters(): FilterState {
  return {
    view: "invoices",
    q: "",
    invoiceId: "",
    passengerId: "",
    purposeCode: "",
    serviceType: "",
    status: "",
    isCurrent: "true",
    from: "",
    to: "",
  };
}

function formFromEstimate(estimate: Estimate): FormState {
  const costs = {} as Record<CostKey, string>;
  for (const key of Object.keys(emptyCosts()) as CostKey[]) {
    costs[key] = String(Number(estimate.estimatedCosts?.[key] || 0));
  }
  return {
    title: estimate.title || "",
    invoiceId: estimate.invoiceId ? String(estimate.invoiceId) : "",
    passengerId: estimate.passengerId ? String(estimate.passengerId) : "",
    purposeCode: estimate.purposeCode || "",
    serviceType: estimate.serviceType || "",
    packageId: estimate.packageId ? String(estimate.packageId) : "",
    umrahGroupId: estimate.umrahGroupId ? String(estimate.umrahGroupId) : "",
    estimatedSellingPrice: String(Number(estimate.estimatedSellingPrice || 0)),
    costs,
    notes: estimate.notes || "",
  };
}

function fmtPct(value: unknown): string {
  if (value === null || value === undefined) return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return `${n.toFixed(2)}%`;
}

function statusLabel(value: unknown): string {
  return String(value || "").replace(/_/g, " ");
}

function moneyClass(value: unknown): string {
  const n = Number(value) || 0;
  if (n > 0.005) return "text-emerald-700";
  if (n < -0.005) return "text-rose-700";
  return "text-slate-600";
}

function varianceClass(value: unknown): string {
  const n = Number(value) || 0;
  if (n > 0.005) return "text-rose-700";
  if (n < -0.005) return "text-emerald-700";
  return "text-slate-600";
}

function StatusPill({ status }: { status: string }) {
  const tones: Record<string, string> = {
    approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
    pending_approval: "bg-amber-50 text-amber-800 border-amber-200",
    draft: "bg-slate-100 text-slate-600 border-slate-300",
    rejected: "bg-rose-50 text-rose-700 border-rose-200",
    superseded: "bg-violet-50 text-violet-700 border-violet-200",
    none: "bg-amber-50 text-amber-800 border-amber-200",
    profit: "bg-emerald-50 text-emerald-700 border-emerald-200",
    loss: "bg-rose-50 text-rose-700 border-rose-200",
    break_even: "bg-slate-100 text-slate-600 border-slate-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
        tones[status] || tones.draft
      }`}
    >
      {status === "none" ? "not estimated" : statusLabel(status)}
    </span>
  );
}

function StatCard({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: "default" | "amber" | "emerald" | "rose" | "violet" | "sky";
}) {
  const tones: Record<string, string> = {
    default: "border-slate-200 bg-white",
    amber: "border-amber-200 bg-amber-50",
    emerald: "border-emerald-200 bg-emerald-50",
    rose: "border-rose-200 bg-rose-50",
    violet: "border-violet-200 bg-violet-50",
    sky: "border-sky-200 bg-sky-50",
  };
  return (
    <div className={`rounded-xl border p-3 ${tones[tone] || tones.default}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-extrabold text-[#0F172A]">{value}</p>
      {sub ? <p className="mt-1 text-[11px] text-slate-500">{sub}</p> : null}
    </div>
  );
}

export default function CostEstimatesPage() {
  const [filterDraft, setFilterDraft] = useState<FilterState>(() => defaultFilters());
  const [applied, setApplied] = useState<FilterState>(() => defaultFilters());
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [invoiceOptions, setInvoiceOptions] = useState<InvoiceOption[]>([]);
  const [passengerOptions, setPassengerOptions] = useState<PassengerOption[]>([]);
  const [purposeOptions, setPurposeOptions] = useState<PurposeOption[]>([]);
  const [groupOptions, setGroupOptions] = useState<GroupOption[]>([]);
  const [packageOptions, setPackageOptions] = useState<PackageOption[]>([]);

  const [selectedEstimateId, setSelectedEstimateId] = useState("");
  const [selectedDetail, setSelectedDetail] = useState<DetailResponse | null>(null);
  const [mode, setMode] = useState<WorkbenchMode>("new");
  const [form, setForm] = useState<FormState>(() => emptyForm());
  const [reviseFromId, setReviseFromId] = useState("");
  const [formKey, setFormKey] = useState("");
  const [approvalReference, setApprovalReference] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [aggregateDimension, setAggregateDimension] = useState<AggregateDimension>("byPassenger");

  const canManage = data?.capabilities?.canManage === true;
  const editable = canManage && ["new", "edit", "revise"].includes(mode);

  useEffect(() => {
    let active = true;
    (async () => {
      const requests = [
        fetch("/api/travel/invoices?limit=100", { cache: "no-store" })
          .then((res) => (res.ok ? res.json() : null))
          .then((json) => {
            if (active && Array.isArray(json?.data)) setInvoiceOptions(json.data as InvoiceOption[]);
          }),
        fetch("/api/travel/passengers?limit=100", { cache: "no-store" })
          .then((res) => (res.ok ? res.json() : null))
          .then((json) => {
            if (active && Array.isArray(json?.data)) setPassengerOptions(json.data as PassengerOption[]);
          }),
        fetch("/api/travel/purposes?activeOnly=1", { cache: "no-store" })
          .then((res) => (res.ok ? res.json() : null))
          .then((json) => {
            if (active && Array.isArray(json?.data)) setPurposeOptions(json.data as PurposeOption[]);
          }),
        fetch("/api/travel/umrah/groups", { cache: "no-store" })
          .then((res) => (res.ok ? res.json() : null))
          .then((json) => {
            if (active && Array.isArray(json?.data)) setGroupOptions(json.data as GroupOption[]);
          }),
        fetch("/api/travel/packages", { cache: "no-store" })
          .then((res) => (res.ok ? res.json() : null))
          .then((json) => {
            if (active && Array.isArray(json?.data)) setPackageOptions(json.data as PackageOption[]);
          }),
      ];
      await Promise.allSettled(requests);
    })();
    return () => {
      active = false;
    };
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (applied.q.trim()) sp.set("q", applied.q.trim());
      if (applied.invoiceId) sp.set("invoiceId", applied.invoiceId);
      if (applied.passengerId) sp.set("passengerId", applied.passengerId);
      if (applied.purposeCode) sp.set("purposeCode", applied.purposeCode);
      if (applied.serviceType.trim()) sp.set("serviceType", applied.serviceType.trim());
      if (applied.from) sp.set("from", applied.from);
      if (applied.to) sp.set("to", applied.to);
      sp.set("limit", "100");
      if (applied.view === "invoices") {
        sp.set("includeUnestimated", "1");
        if (applied.status) sp.set("status", applied.status);
      } else {
        if (applied.status) sp.set("status", applied.status);
        if (!applied.status && applied.isCurrent !== "all") sp.set("isCurrent", applied.isCurrent);
        if (applied.status && applied.isCurrent === "false") sp.set("isCurrent", "false");
      }
      const res = await fetch(`/api/travel/cost-estimates?${sp.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message || json.error || "Could not load cost estimates.");
        return;
      }
      setData(json as ListResponse);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load cost estimates.");
    } finally {
      setLoading(false);
    }
  }, [applied]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadOverview();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadOverview]);

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    setApplied({ ...filterDraft });
    setMessage("");
    setError("");
  }

  function resetFilters() {
    const next = defaultFilters();
    setFilterDraft(next);
    setApplied(next);
    setMessage("");
    setError("");
  }

  function applyDetail(detail: DetailResponse) {
    setSelectedDetail(detail);
    setSelectedEstimateId(String(detail.data._id));
    setForm(formFromEstimate(detail.data));
    setMode(detail.data.status === "draft" ? "edit" : "view");
    setReviseFromId("");
    setFormKey("");
    setApprovalReference(detail.data.approvalReference || "");
    setRejectReason("");
  }

  async function fetchDetail(estimateId: string): Promise<DetailResponse> {
    const res = await fetch(`/api/travel/cost-estimates/${estimateId}`, { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message || json.error || "Could not load the estimate.");
    return json as DetailResponse;
  }

  async function openEstimate(estimateId: string) {
    if (!estimateId) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const detail = await fetchDetail(estimateId);
      applyDetail(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the estimate.");
    } finally {
      setBusy(false);
    }
  }

  function scrollToForm() {
    if (typeof document !== "undefined") {
      document.getElementById("estimate-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function startNew() {
    setSelectedEstimateId("");
    setSelectedDetail(null);
    setMode("new");
    setReviseFromId("");
    setForm(emptyForm());
    setFormKey(newIdempotencyKey("ce"));
    setApprovalReference("");
    setRejectReason("");
    setMessage("");
    setError("");
    scrollToForm();
  }

  function startNewForInvoice(row: Row) {
    const invoice = row.invoice;
    if (!invoice) return;
    setSelectedEstimateId("");
    setSelectedDetail(null);
    setMode("new");
    setReviseFromId("");
    setForm({
      ...emptyForm(),
      title: `${invoice.invoiceNo || "Invoice"} cost estimate`,
      invoiceId: invoice._id,
      passengerId: invoice.passengerId || "",
      purposeCode: invoice.purposeCode || "",
      serviceType: invoice.purposeCode || "",
      umrahGroupId: invoice.umrahGroupId || "",
    });
    setFormKey(newIdempotencyKey("ce"));
    setApprovalReference("");
    setRejectReason("");
    setMessage("New estimate draft prepared for the selected invoice. Enter the selling price and estimated costs, then save or submit.");
    setError("");
    scrollToForm();
  }

  function reviseCurrent() {
    if (!selectedDetail) return;
    setMode("revise");
    setReviseFromId(selectedEstimateId);
    setForm(formFromEstimate(selectedDetail.data));
    setFormKey(newIdempotencyKey("ce"));
    setMessage("Editing a new revision. Saving supersedes the previous version while preserving its history.");
    setError("");
    scrollToForm();
  }

  function formPayload(): Record<string, unknown> {
    const estimatedCosts = emptyCosts();
    for (const key of Object.keys(estimatedCosts) as CostKey[]) {
      estimatedCosts[key] = Number(form.costs[key] || 0);
    }
    return {
      title: form.title,
      invoiceId: form.invoiceId || null,
      passengerId: form.passengerId || null,
      purposeCode: form.purposeCode,
      serviceType: form.serviceType,
      packageId: form.packageId || null,
      umrahGroupId: form.umrahGroupId || null,
      estimatedSellingPrice: Number(form.estimatedSellingPrice || 0),
      estimatedCosts,
      notes: form.notes,
    };
  }

  async function persistForm(): Promise<string> {
    const payload = formPayload();
    if (mode === "edit" && selectedEstimateId) {
      const res = await fetch(`/api/travel/cost-estimates/${selectedEstimateId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not save the estimate draft.");
      return String(json.data?._id || selectedEstimateId);
    }
    if (mode === "new" || mode === "revise") {
      const key = formKey || newIdempotencyKey("ce");
      if (!formKey) setFormKey(key);
      const revisionSource = mode === "revise" ? reviseFromId || selectedEstimateId : "";
      if (mode === "revise" && !revisionSource) throw new Error("Select an estimate to revise first.");
      const res = await fetch("/api/travel/cost-estimates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          ...(revisionSource ? { reviseFromId: revisionSource } : {}),
          idempotencyKey: key,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not save the estimate.");
      return String(json.data?._id || "");
    }
    throw new Error("Select a draft estimate or start a new estimate.");
  }

  async function saveDraft() {
    if (!editable) return;
    const previousMode = mode;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const estimateId = await persistForm();
      if (!estimateId) throw new Error("The estimate was saved but no identifier was returned.");
      const detail = await fetchDetail(estimateId);
      applyDetail(detail);
      await loadOverview();
      setMessage(
        previousMode === "new"
          ? "Estimate draft created. Save, submit for independent approval, then obtain the checker's approval."
          : previousMode === "revise"
            ? "New revision saved as a draft. The previous version is now superseded but remains in history."
            : "Estimate draft saved.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the estimate draft.");
    } finally {
      setBusy(false);
    }
  }

  async function submitForm() {
    if (!editable) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const estimateId = await persistForm();
      if (!estimateId) throw new Error("The estimate was saved but no identifier was returned.");
      const res = await fetch(`/api/travel/cost-estimates/${estimateId}/submit`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not submit the estimate.");
      const detail = await fetchDetail(estimateId);
      applyDetail(detail);
      await loadOverview();
      setMessage("Estimate submitted for independent approval. A different authorized user must approve it.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit the estimate.");
      // The draft may have been saved even if submit failed; refresh the selected state.
      if (selectedEstimateId) {
        try {
          const detail = await fetchDetail(selectedEstimateId);
          applyDetail(detail);
        } catch {
          /* keep the original error visible */
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function approveCurrent(event?: FormEvent) {
    event?.preventDefault();
    if (!selectedDetail) return;
    if (!approvalReference.trim()) {
      setError("Approval reference is required for the checker's approval.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch(`/api/travel/cost-estimates/${selectedDetail.data._id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          approvalReference: approvalReference.trim(),
          note: "Approved from the estimated vs actual profitability screen.",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not approve the estimate.");
      const detail = await fetchDetail(selectedDetail.data._id);
      applyDetail(detail);
      await loadOverview();
      setMessage("Estimate approved. It is now the approved current baseline for variance reporting.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve the estimate.");
    } finally {
      setBusy(false);
    }
  }

  async function rejectCurrent() {
    if (!selectedDetail) return;
    if (!rejectReason.trim()) {
      setError("Enter a rejection reason before rejecting the estimate.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch(`/api/travel/cost-estimates/${selectedDetail.data._id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not reject the estimate.");
      const detail = await fetchDetail(selectedDetail.data._id);
      applyDetail(detail);
      await loadOverview();
      setMessage("Estimate rejected. It remains in history and can be revised into a new draft.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reject the estimate.");
    } finally {
      setBusy(false);
    }
  }

  const formTotals = useMemo(() => {
    const costs = emptyCosts();
    let total = 0;
    for (const key of Object.keys(costs) as CostKey[]) {
      const value = Number(form.costs[key] || 0);
      costs[key] = Number.isFinite(value) ? value : 0;
      total += costs[key];
    }
    const selling = Number(form.estimatedSellingPrice || 0);
    const profit = selling - total;
    return {
      total,
      selling: Number.isFinite(selling) ? selling : 0,
      profit,
      margin: selling > 0 ? (profit / selling) * 100 : null,
    };
  }, [form]);

  const selectedComparison = selectedDetail?.comparison || null;
  const selectedActuals = selectedDetail?.actuals || null;
  const selectedApproved = selectedDetail?.approvedEstimate || null;
  const selectedEstimate = selectedDetail?.data || null;
  const aggregateRows = data ? data.aggregates?.[aggregateDimension] || [] : [];

  return (
    <div className="gp-desk">
      <PageHeader
        kicker="Shukran Air International · Accounting"
        title="Estimated vs Actual Profitability"
        subtitle="Invoice-level estimated cost baselines compared with database-derived actual costs, recognized revenue, deferred revenue and margin. Only approved current estimates create variance."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/travel/accounting-controls" className="gp-btn gp-btn-ghost">
              <ArrowLeft className="h-4 w-4" /> Controls
            </Link>
            <button type="button" className="gp-btn gp-btn-ghost" disabled={loading} onClick={() => void loadOverview()}>
              <RefreshCw className="h-4 w-4" /> Refresh
            </button>
          </div>
        }
      />
      {error ? <AlertBanner tone="error" message={error} /> : null}
      {message ? <AlertBanner tone="success" message={message} /> : null}

      {!data && loading ? (
        <div className="dash-panel p-4 text-xs text-slate-500">Loading profitability data…</div>
      ) : null}

      {data ? (
        <>
          <section className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="No current estimate"
              value={data.coverage.invoicesWithNoCurrentEstimate}
              sub={`${data.coverage.totalInvoices} invoice${data.coverage.totalInvoices === 1 ? "" : "s"} in scope`}
              tone="amber"
            />
            <StatCard
              label="Approved current"
              value={data.coverage.invoicesWithApprovedCurrentEstimate}
              sub={`${data.coverage.approvedSubset.invoiceCount} invoice${data.coverage.approvedSubset.invoiceCount === 1 ? "" : "s"} carry approved variance`}
              tone="emerald"
            />
            <StatCard
              label="Pending approval"
              value={data.coverage.invoicesWithPendingCurrentEstimate}
              sub="Awaiting an independent checker"
              tone="amber"
            />
            <StatCard
              label="Cost variance"
              value={moneyTk(data.coverage.approvedSubset.costVariance)}
              sub={`${data.coverage.approvedSubset.overEstimatedCostCount} over estimate · ${data.coverage.approvedSubset.underEstimatedCostCount} under estimate · ${data.coverage.approvedSubset.onTargetEstimatedCostCount} on target`}
              tone={data.coverage.approvedSubset.costVariance > 0.01 ? "rose" : "emerald"}
            />
          </section>

          <section className="dash-panel mb-4 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-[#0F172A]">Profitability Snapshot</h2>
                <p className="text-xs text-[#64748B]">
                  Actuals are read from invoices, vendor bills, group-cost allocations, commissions and completion records. Tax is excluded from recognized revenue.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px]">
                <span className="rounded-lg border border-slate-200 bg-white px-3 py-1.5">
                  Deferred revenue invoices <b className="ml-1">{data.coverage.allInvoicesActual.deferredRevenueInvoiceCount}</b>
                </span>
                <span className="rounded-lg border border-slate-200 bg-white px-3 py-1.5">
                  Recognized losses <b className="ml-1">{data.coverage.allInvoicesActual.lossInvoiceCount}</b>
                </span>
                <span className="rounded-lg border border-slate-200 bg-white px-3 py-1.5">
                  Recognized profits <b className="ml-1">{data.coverage.allInvoicesActual.profitInvoiceCount}</b>
                </span>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">Actual selling price <b className="ml-1 gp-money">{moneyTk(data.coverage.allInvoicesActual.actualSellingPrice)}</b></span>
              <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">Recognized revenue <b className="ml-1 gp-money">{moneyTk(data.coverage.allInvoicesActual.recognizedRevenue)}</b></span>
              <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">Actual total cost <b className="ml-1 gp-money">{moneyTk(data.coverage.allInvoicesActual.actualTotalCost)}</b></span>
              <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">Recognized profit <b className={`ml-1 gp-money ${moneyClass(data.coverage.allInvoicesActual.actualProfit)}`}>{moneyTk(data.coverage.allInvoicesActual.actualProfit)}</b></span>
              <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">Projected profit (selling price) <b className={`ml-1 gp-money ${moneyClass(data.coverage.allInvoicesActual.projectedProfit)}`}>{moneyTk(data.coverage.allInvoicesActual.projectedProfit)}</b></span>
              <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">Approved estimated cost <b className="ml-1 gp-money">{moneyTk(data.coverage.approvedSubset.estimatedTotalCost)}</b></span>
              <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">Approved estimated profit <b className={`ml-1 gp-money ${moneyClass(data.coverage.approvedSubset.estimatedProfit)}`}>{moneyTk(data.coverage.approvedSubset.estimatedProfit)}</b></span>
            </div>
          </section>

          <form onSubmit={applyFilters} className="dash-panel mb-4 p-4">
            <h2 className="mb-3 text-sm font-extrabold text-[#0F172A]">Filters & Search</h2>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="View">
                <select
                  className="gp-input"
                  value={filterDraft.view}
                  onChange={(event) => {
                    const view = event.target.value as "invoices" | "estimates";
                    setFilterDraft((current) => ({
                      ...current,
                      view,
                      status: current.status === "none" ? "" : current.status,
                    }));
                  }}
                >
                  <option value="invoices">Invoice coverage</option>
                  <option value="estimates">Estimate register</option>
                </select>
              </Field>
              <Field label="Search">
                <input
                  className="gp-input min-w-[190px]"
                  value={filterDraft.q}
                  onChange={(event) => setFilterDraft((current) => ({ ...current, q: event.target.value }))}
                  placeholder="Invoice, estimate, passenger"
                />
              </Field>
              <Field label="Invoice">
                <select
                  className="gp-input max-w-[220px]"
                  value={filterDraft.invoiceId}
                  onChange={(event) => setFilterDraft((current) => ({ ...current, invoiceId: event.target.value }))}
                >
                  <option value="">All invoices</option>
                  {invoiceOptions.map((invoice) => (
                    <option key={invoice._id} value={invoice._id}>
                      {invoice.invoiceNo || invoice._id}
                      {invoice.passengerId ? ` · ${invoice.purposeName || invoice.purposeCode || ""}` : ""}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Passenger">
                <select
                  className="gp-input max-w-[220px]"
                  value={filterDraft.passengerId}
                  onChange={(event) => setFilterDraft((current) => ({ ...current, passengerId: event.target.value }))}
                >
                  <option value="">All passengers</option>
                  {passengerOptions.map((passenger) => (
                    <option key={passenger._id} value={passenger._id}>
                      {passenger.fullName || passenger._id}
                      {passenger.paxCode ? ` (${passenger.paxCode})` : ""}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Service / purpose">
                <select
                  className="gp-input max-w-[190px]"
                  value={filterDraft.purposeCode}
                  onChange={(event) => setFilterDraft((current) => ({ ...current, purposeCode: event.target.value }))}
                >
                  <option value="">All services</option>
                  {purposeOptions.map((purpose) => (
                    <option key={purpose.code} value={purpose.code}>
                      {purpose.name || purpose.code}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Service type">
                <input
                  className="gp-input w-36"
                  value={filterDraft.serviceType}
                  onChange={(event) => setFilterDraft((current) => ({ ...current, serviceType: event.target.value }))}
                  placeholder="e.g. umrah"
                />
              </Field>
              <Field label="Status">
                <select
                  className="gp-input"
                  value={filterDraft.status}
                  onChange={(event) => setFilterDraft((current) => ({ ...current, status: event.target.value }))}
                >
                  <option value="">All statuses</option>
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                  {filterDraft.view === "invoices" ? (
                    <option value="none">No current estimate</option>
                  ) : null}
                </select>
              </Field>
              {filterDraft.view === "estimates" ? (
                <Field label="Versions">
                  <select
                    className="gp-input"
                    value={filterDraft.isCurrent}
                    onChange={(event) => setFilterDraft((current) => ({ ...current, isCurrent: event.target.value }))}
                  >
                    <option value="true">Current only</option>
                    <option value="all">Current + history</option>
                    <option value="false">History only</option>
                  </select>
                </Field>
              ) : null}
              <Field label={filterDraft.view === "invoices" ? "Invoice date from" : "Estimate created from"}>
                <input
                  type="date"
                  className="gp-input"
                  value={filterDraft.from}
                  onChange={(event) => setFilterDraft((current) => ({ ...current, from: event.target.value }))}
                />
              </Field>
              <Field label="To">
                <input
                  type="date"
                  className="gp-input"
                  value={filterDraft.to}
                  onChange={(event) => setFilterDraft((current) => ({ ...current, to: event.target.value }))}
                />
              </Field>
              <button type="submit" className="gp-btn gp-btn-primary" disabled={loading}>
                <Search className="h-4 w-4" /> Apply
              </button>
              <button type="button" className="gp-btn gp-btn-ghost" disabled={loading} onClick={resetFilters}>
                <RotateCcw className="h-4 w-4" /> Reset
              </button>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              {data.view === "invoices"
                ? "Invoice coverage lists every non-voided invoice in the filter scope. Estimates are attached when present; rows without an approved current estimate show “Not estimated” in baseline columns and still show actual values."
                : "Estimate register lists estimates (current versions by default) and their version history. Only an approved current estimate creates variance against actuals."}
            </p>
          </form>

          <section className="dash-panel mb-4 p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-[#0F172A]">Profitability Aggregates</h2>
                <p className="text-xs text-[#64748B]">
                  Invoice-centric aggregates from the invoices in scope. Estimated columns use only approved current estimates; actual columns use every invoice in scope.
                </p>
              </div>
              <Field label="Group by">
                <select
                  className="gp-input"
                  value={aggregateDimension}
                  onChange={(event) => setAggregateDimension(event.target.value as AggregateDimension)}
                >
                  {(Object.keys(AGGREGATE_LABELS) as AggregateDimension[]).map((dimension) => (
                    <option key={dimension} value={dimension}>
                      {AGGREGATE_LABELS[dimension]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="gp-table min-w-[1180px]">
                <thead>
                  <tr>
                    <th>{AGGREGATE_LABELS[aggregateDimension]}</th>
                    <th className="text-right">Invoices</th>
                    <th className="text-right">Approved</th>
                    <th className="text-right">Est. cost (approved)</th>
                    <th className="text-right">Actual cost (all)</th>
                    <th className="text-right">Cost variance (approved)</th>
                    <th className="text-right">Est. profit (approved)</th>
                    <th className="text-right">Projected profit (all)</th>
                    <th className="text-right">Recognized profit (all)</th>
                    <th className="text-right">Projected margin</th>
                    <th className="text-right">Recognized margin</th>
                  </tr>
                </thead>
                <tbody>
                  {aggregateRows.length ? (
                    aggregateRows.map((row) => (
                      <tr key={row.key}>
                        <td className="font-semibold text-[#0F172A]">{row.label}</td>
                        <td className="text-right">{row.invoiceCount}</td>
                        <td className="text-right">{row.estimatedInvoiceCount}</td>
                        <td className="gp-money text-right">{moneyTk(row.estimatedTotalCost)}</td>
                        <td className="gp-money text-right">{moneyTk(row.actualTotalCost)}</td>
                        <td className={`gp-money text-right font-semibold ${varianceClass(row.costVariance)}`}>{moneyTk(row.costVariance)}</td>
                        <td className={`gp-money text-right ${moneyClass(row.estimatedProfit)}`}>{moneyTk(row.estimatedProfit)}</td>
                        <td className={`gp-money text-right ${moneyClass(row.projectedProfit)}`}>{moneyTk(row.projectedProfit)}</td>
                        <td className={`gp-money text-right ${moneyClass(row.actualProfit)}`}>{moneyTk(row.actualProfit)}</td>
                        <td className="text-right">{fmtPct(row.projectedMarginPct)}</td>
                        <td className="text-right">{fmtPct(row.recognizedMarginPct)}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={11} className="text-center text-xs text-slate-500">
                        No invoices in the current scope.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="dash-panel mb-4 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-[#0F172A]">
                  {data.view === "invoices" ? "Invoice Coverage & Actuals" : "Estimate Register & Variance"}
                </h2>
                <p className="text-xs text-[#64748B]">
                  Showing {data.data.length} of {data.pagination.total} row{data.pagination.total === 1 ? "" : "s"} (page {data.pagination.page} of {data.pagination.totalPages}). Rows show “Not estimated” until an approved current estimate exists.
                </p>
              </div>
              {canManage ? (
                <button type="button" className="gp-btn gp-btn-ghost" onClick={startNew}>
                  <FilePlus2 className="h-4 w-4" /> New Estimate
                </button>
              ) : (
                <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600">View-only access</span>
              )}
            </div>
            <div className="mt-3 overflow-x-auto">
              {data.view === "invoices" ? (
                <table className="gp-table min-w-[1500px]">
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th>Passenger / group</th>
                      <th>Service</th>
                      <th>Estimate state</th>
                      <th className="text-right">Est. selling</th>
                      <th className="text-right">Est. cost</th>
                      <th className="text-right">Actual cost</th>
                      <th className="text-right">Cost variance</th>
                      <th className="text-right">Actual selling</th>
                      <th className="text-right">Recognized revenue</th>
                      <th className="text-right">Recognized profit</th>
                      <th className="text-right">Projected profit</th>
                      <th>Profit status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.data.length ? (
                      data.data.map((row) => {
                        const invoice = row.invoice;
                        const actuals = row.actuals;
                        const approved = row.approvedEstimate;
                        const comparison = row.comparison;
                        const tuple = [row.currentEstimate?._id, row.approvedEstimate?._id].filter(Boolean);
                        const isSelected = selectedEstimateId ? tuple.includes(selectedEstimateId) : false;
                        return (
                          <tr key={row.key} className={isSelected ? "bg-sky-50" : ""}>
                            <td>
                              <div className="font-mono text-xs font-bold">{invoice?.invoiceNo || "—"}</div>
                              <div className="text-[11px] text-slate-500">{fmtDate(invoice?.invoiceDate)}</div>
                              {invoice?.isVoided ? <div className="text-[10px] font-semibold text-rose-700">voided</div> : null}
                            </td>
                            <td>
                              <div className="text-xs font-semibold">{invoice?.passengerName || "—"}</div>
                              <div className="text-[11px] text-slate-500">
                                {invoice?.passengerCode || ""}
                                {invoice?.groupName || invoice?.groupCode ? ` · ${invoice.groupName || invoice.groupCode}` : ""}
                              </div>
                            </td>
                            <td>
                              <div className="text-xs">{invoice?.purposeName || invoice?.purposeCode || "—"}</div>
                              <div className="text-[11px] text-slate-500">{row.currentEstimate?.serviceType || ""}</div>
                            </td>
                            <td>
                              <StatusPill status={row.estimateState || "none"} />
                              {row.currentEstimate?.version ? <div className="mt-1 text-[10px] text-slate-500">v{row.currentEstimate.version}</div> : null}
                              {row.approvedEstimateAmbiguous ? <div className="mt-1 text-[10px] font-semibold text-amber-700">multiple approved current estimates</div> : null}
                            </td>
                            <td className="text-right">
                              {approved ? <span className="gp-money">{moneyTk(approved.estimatedSellingPrice)}</span> : <span className="text-[11px] italic text-slate-400">Not estimated</span>}
                            </td>
                            <td className="text-right">
                              {approved ? <span className="gp-money">{moneyTk(approved.totalEstimatedCost)}</span> : <span className="text-[11px] italic text-slate-400">Not estimated</span>}
                            </td>
                            <td className="gp-money text-right">{moneyTk(actuals?.actualTotalCost)}</td>
                            <td className={`gp-money text-right font-semibold ${comparison ? varianceClass(comparison.costVariance) : ""}`}>
                              {comparison ? (
                                <span title={comparison.costVarianceStatus === "over" ? "Over estimate" : comparison.costVarianceStatus === "under" ? "Under estimate" : "On target"}>
                                  {moneyTk(comparison.costVariance)}
                                </span>
                              ) : (
                                <span className="text-[11px] font-normal italic text-slate-400">Not estimated</span>
                              )}
                            </td>
                            <td className="gp-money text-right">{moneyTk(actuals?.actualSellingPrice)}</td>
                            <td className="gp-money text-right">{moneyTk(actuals?.recognizedRevenue)}</td>
                            <td className={`gp-money text-right ${moneyClass(actuals?.actualProfit)}`}>{moneyTk(actuals?.actualProfit)}</td>
                            <td className={`gp-money text-right ${moneyClass(actuals?.projectedProfit)}`}>{moneyTk(actuals?.projectedProfit)}</td>
                            <td className="text-[11px]">
                              {actuals ? (
                                <div className="space-y-1">
                                  <div>
                                    <span className="text-slate-500">Recognized: </span>
                                    <span className={`font-semibold ${moneyClass(actuals.actualProfit)}`}>
                                      {PROFIT_LABELS[row.profitStatus?.realized || "break_even"] || "—"}
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-slate-500">Projected: </span>
                                    <span className={`font-semibold ${moneyClass(actuals.projectedProfit)}`}>
                                      {PROFIT_LABELS[row.profitStatus?.projected || "break_even"] || "—"}
                                    </span>
                                  </div>
                                  {actuals.revenueDeferred ? <div className="font-semibold text-amber-700">Revenue deferred</div> : null}
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="text-right">
                              {row.currentEstimate ? (
                                <button
                                  type="button"
                                  className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                                  disabled={busy}
                                  onClick={() => void openEstimate(String(row.currentEstimate?._id || ""))}
                                >
                                  Open
                                </button>
                              ) : canManage ? (
                                <button
                                  type="button"
                                  className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                                  disabled={busy}
                                  onClick={() => startNewForInvoice(row)}
                                >
                                  Create estimate
                                </button>
                              ) : (
                                <span className="text-[11px] text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={14} className="text-center text-xs text-slate-500">
                          No invoices match the current filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="gp-table min-w-[1350px]">
                  <thead>
                    <tr>
                      <th>Estimate</th>
                      <th>Invoice / passenger</th>
                      <th>Service</th>
                      <th className="text-right">Est. selling</th>
                      <th className="text-right">Est. cost</th>
                      <th className="text-right">Est. profit</th>
                      <th className="text-right">Actual cost</th>
                      <th className="text-right">Cost variance</th>
                      <th className="text-right">Recognized revenue</th>
                      <th className="text-right">Recognized profit</th>
                      <th className="text-right">Projected profit</th>
                      <th className="text-right">Projected margin</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.data.length ? (
                      data.data.map((row) => {
                        const estimate = row.estimate;
                        const actuals = row.actuals;
                        const comparison = row.comparison;
                        const isSelected = selectedEstimateId === String(row.estimateId || "");
                        return (
                          <tr key={row.key} className={isSelected ? "bg-sky-50" : ""}>
                            <td>
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="font-mono text-xs font-bold">{estimate?.estimateNo || "—"}</span>
                                <StatusPill status={String(estimate?.status || "draft")} />
                                {estimate?.isCurrent === false ? <span className="text-[10px] text-slate-500">history</span> : null}
                              </div>
                              <div className="text-xs">{estimate?.title || "—"}</div>
                              <div className="text-[10px] text-slate-500">v{estimate?.version || 1}</div>
                            </td>
                            <td>
                              <div className="font-mono text-[11px] font-semibold">{row.invoice?.invoiceNo || "No linked invoice"}</div>
                              <div className="text-[11px] text-slate-500">{row.invoice?.passengerName || ""}</div>
                            </td>
                            <td>
                              <div className="text-xs">{estimate?.serviceType || estimate?.purposeCode || "—"}</div>
                              <div className="text-[11px] text-slate-500">{row.invoice?.purposeName || ""}</div>
                            </td>
                            <td className="gp-money text-right">{moneyTk(estimate?.estimatedSellingPrice)}</td>
                            <td className="gp-money text-right">{moneyTk(estimate?.totalEstimatedCost)}</td>
                            <td className="text-right">
                              <div className={`gp-money ${moneyClass(estimate?.estimatedProfit)}`}>{moneyTk(estimate?.estimatedProfit)}</div>
                              <div className="text-[10px] text-slate-500">{fmtPct(estimate?.estimatedMarginPct)}</div>
                            </td>
                            <td className="gp-money text-right">{moneyTk(actuals?.actualTotalCost)}</td>
                            <td className={`gp-money text-right font-semibold ${comparison ? varianceClass(comparison.costVariance) : ""}`}>
                              {comparison ? (
                                moneyTk(comparison.costVariance)
                              ) : (
                                <span className="text-[11px] font-normal italic text-slate-400">
                                  {row.invoiceId ? (row.estimated ? "—" : "Not estimated") : "No invoice"}
                                </span>
                              )}
                            </td>
                            <td className="gp-money text-right">{moneyTk(actuals?.recognizedRevenue)}</td>
                            <td className={`gp-money text-right ${moneyClass(actuals?.actualProfit)}`}>
                              {actuals ? moneyTk(actuals.actualProfit) : <span className="text-[11px] italic text-slate-400">—</span>}
                            </td>
                            <td className={`gp-money text-right ${moneyClass(actuals?.projectedProfit)}`}>{moneyTk(actuals?.projectedProfit)}</td>
                            <td className="text-right">{fmtPct(actuals?.projectedMarginPct)}</td>
                            <td className="text-right">
                              <button
                                type="button"
                                className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                                disabled={busy}
                                onClick={() => void openEstimate(String(row.estimateId || ""))}
                              >
                                Open
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={13} className="text-center text-xs text-slate-500">
                          No estimates match the current filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          <div className="grid gap-4 xl:grid-cols-[1.05fr_0.95fr]">
            <section id="estimate-form" className="dash-panel space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-[#0F172A]">
                    {mode === "new"
                      ? "New Estimate Draft"
                      : mode === "revise"
                        ? "New Revision Draft"
                        : mode === "edit"
                          ? `Edit Draft ${selectedEstimate?.estimateNo || ""}`
                          : `Estimate ${selectedEstimate?.estimateNo || ""}`}
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    {mode === "view"
                      ? "Read-only view. Use “Revise as New Version” to supersede this version with a fresh draft."
                      : mode === "revise"
                        ? "Saving creates a new version, marks the previous version superseded and preserves every old version in history."
                        : "Amounts are rounded to two decimals. Submit requires a positive selling price and at least one positive estimated cost."}
                  </p>
                </div>
                {canManage ? (
                  <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-sky-700">
                    {mode === "new" ? "new" : mode === "revise" ? "revision" : mode === "edit" ? "draft" : statusLabel(selectedEstimate?.status || "history")}
                  </span>
                ) : null}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Title *">
                  <input
                    className="gp-input"
                    value={form.title}
                    disabled={!editable}
                    maxLength={240}
                    onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                    placeholder="e.g. Umrah package estimate for invoice SHU-INV-0001"
                  />
                </Field>
                <Field label="Invoice">
                  <select
                    className="gp-input"
                    value={form.invoiceId}
                    disabled={!editable}
                    onChange={(event) => {
                      const invoiceId = event.target.value;
                      const invoice = invoiceOptions.find((option) => option._id === invoiceId);
                      setForm((current) => ({
                        ...current,
                        invoiceId,
                        passengerId: invoice?.passengerId || current.passengerId,
                        purposeCode: invoice?.purposeCode || current.purposeCode,
                        serviceType: invoice?.purposeCode || current.serviceType,
                        umrahGroupId: invoice?.umrahGroupId ? String(invoice.umrahGroupId) : current.umrahGroupId,
                      }));
                    }}
                  >
                    <option value="">No linked invoice (prospective estimate)</option>
                    {form.invoiceId && !invoiceOptions.some((option) => option._id === form.invoiceId) ? (
                      <option value={form.invoiceId}>Current invoice</option>
                    ) : null}
                    {invoiceOptions.map((invoice) => (
                      <option key={invoice._id} value={invoice._id}>
                        {invoice.invoiceNo || invoice._id}
                        {invoice.passengerId ? ` · ${invoice.purposeName || invoice.purposeCode || ""}` : ""}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Passenger">
                  <select
                    className="gp-input"
                    value={form.passengerId}
                    disabled={!editable}
                    onChange={(event) => setForm((current) => ({ ...current, passengerId: event.target.value }))}
                  >
                    <option value="">No linked passenger</option>
                    {form.passengerId && !passengerOptions.some((option) => option._id === form.passengerId) ? (
                      <option value={form.passengerId}>Current passenger</option>
                    ) : null}
                    {passengerOptions.map((passenger) => (
                      <option key={passenger._id} value={passenger._id}>
                        {passenger.fullName || passenger._id}
                        {passenger.paxCode ? ` (${passenger.paxCode})` : ""}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Purpose / service">
                  <select
                    className="gp-input"
                    value={form.purposeCode}
                    disabled={!editable}
                    onChange={(event) => setForm((current) => ({ ...current, purposeCode: event.target.value }))}
                  >
                    <option value="">No purpose code</option>
                    {form.purposeCode && !purposeOptions.some((option) => option.code === form.purposeCode) ? (
                      <option value={form.purposeCode}>{form.purposeCode}</option>
                    ) : null}
                    {purposeOptions.map((purpose) => (
                      <option key={purpose.code} value={purpose.code}>
                        {purpose.name || purpose.code}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Service type">
                  <input
                    className="gp-input"
                    value={form.serviceType}
                    disabled={!editable}
                    onChange={(event) => setForm((current) => ({ ...current, serviceType: event.target.value }))}
                    placeholder="e.g. umrah, hajj, air_ticket"
                  />
                </Field>
                <Field label="Package reference (optional)">
                  <select
                    className="gp-input"
                    value={form.packageId}
                    disabled={!editable}
                    onChange={(event) => setForm((current) => ({ ...current, packageId: event.target.value }))}
                  >
                    <option value="">No package</option>
                    {form.packageId && !packageOptions.some((option) => option._id === form.packageId) ? (
                      <option value={form.packageId}>Current package</option>
                    ) : null}
                    {packageOptions.map((pkg) => (
                      <option key={pkg._id} value={pkg._id}>
                        {pkg.packageCode ? `${pkg.packageCode} · ` : ""}
                        {pkg.name || pkg._id}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Umrah group reference (optional)">
                  <select
                    className="gp-input"
                    value={form.umrahGroupId}
                    disabled={!editable}
                    onChange={(event) => setForm((current) => ({ ...current, umrahGroupId: event.target.value }))}
                  >
                    <option value="">No group</option>
                    {form.umrahGroupId && !groupOptions.some((option) => option._id === form.umrahGroupId) ? (
                      <option value={form.umrahGroupId}>Current group</option>
                    ) : null}
                    {groupOptions.map((group) => (
                      <option key={group._id} value={group._id}>
                        {group.groupCode ? `${group.groupCode} · ` : ""}
                        {group.groupName || group._id}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Estimated selling price (BDT) *">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="gp-input text-right"
                    value={form.estimatedSellingPrice}
                    disabled={!editable}
                    onChange={(event) => setForm((current) => ({ ...current, estimatedSellingPrice: event.target.value }))}
                  />
                </Field>
              </div>

              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">Estimated cost buckets</p>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {COST_FIELDS.map((field) => (
                    <Field key={field.key} label={field.label}>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="gp-input text-right"
                        value={form.costs[field.key]}
                        disabled={!editable}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            costs: {
                              ...current.costs,
                              [field.key]: event.target.value,
                            },
                          }))
                        }
                      />
                    </Field>
                  ))}
                </div>
              </div>

              <Field label="Notes">
                <textarea
                  className="gp-input min-h-[70px]"
                  value={form.notes}
                  disabled={!editable}
                  onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
                  placeholder="Assumptions, supplier quotes, scope exclusions or approval context."
                />
              </Field>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                <span>Total estimated cost <b>{moneyTk(formTotals.total)}</b></span>
                <span>Estimated profit <b className={moneyClass(formTotals.profit)}>{moneyTk(formTotals.profit)}</b></span>
                <span>Estimated margin <b>{formTotals.margin === null ? "—" : `${formTotals.margin.toFixed(2)}%`}</b></span>
              </div>

              <div className="flex flex-wrap gap-2">
                {canManage ? (
                  <button type="button" className="gp-btn gp-btn-ghost" disabled={busy} onClick={startNew}>
                    <FilePlus2 className="h-4 w-4" /> New Estimate
                  </button>
                ) : null}
                {editable ? (
                  <>
                    <button type="button" className="gp-btn gp-btn-ghost" disabled={busy} onClick={() => void saveDraft()}>
                      <Save className="h-4 w-4" /> {mode === "new" ? "Create Draft" : mode === "revise" ? "Save Revision Draft" : "Save Draft"}
                    </button>
                    <button type="button" className="gp-btn gp-btn-primary" disabled={busy} onClick={() => void submitForm()}>
                      <Send className="h-4 w-4" /> Save &amp; Submit for Approval
                    </button>
                  </>
                ) : null}
                {canManage && mode === "view" && selectedDetail ? (
                  <button type="button" className="gp-btn gp-btn-primary" disabled={busy} onClick={reviseCurrent}>
                    <GitBranch className="h-4 w-4" /> Revise as New Version
                  </button>
                ) : null}
              </div>
              {mode === "revise" && reviseFromId ? (
                <p className="text-[11px] font-semibold text-amber-700">
                  Revision source: {selectedDetail?.data?.estimateNo || reviseFromId} (version {selectedDetail?.data?.version || "—"}). Saving will supersede it.
                </p>
              ) : null}
              {!canManage ? (
                <p className="text-[11px] text-slate-500">
                  Your role has read access to profitability. A finance manager, accountant or admin can create, submit, approve or reject estimates.
                </p>
              ) : null}
            </section>

            <section className="dash-panel space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-[#0F172A]">Selected Estimate, Actuals & History</h2>
                  <p className="text-xs text-[#64748B]">Actuals are database-derived. Only an approved current estimate produces estimated vs actual variance.</p>
                </div>
                {selectedEstimate ? <StatusPill status={String(selectedEstimate.status || "draft")} /> : null}
              </div>

              {!selectedDetail || !selectedEstimate ? (
                <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-500">
                  Select an estimate row and choose <b>Open</b>, or choose <b>New Estimate</b>, to create a draft. In invoice view, an invoice without a current estimate offers <b>Create estimate</b>.
                </p>
              ) : (
                <>
                  <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <span><b>Estimate:</b> {selectedEstimate.estimateNo || selectedEstimate._id}</span>
                      <span><b>Version:</b> v{selectedEstimate.version || 1} {selectedEstimate.isCurrent === false ? "(history)" : "(current)"}</span>
                      <span><b>Title:</b> {selectedEstimate.title || "—"}</span>
                      <span><b>Service:</b> {selectedEstimate.serviceType || selectedEstimate.purposeCode || "—"}</span>
                      <span><b>Submitted:</b> {selectedEstimate.submittedAt ? fmtDate(selectedEstimate.submittedAt) : "—"}</span>
                      <span><b>Approved:</b> {selectedEstimate.approvedAt ? fmtDate(selectedEstimate.approvedAt) : "—"}</span>
                      <span><b>Approval reference:</b> {selectedEstimate.approvalReference || "—"}</span>
                      <span><b>Estimate draft created:</b> {fmtDate(selectedEstimate.createdAt)}</span>
                    </div>
                    {selectedEstimate.notes ? <p className="mt-2 text-slate-600"><b>Notes:</b> {selectedEstimate.notes}</p> : null}
                    {selectedEstimate.rejectionReason ? (
                      <p className="mt-2 font-semibold text-rose-700">Rejected: {selectedEstimate.rejectionReason}</p>
                    ) : null}
                    {selectedEstimate.approvalHistory?.length ? (
                      <div className="mt-2 border-t border-slate-100 pt-2">
                        <b>Approval history</b>
                        {selectedEstimate.approvalHistory.map((entry, index) => (
                          <div key={`${entry.action || "event"}-${index}`} className="mt-1 text-slate-600">
                            {statusLabel(entry.action)} · {entry.byName || ""} · {entry.at ? fmtDate(entry.at) : ""}
                            {entry.reference ? ` · ${entry.reference}` : ""}
                            {entry.note ? ` · ${entry.note}` : ""}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {selectedDetail.profitStatus || selectedActuals?.revenueDeferred ? (
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {selectedDetail.profitStatus ? (
                        <>
                          <span className={`rounded-full border px-2 py-0.5 font-semibold ${selectedDetail.profitStatus.realized === "loss" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
                            Recognized: {PROFIT_LABELS[selectedDetail.profitStatus.realized || ""] || "—"}
                          </span>
                          <span className={`rounded-full border px-2 py-0.5 font-semibold ${selectedDetail.profitStatus.projected === "loss" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
                            Projected at selling price: {PROFIT_LABELS[selectedDetail.profitStatus.projected || ""] || "—"}
                          </span>
                        </>
                      ) : null}
                      {selectedActuals?.revenueDeferred ? (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">Revenue deferred</span>
                      ) : null}
                    </div>
                  ) : null}

                  {selectedEstimate.status === "pending_approval" && canManage && selectedDetail ? (
                    <form onSubmit={approveCurrent} className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
                      <p className="text-xs font-semibold text-amber-900">
                        Maker-checker: the approving user must be different from the submitting user. Approval makes this estimate the approved current baseline.
                      </p>
                      <Field label="Approval reference *">
                        <input
                          className="gp-input"
                          value={approvalReference}
                          onChange={(event) => setApprovalReference(event.target.value)}
                          placeholder="Board, management or finance approval reference"
                        />
                      </Field>
                      <Field label="Rejection reason (required only when rejecting)">
                        <input
                          className="gp-input"
                          value={rejectReason}
                          onChange={(event) => setRejectReason(event.target.value)}
                          placeholder="Reason the estimate is rejected"
                        />
                      </Field>
                      <div className="flex flex-wrap gap-2">
                        <button type="submit" className="gp-btn gp-btn-primary" disabled={busy}>
                          <CheckCircle2 className="h-4 w-4" /> Approve
                        </button>
                        <button type="button" className="gp-btn gp-btn-ghost" disabled={busy} onClick={() => void rejectCurrent()}>
                          <XCircle className="h-4 w-4" /> Reject
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {selectedActuals ? (
                    <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">Actual Profitability</h3>
                        <span className="text-[11px] text-slate-500">{REVENUE_STATUS_LABELS[selectedActuals.revenueStatus || ""] || selectedActuals.revenueStatus || "—"}</span>
                      </div>
                      <div className="grid gap-2 text-xs sm:grid-cols-2">
                        <span>Actual selling price: <b>{moneyTk(selectedActuals.actualSellingPrice)}</b></span>
                        <span>Recognized revenue: <b>{moneyTk(selectedActuals.recognizedRevenue)}</b></span>
                        <span>Actual total cost: <b>{moneyTk(selectedActuals.actualTotalCost)}</b></span>
                        <span>Actual recognized profit: <b className={moneyClass(selectedActuals.actualProfit)}>{moneyTk(selectedActuals.actualProfit)}</b></span>
                        <span>Projected profit at selling price: <b className={moneyClass(selectedActuals.projectedProfit)}>{moneyTk(selectedActuals.projectedProfit)}</b></span>
                        <span>Recognized margin: <b>{fmtPct(selectedActuals.recognizedMarginPct)}</b></span>
                        <span>Projected margin: <b>{fmtPct(selectedActuals.projectedMarginPct)}</b></span>
                        <span>Completion record: <b>{selectedActuals.completion ? `${statusLabel(selectedActuals.completion.status)}${selectedActuals.completion.completionDate ? ` · ${fmtDate(selectedActuals.completion.completionDate)}` : ""}` : "none"}</b></span>
                      </div>
                      {selectedActuals.revenueDeferred ? (
                        <p className="text-[11px] text-amber-800">
                          Revenue is deferred because this invoice is in completion mode without a confirmed completion record and recognition timestamp. Recognized profit can therefore be negative while costs are already incurred; projected profit at the actual selling price is shown separately.
                        </p>
                      ) : null}
                      {selectedActuals.warnings?.length ? (
                        <div className="flex flex-wrap gap-1">
                          {selectedActuals.warnings.map((warning) => (
                            <span key={warning} className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">{warning}</span>
                          ))}
                        </div>
                      ) : null}

                      <div className="mt-2 overflow-x-auto">
                        <table className="gp-table min-w-[540px]">
                          <thead>
                            <tr>
                              <th>Cost bucket</th>
                              <th className="text-right">Estimated (approved current)</th>
                              <th className="text-right">Actual</th>
                              <th className="text-right">Actual − estimated</th>
                            </tr>
                          </thead>
                          <tbody>
                            {COST_FIELDS.map((field) => {
                              const estimateValue = selectedApproved ? Number(selectedApproved.estimatedCosts?.[field.key] || 0) : null;
                              const actualValue = Number(selectedActuals.costs?.[field.key] || 0);
                              const difference = estimateValue === null ? null : actualValue - estimateValue;
                              return (
                                <tr key={field.key}>
                                  <td>{field.label}</td>
                                  <td className="text-right">
                                    {estimateValue === null ? <span className="text-[11px] italic text-slate-400">Not estimated</span> : moneyTk(estimateValue)}
                                  </td>
                                  <td className="gp-money text-right">{moneyTk(actualValue)}</td>
                                  <td className={`gp-money text-right ${difference === null ? "" : varianceClass(difference)}`}>
                                    {difference === null ? "—" : moneyTk(difference)}
                                  </td>
                                </tr>
                              );
                            })}
                            <tr className="font-bold">
                              <td>Total</td>
                              <td className="text-right">{selectedApproved ? moneyTk(selectedApproved.totalEstimatedCost) : "Not estimated"}</td>
                              <td className="gp-money text-right">{moneyTk(selectedActuals.actualTotalCost)}</td>
                              <td className={`gp-money text-right ${selectedComparison ? varianceClass(selectedComparison.costVariance) : ""}`}>
                                {selectedComparison ? moneyTk(selectedComparison.costVariance) : "Not estimated"}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>

                      {!selectedApproved ? (
                        <p className="text-[11px] font-semibold text-amber-800">
                          Not estimated — no approved current estimate exists for this invoice. Actual values and margins are still shown; no estimated or variance figures are fabricated.
                        </p>
                      ) : selectedComparison ? (
                        <div className="grid gap-2 border-t border-slate-100 pt-2 text-xs sm:grid-cols-2">
                          <span>Estimated total cost: <b>{moneyTk(selectedComparison.estimatedTotalCost)}</b></span>
                          <span>Estimated profit: <b className={moneyClass(selectedComparison.estimatedProfit)}>{moneyTk(selectedComparison.estimatedProfit)}</b></span>
                          <span>Cost variance: <b className={varianceClass(selectedComparison.costVariance)}>{moneyTk(selectedComparison.costVariance)}</b> ({selectedComparison.costVarianceStatus === "over" ? "over estimate" : selectedComparison.costVarianceStatus === "under" ? "under estimate" : "on target"}{selectedComparison.costVariancePct !== null && selectedComparison.costVariancePct !== undefined ? ` · ${fmtPct(selectedComparison.costVariancePct)}` : ""})</span>
                          <span>Projected profit variance: <b className={moneyClass(selectedComparison.projectedProfitVariance)}>{moneyTk(selectedComparison.projectedProfitVariance)}</b> ({selectedComparison.projectedProfitVarianceStatus === "above" ? "above estimate" : selectedComparison.projectedProfitVarianceStatus === "below" ? "below estimate" : "on target"})</span>
                          <span>Recognized profit variance: <b className={moneyClass(selectedComparison.realizedProfitVariance)}>{moneyTk(selectedComparison.realizedProfitVariance)}</b> ({selectedComparison.realizedProfitVarianceStatus === "above" ? "above estimate" : selectedComparison.realizedProfitVarianceStatus === "below" ? "below estimate" : "on target"})</span>
                          <span>Estimated margin: <b>{fmtPct(selectedComparison.estimatedMarginPct)}</b> · margin variance: <b>{fmtPct(selectedComparison.marginVariancePct)}</b></span>
                        </div>
                      ) : null}

                      <div className="border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          <span>Direct vendor bills: <b>{selectedActuals.costSources?.directVendorBills?.count || 0}</b> · {moneyTk(selectedActuals.costSources?.directVendorBills?.amount)}</span>
                          <span>Group cost allocations: <b>{selectedActuals.costSources?.sharedGroupCostAllocations?.count || 0}</b> · {moneyTk(selectedActuals.costSources?.sharedGroupCostAllocations?.amount)}</span>
                          <span>Agent commissions: <b>{selectedActuals.costSources?.commission?.count || 0}</b> · {moneyTk(selectedActuals.costSources?.commission?.amount)}</span>
                        </div>
                        {(() => {
                          const rows = [
                            ...(selectedActuals.sources?.vendorBills || []).map((row) => ({
                              type: "Vendor bill",
                              reference: row.billNo || "—",
                              category: row.category || "other",
                              detail: row.description || row.serviceType || "",
                              amount: row.amount || 0,
                            })),
                            ...(selectedActuals.sources?.groupCosts || []).map((row) => ({
                              type: "Group allocation",
                              reference: row.costNo || row.vendorBillNo || "—",
                              category: row.category || "other",
                              detail: `${row.description || row.serviceType || ""}${row.allocationBasis ? ` (${row.allocationBasis})` : ""}`,
                              amount: row.amount || 0,
                            })),
                            ...(selectedActuals.sources?.commissions || []).map((row) => ({
                              type: "Commission",
                              reference: row.commissionNo || "—",
                              category: "agentCommission",
                              detail: `${row.approvalStatus || ""} / ${row.status || ""}`,
                              amount: row.amount || 0,
                            })),
                          ];
                          if (!rows.length) return null;
                          return (
                            <details className="mt-2">
                              <summary className="cursor-pointer font-semibold text-slate-700">Source records ({rows.length})</summary>
                              <div className="mt-2 max-h-56 overflow-auto rounded border border-slate-200">
                                <table className="gp-table min-w-[520px]">
                                  <thead>
                                    <tr>
                                      <th>Type</th>
                                      <th>Reference</th>
                                      <th>Bucket</th>
                                      <th>Detail</th>
                                      <th className="text-right">Amount</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {rows.map((row, index) => (
                                      <tr key={`${row.type}-${row.reference}-${index}`}>
                                        <td>{row.type}</td>
                                        <td className="font-mono text-[11px]">{row.reference}</td>
                                        <td>{CATEGORY_LABELS[row.category] || row.category}</td>
                                        <td className="text-[11px] text-slate-500">{row.detail}</td>
                                        <td className="gp-money text-right">{moneyTk(row.amount)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </details>
                          );
                        })()}
                      </div>
                    </div>
                  ) : (
                    <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                      {selectedDetail.invoiceId
                        ? "Actuals could not be derived for the linked invoice."
                        : "This estimate is not linked to an invoice, so no invoice actuals are available yet."}
                    </p>
                  )}

                  <div>
                    <div className="mb-2 flex items-center gap-2">
                      <History className="h-4 w-4 text-slate-500" />
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">Version History</h3>
                    </div>
                    <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
                      <table className="gp-table min-w-[640px]">
                        <thead>
                          <tr>
                            <th>Version</th>
                            <th>Estimate</th>
                            <th>Status</th>
                            <th className="text-right">Est. selling</th>
                            <th className="text-right">Est. cost</th>
                            <th className="text-right">Est. profit</th>
                            <th>Created</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {selectedDetail.history?.length ? (
                            selectedDetail.history.map((version) => (
                              <tr key={version._id} className={version._id === selectedEstimateId ? "bg-sky-50" : ""}>
                                <td>v{version.version || 1}{version.isCurrent === false ? "" : " · current"}</td>
                                <td>
                                  <div className="font-mono text-[11px] font-bold">{version.estimateNo || "—"}</div>
                                  <div className="text-[11px] text-slate-500">{version.title || ""}</div>
                                </td>
                                <td><StatusPill status={String(version.status || "draft")} /></td>
                                <td className="gp-money text-right">{moneyTk(version.estimatedSellingPrice)}</td>
                                <td className="gp-money text-right">{moneyTk(version.totalEstimatedCost)}</td>
                                <td className={`gp-money text-right ${moneyClass(version.estimatedProfit)}`}>{moneyTk(version.estimatedProfit)}</td>
                                <td>{fmtDate(version.createdAt)}</td>
                                <td className="text-right">
                                  <button
                                    type="button"
                                    className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                                    disabled={busy || version._id === selectedEstimateId}
                                    onClick={() => void openEstimate(version._id)}
                                  >
                                    Open
                                  </button>
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan={8} className="text-center text-xs text-slate-500">No version history.</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </section>
          </div>

          {data.assumptions ? (
            <section className="dash-panel mt-4 p-4">
              <h2 className="text-sm font-extrabold text-[#0F172A]">How Actuals Are Calculated</h2>
              <div className="mt-2 grid gap-2 text-[11px] text-slate-600 md:grid-cols-2">
                {Object.entries(data.assumptions).map(([key, text]) => (
                  <p key={key}><b>{statusLabel(key)}:</b> {text}</p>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
