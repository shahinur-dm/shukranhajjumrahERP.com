"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CircleCheck,
  CircleDollarSign,
  Clock3,
  Link2,
  RefreshCw,
  Search,
  Unlink,
  Wallet,
} from "lucide-react";
import {
  AlertBanner,
  EmptyState,
  Field,
  KpiCard,
  Modal,
  PageHeader,
  TableSkeleton,
} from "@/components/ui";
import { DynamicPurposeFields } from "@/components/travel/DynamicPurposeFields";
import { fmtDate, moneyTk, TravelStatusBadge } from "@/components/travel/TravelUI";
import { applyPurposeFieldDefaults, type PurposeFieldDef } from "@/lib/travel/purpose-schema";

type Filters = { q: string; paymentState: string; linkState: string; page: number };
type Summary = {
  confirmed: number;
  unpaid: number;
  partial: number;
  paid: number;
  linked: number;
  unlinked: number;
  missingInvoice: number;
};
type Pagination = { page: number; limit: number; total: number; totalPages: number };
type Capabilities = { canLink: boolean; canManageFinance: boolean; canViewInvoices: boolean };
type InvoiceSummary = {
  id: string;
  invoiceNo: string;
  total: number;
  paid: number;
  outstanding: number;
  paymentStatus: string;
  isVoided: boolean;
  status: string;
  invoiceDate: string | null;
};
type ServiceTaskSummary = { id: string; taskType: string; status: string };
type LinkSummary = {
  id: string;
  travelInvoiceId: string | null;
  passengerId: string | null;
  agentId: string | null;
  purposeId: string | null;
  clientType: string;
  paymentTreatment: string;
  historicalPaymentApprovalReference: string;
  carriedPaymentCount: number;
  carriedPaymentTotal: number;
  linkedAt: string | null;
  serviceTaskId: string | null;
};
type SaleRow = {
  id: string;
  invoiceNo: string;
  salesOrderNo: string;
  referenceNo: string;
  customerName: string;
  status: string;
  grandTotal: number;
  paidAmount: number;
  dueAmount: number;
  saleDate: string | null;
  paymentCount: number;
  paymentState: "unpaid" | "partial" | "paid";
  linkState: "linked" | "unlinked" | "missing_invoice";
  linkable: boolean;
  paymentTreatment: string;
  historicalPaymentApprovalReference: string;
  link: LinkSummary | null;
  invoice: InvoiceSummary | null;
  serviceTask: ServiceTaskSummary | null;
};
type PurposeOption = {
  _id: string;
  code: string;
  name: string;
  isActive?: boolean;
  formFields?: PurposeFieldDef[];
};
type PassengerOption = {
  _id: string;
  fullName: string;
  passportNumber?: string;
  paxCode?: string;
  clientType?: string;
  agentId?: { _id?: string } | string | null;
};
type AgentOption = { _id: string; name: string; agentCode?: string };
type FieldError = { key?: string; message: string };
type ClientType = "direct" | "walk_in" | "agent";
type LinkResult = {
  invoice?: { invoiceNo?: string; paymentStatus?: string; isVoided?: boolean } | null;
  link?: { paymentTreatment?: string } | null;
  serviceTask?: { taskType?: string; status?: string } | null;
  deduplicated?: boolean;
};

const PAGE_SIZE = 25;
const MONEY_EPSILON = 0.005;
const EMPTY_FILTERS: Filters = { q: "", paymentState: "", linkState: "", page: 1 };
const EMPTY_SUMMARY: Summary = {
  confirmed: 0,
  unpaid: 0,
  partial: 0,
  paid: 0,
  linked: 0,
  unlinked: 0,
  missingInvoice: 0,
};
const EMPTY_PAGINATION: Pagination = { page: 1, limit: PAGE_SIZE, total: 0, totalPages: 1 };
const EMPTY_CAPABILITIES: Capabilities = {
  canLink: false,
  canManageFinance: false,
  canViewInvoices: false,
};

function saleLabel(sale: Pick<SaleRow, "invoiceNo" | "salesOrderNo" | "referenceNo" | "id">) {
  return sale.invoiceNo || sale.salesOrderNo || sale.referenceNo || sale.id;
}

function apiErrorMessage(payload: unknown, fallback: string) {
  const data = (payload && typeof payload === "object" ? payload : {}) as {
    error?: unknown;
    message?: unknown;
    required?: unknown;
  };
  const code = typeof data.error === "string" ? data.error : "";
  const required = typeof data.required === "string" ? data.required : "";
  let text = typeof data.message === "string" && data.message ? data.message : fallback;
  if (!data.message && code === "forbidden" && required) {
    text = `Permission required: ${required}.`;
  }
  if (code && !text.includes(code)) text = `${text} [${code}]`;
  if (required && !text.includes(required)) text = `${text} (required: ${required})`;
  return text;
}

function extractFieldErrors(payload: unknown): FieldError[] {
  const data = (payload && typeof payload === "object" ? payload : {}) as { fieldErrors?: unknown };
  if (!Array.isArray(data.fieldErrors)) return [];
  return data.fieldErrors
    .filter((item): item is { message: string; key?: string } =>
      Boolean(item) && typeof item === "object" && typeof (item as { message?: unknown }).message === "string",
    )
    .map((item) => ({ key: typeof item.key === "string" ? item.key : undefined, message: item.message }));
}

export default function SalesBridgePage() {
  const [filters, setFilters] = useState<Filters>({ ...EMPTY_FILTERS });
  const [qInput, setQInput] = useState("");
  const [rows, setRows] = useState<SaleRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [pagination, setPagination] = useState<Pagination>({ ...EMPTY_PAGINATION });
  const [capabilities, setCapabilities] = useState<Capabilities>({ ...EMPTY_CAPABILITIES });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState<{ tone: "success" | "error" | "info"; message: string } | null>(null);

  const [passengers, setPassengers] = useState<PassengerOption[]>([]);
  const [purposes, setPurposes] = useState<PurposeOption[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState("");

  const [selectedSale, setSelectedSale] = useState<SaleRow | null>(null);
  const [passengerId, setPassengerId] = useState("");
  const [purposeId, setPurposeId] = useState("");
  const [purposeDetails, setPurposeDetails] = useState<Record<string, string>>({});
  const [serviceNotes, setServiceNotes] = useState("");
  const [clientType, setClientType] = useState<ClientType>("direct");
  const [agentId, setAgentId] = useState("");
  const [historicalApproved, setHistoricalApproved] = useState(false);
  const [approvalReference, setApprovalReference] = useState("");
  const [linkError, setLinkError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldError[]>([]);
  const [linking, setLinking] = useState(false);

  const requestSeq = useRef(0);

  const loadList = useCallback(async () => {
    const requestId = ++requestSeq.current;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(filters.page), limit: String(PAGE_SIZE) });
      if (filters.q) qs.set("q", filters.q);
      if (filters.paymentState) qs.set("paymentState", filters.paymentState);
      if (filters.linkState) qs.set("linkState", filters.linkState);

      const res = await fetch(`/api/travel/sales-bridge?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (requestId !== requestSeq.current) return;
      if (!res.ok) {
        throw new Error(apiErrorMessage(json, `Unable to load the Sales bridge (${res.status}).`));
      }

      setRows(Array.isArray(json.data) ? (json.data as SaleRow[]) : []);
      setSummary(json.summary ? ({ ...EMPTY_SUMMARY, ...(json.summary as Partial<Summary>) } as Summary) : null);
      setPagination({
        page: Number(json.pagination?.page || filters.page),
        limit: Number(json.pagination?.limit || PAGE_SIZE),
        total: Number(json.pagination?.total || 0),
        totalPages: Math.max(1, Number(json.pagination?.totalPages || 1)),
      });
      setCapabilities({
        canLink: Boolean(json.capabilities?.canLink),
        canManageFinance: Boolean(json.capabilities?.canManageFinance),
        canViewInvoices: Boolean(json.capabilities?.canViewInvoices),
      });
      setError("");
    } catch (err) {
      if (requestId !== requestSeq.current) return;
      setError(err instanceof Error ? err.message : "Unable to load the Sales bridge.");
    } finally {
      if (requestId === requestSeq.current) setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    // Defer the initial/next fetch so the effect does not set state synchronously
    // (the same pattern used by the existing travel list pages).
    const timer = setTimeout(() => {
      void loadList();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadList]);

  useEffect(() => {
    let cancelled = false;
    async function loadOptions() {
      setOptionsLoading(true);
      setOptionsError("");
      try {
        const [paxRes, purposeRes, agentRes] = await Promise.all([
          fetch("/api/travel/passengers?limit=100", { cache: "no-store" }),
          fetch("/api/travel/purposes?activeOnly=1", { cache: "no-store" }),
          fetch("/api/travel/agents", { cache: "no-store" }),
        ]);
        const [paxJson, purposeJson, agentJson] = await Promise.all([
          paxRes.json().catch(() => ({})),
          purposeRes.json().catch(() => ({})),
          agentRes.json().catch(() => ({})),
        ]);
        if (cancelled) return;

        const failures: string[] = [];
        if (paxRes.ok) setPassengers(Array.isArray(paxJson.data) ? (paxJson.data as PassengerOption[]) : []);
        else failures.push("passengers");
        if (purposeRes.ok) setPurposes(Array.isArray(purposeJson.data) ? (purposeJson.data as PurposeOption[]) : []);
        else failures.push("purposes");
        if (agentRes.ok) setAgents(Array.isArray(agentJson.data) ? (agentJson.data as AgentOption[]) : []);
        else failures.push("agents");

        setOptionsError(
          failures.length
            ? `Could not load ${failures.join(", ")}. Linking is unavailable until these options load.`
            : "",
        );
      } catch {
        if (!cancelled) {
          setOptionsError("Could not load passengers, purposes or agents. Linking is unavailable until they load.");
        }
      } finally {
        if (!cancelled) setOptionsLoading(false);
      }
    }
    void loadOptions();
    return () => {
      cancelled = true;
    };
  }, []);

  const activePurpose = useMemo(
    () => purposes.find((purpose) => purpose._id === purposeId) || null,
    [purposes, purposeId],
  );

  function applyCardFilter(next: Partial<Pick<Filters, "paymentState" | "linkState">>) {
    setFilters((prev) => ({ ...prev, ...next, page: 1 }));
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    setFilters((prev) => ({ ...prev, q: qInput.trim(), page: 1 }));
  }

  function clearFilters() {
    setQInput("");
    setFilters({ ...EMPTY_FILTERS });
  }

  function openLink(sale: SaleRow) {
    setSelectedSale(sale);
    setPassengerId("");
    setPurposeId("");
    setPurposeDetails({});
    setServiceNotes("");
    setClientType("direct");
    setAgentId("");
    setHistoricalApproved(false);
    setApprovalReference("");
    setLinkError("");
    setFieldErrors([]);
    setBanner(null);
  }

  const closeLinkModal = useCallback(() => {
    setSelectedSale(null);
  }, []);

  function handlePassengerChange(nextPassengerId: string) {
    setPassengerId(nextPassengerId);
    const passenger = passengers.find((item) => item._id === nextPassengerId);
    const nextClientType: ClientType =
      passenger?.clientType === "agent"
        ? "agent"
        : passenger?.clientType === "walk_in"
          ? "walk_in"
          : "direct";
    setClientType(nextClientType);
    if (nextClientType === "agent" && passenger?.agentId) {
      const nextAgentId = typeof passenger.agentId === "string" ? passenger.agentId : passenger.agentId._id;
      setAgentId(nextAgentId || "");
    } else {
      setAgentId("");
    }
  }

  function handlePurposeChange(nextPurposeId: string) {
    setPurposeId(nextPurposeId);
    const purpose = purposes.find((item) => item._id === nextPurposeId);
    setPurposeDetails(applyPurposeFieldDefaults((purpose?.formFields || []) as PurposeFieldDef[]));
    setFieldErrors([]);
  }

  async function submitLink(event: FormEvent) {
    event.preventDefault();
    if (!selectedSale || linking) return;
    const sale = selectedSale;
    setLinking(true);
    setLinkError("");
    setFieldErrors([]);
    try {
      if (!passengerId || !purposeId) {
        throw new Error("Select a passenger and a travel service purpose.");
      }
      if (!activePurpose) {
        throw new Error("The selected service purpose is no longer available. Reload the page and try again.");
      }

      const serviceDetails: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(purposeDetails)) {
        if (value !== undefined && value !== "") serviceDetails[key] = value;
      }
      if (serviceNotes.trim()) serviceDetails.serviceNotes = serviceNotes.trim();

      const payload: Record<string, unknown> = {
        passengerId,
        purposeId,
        clientType,
        serviceDetails,
      };
      if (clientType === "agent") payload.agentId = agentId;
      if (sale.paidAmount > MONEY_EPSILON) {
        payload.historicalPaymentApproved = historicalApproved;
        payload.historicalPaymentApprovalReference = approvalReference.trim();
      }

      const res = await fetch(`/api/travel/sales-bridge/${encodeURIComponent(sale.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFieldErrors(extractFieldErrors(json));
        throw new Error(apiErrorMessage(json, `Unable to link the Sales order (${res.status}).`));
      }

      const result = (json.data || {}) as LinkResult;
      const invoice = result.invoice;
      const treatment =
        result.link?.paymentTreatment === "carried_forward"
          ? "historical Sales payments carried forward through the clearing account with NO new Cash/Bank receipt"
          : "no historical payments carried";
      const invoiceStatus = invoice
        ? invoice.isVoided
          ? "voided"
          : String(invoice.paymentStatus || "unpaid")
        : "unknown";
      const taskText = result.serviceTask
        ? ` Service task: ${result.serviceTask.taskType || "service"} (${result.serviceTask.status || "pending"}).`
        : "";
      const duplicateText = result.deduplicated
        ? " An existing link/invoice was reused; no duplicate was created."
        : "";

      setBanner({
        tone: "success",
        message: `Linked Sales order ${saleLabel(sale)} to Travel invoice ${invoice?.invoiceNo || "—"}. Invoice status: ${invoiceStatus}. Payment treatment: ${treatment}.${taskText}${duplicateText} Retrying is safe.`,
      });
      setSelectedSale(null);
      await loadList();
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : "Unable to link the Sales order.");
    } finally {
      setLinking(false);
    }
  }

  const rangeStart = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const rangeEnd = Math.min(pagination.total, pagination.page * pagination.limit);

  return (
    <div className="gp-desk">
      <PageHeader
        kicker="Shukran Air International · Travel Accounting"
        title="Sales Bridge"
        subtitle="Read-only confirmed Sales order context and accounting-side linking to Travel invoices. Sales & CRM records are never modified."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/travel/finance" className="gp-btn gp-btn-ghost">
              <ArrowLeft className="h-4 w-4" /> Finance
            </Link>
            <button
              type="button"
              className="gp-btn gp-btn-ghost"
              onClick={() => void loadList()}
              disabled={loading}
            >
              <RefreshCw className="h-4 w-4" /> Refresh
            </button>
          </div>
        }
      />

      {banner ? (
        <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} />
      ) : null}
      {error ? <AlertBanner tone="error" message={error} onClose={() => setError("")} /> : null}
      {optionsError && capabilities.canLink ? <AlertBanner tone="error" message={optionsError} /> : null}
      {summary && summary.missingInvoice > 0 ? (
        <AlertBanner
          tone="error"
          message={`${summary.missingInvoice} confirmed Sales order(s) have a Sales link but the linked Travel invoice is missing. Investigate those links before relinking so the accounting record is not lost.`}
        />
      ) : null}
      {!capabilities.canLink && !loading && !error ? (
        <AlertBanner
          tone="info"
          message="Your role can view the Sales bridge but cannot create Sales links/Travel invoices. Linking requires the travel:invoices.create permission."
        />
      ) : null}

      {summary ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <KpiCard
            compact
            label="Confirmed"
            value={String(summary.confirmed)}
            hint="Final Sales orders"
            icon={CircleCheck}
            onClick={() => applyCardFilter({ paymentState: "", linkState: "" })}
          />
          <KpiCard
            compact
            label="Unpaid"
            value={String(summary.unpaid)}
            hint="Nothing recorded as paid"
            icon={Wallet}
            tone="danger"
            onClick={() => applyCardFilter({ paymentState: "unpaid", linkState: "" })}
          />
          <KpiCard
            compact
            label="Partial"
            value={String(summary.partial)}
            hint="Some payment recorded"
            icon={Clock3}
            tone="warn"
            onClick={() => applyCardFilter({ paymentState: "partial", linkState: "" })}
          />
          <KpiCard
            compact
            label="Paid"
            value={String(summary.paid)}
            hint="Fully paid Sales orders"
            icon={CircleDollarSign}
            tone="info"
            onClick={() => applyCardFilter({ paymentState: "paid", linkState: "" })}
          />
          <KpiCard
            compact
            label="Linked"
            value={String(summary.linked)}
            hint="Travel invoice exists"
            icon={Link2}
            onClick={() => applyCardFilter({ paymentState: "", linkState: "linked" })}
          />
          <KpiCard
            compact
            label="Unlinked"
            value={String(summary.unlinked)}
            hint="No SalesTravelLink yet"
            icon={Unlink}
            tone="warn"
            onClick={() => applyCardFilter({ paymentState: "", linkState: "unlinked" })}
          />
        </div>
      ) : null}

      <div className="dash-panel space-y-1 p-3 text-xs leading-relaxed text-[#475569]">
        <p>
          <strong className="text-[#0F172A]">Accounting-side bridge.</strong> One confirmed Sales order links to one
          Travel invoice through the existing Sales Bridge POST route. The Sales order is read-only here; no Sales
          document, item, contact or payment is modified.
        </p>
        <p>
          <strong className="text-[#0F172A]">Safe retries.</strong> If a link already exists, the backend returns the
          existing Travel invoice instead of creating a duplicate. Historical Sales payments are carried forward
          through the Sales payment clearing account with no new Cash/Bank receipt.
        </p>
      </div>

      <form
        onSubmit={submitSearch}
        className="dash-panel grid gap-2 p-3 sm:grid-cols-2 xl:grid-cols-5 xl:items-end"
        aria-label="Sales bridge filters"
      >
        <Field label="Search" className="xl:col-span-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="gp-input pl-8"
              value={qInput}
              onChange={(event) => setQInput(event.target.value)}
              placeholder="Invoice no, SO no, reference or customer"
              aria-label="Search confirmed Sales orders"
            />
          </div>
        </Field>
        <Field label="Payment state">
          <select
            className="gp-input"
            value={filters.paymentState}
            onChange={(event) =>
              setFilters((prev) => ({ ...prev, paymentState: event.target.value, page: 1 }))
            }
            aria-label="Filter by Sales payment state"
          >
            <option value="">All payment states</option>
            <option value="unpaid">Unpaid</option>
            <option value="partial">Partial</option>
            <option value="paid">Paid</option>
          </select>
        </Field>
        <Field label="Link state">
          <select
            className="gp-input"
            value={filters.linkState}
            onChange={(event) => setFilters((prev) => ({ ...prev, linkState: event.target.value, page: 1 }))}
            aria-label="Filter by Travel invoice link state"
          >
            <option value="">All link states</option>
            <option value="unlinked">Unlinked</option>
            <option value="linked">Linked</option>
          </select>
        </Field>
        <div className="flex flex-wrap gap-2 xl:justify-end">
          <button type="submit" className="gp-btn gp-btn-primary" disabled={loading}>
            <Search className="h-4 w-4" /> Search
          </button>
          <button type="button" className="gp-btn gp-btn-ghost" onClick={clearFilters} disabled={loading}>
            Clear
          </button>
        </div>
      </form>

      <section className="dash-panel space-y-3 p-3" aria-label="Confirmed Sales orders">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-[#0F172A]">Confirmed Sales Orders</h2>
            <p className="text-xs text-[#64748B]" aria-live="polite">
              {loading
                ? "Refreshing the list…"
                : summary
                  ? `${pagination.total} order(s) match the current filters. Dashboard counts are for all confirmed orders matching the search.`
                  : "Load the list to see confirmed Sales orders."}
            </p>
          </div>
        </div>

        {loading && rows.length === 0 ? <TableSkeleton rows={6} cols={9} /> : null}

        {!loading && rows.length === 0 ? (
          <EmptyState
            title="No Sales orders found"
            message={
              error
                ? "The list could not be loaded. Fix the error above, then refresh."
                : "No confirmed Sales orders match the current search and filters. Adjust or clear the filters to see more orders."
            }
          />
        ) : null}

        {rows.length > 0 ? (
          <>
            <div className="overflow-x-auto">
              <table className="gp-table min-w-[1150px]">
                <thead>
                  <tr>
                    <th>Sales order</th>
                    <th>Customer</th>
                    <th>Sale date</th>
                    <th className="text-right">Total</th>
                    <th className="text-right">Paid</th>
                    <th className="text-right">Due</th>
                    <th>Payment</th>
                    <th>Link / Travel invoice</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const rowLabel = saleLabel(row);
                    const invoice = row.invoice;
                    return (
                      <tr key={row.id}>
                        <td>
                          <p className="font-mono text-xs font-bold text-[#0F172A]">{row.invoiceNo || "—"}</p>
                          <p className="text-[11px] text-[#64748B]">SO: {row.salesOrderNo || "—"}</p>
                          {row.referenceNo ? (
                            <p className="text-[11px] text-[#64748B]">Ref: {row.referenceNo}</p>
                          ) : null}
                          <div className="mt-1">
                            <TravelStatusBadge
                              status={
                                row.status === "final" ? "completed" : row.status === "voided" ? "cancelled" : row.status
                              }
                              label={row.status === "final" ? "confirmed" : row.status}
                            />
                          </div>
                        </td>
                        <td className="text-xs">{row.customerName || "—"}</td>
                        <td className="text-xs">{fmtDate(row.saleDate)}</td>
                        <td className="gp-money text-right">{moneyTk(row.grandTotal)}</td>
                        <td className="gp-money text-right text-emerald-700">{moneyTk(row.paidAmount)}</td>
                        <td
                          className={`gp-money text-right ${
                            row.dueAmount > 0 ? "font-bold text-amber-700" : "text-[#64748B]"
                          }`}
                        >
                          {moneyTk(row.dueAmount)}
                        </td>
                        <td>
                          <TravelStatusBadge status={row.paymentState} />
                          <p className="mt-1 text-[11px] text-[#64748B]">
                            {row.paymentCount} recorded payment line{row.paymentCount === 1 ? "" : "s"}
                          </p>
                        </td>
                        <td className="text-xs">
                          {row.linkState === "linked" && invoice ? (
                            <div className="space-y-1">
                              <Link
                                href={`/travel/invoices/${invoice.id}`}
                                className="font-mono text-xs font-bold text-[#0284C7] hover:underline"
                              >
                                {invoice.invoiceNo || "Travel invoice"}
                              </Link>
                              <div>
                                <TravelStatusBadge
                                  status={invoice.isVoided ? "cancelled" : invoice.paymentStatus}
                                  label={invoice.isVoided ? "voided" : invoice.paymentStatus}
                                />
                              </div>
                              <p className="text-[11px] text-[#64748B]">
                                Total {moneyTk(invoice.total)} · Paid {moneyTk(invoice.paid)} · Outstanding{" "}
                                {moneyTk(invoice.outstanding)}
                              </p>
                              <p className="text-[11px] text-[#64748B]">
                                Carried payment treatment:{" "}
                                {row.paymentTreatment === "carried_forward"
                                  ? "historical Sales payments carried forward (no new Cash/Bank receipt)"
                                  : "none"}
                              </p>
                              {row.historicalPaymentApprovalReference ? (
                                <p className="text-[11px] text-[#64748B]">
                                  Approval ref: {row.historicalPaymentApprovalReference}
                                </p>
                              ) : null}
                              {row.serviceTask ? (
                                <p className="text-[11px] text-[#64748B]">
                                  Service task: {row.serviceTask.taskType} ({row.serviceTask.status})
                                </p>
                              ) : null}
                            </div>
                          ) : row.linkState === "missing_invoice" ? (
                            <div className="space-y-1">
                              <span className="inline-flex rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                                Missing invoice
                              </span>
                              <p className="text-[11px] text-rose-700">
                                The link exists but its Travel invoice is missing. Investigate before relinking.
                              </p>
                            </div>
                          ) : (
                            <span className="text-[11px] font-semibold text-[#64748B]">Not linked</span>
                          )}
                        </td>
                        <td className="text-right">
                          {row.linkable && capabilities.canLink ? (
                            <button
                              type="button"
                              className="gp-btn gp-btn-primary text-xs"
                              onClick={() => openLink(row)}
                              aria-label={`Link Sales order ${rowLabel} to a Travel invoice`}
                            >
                              <Link2 className="h-3.5 w-3.5" /> Link Invoice
                            </button>
                          ) : row.linkable ? (
                            <span className="text-[11px] font-semibold text-[#64748B]">View only</span>
                          ) : row.status !== "final" ? (
                            <span className="text-[11px] font-semibold text-[#64748B]">Read-only</span>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3 text-xs text-[#64748B]">
              <p>
                Showing {rangeStart}–{rangeEnd} of {pagination.total}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                  disabled={loading || pagination.page <= 1}
                  onClick={() => setFilters((prev) => ({ ...prev, page: Math.max(1, prev.page - 1) }))}
                  aria-label="Previous page"
                >
                  Previous
                </button>
                <span aria-live="polite">
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <button
                  type="button"
                  className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                  disabled={loading || pagination.page >= pagination.totalPages}
                  onClick={() => setFilters((prev) => ({ ...prev, page: prev.page + 1 }))}
                  aria-label="Next page"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : null}
      </section>

      <Modal
        open={Boolean(selectedSale)}
        title={selectedSale ? `Link Sales Order ${saleLabel(selectedSale)}` : "Link Sales Order"}
        onClose={closeLinkModal}
        wide
        scrollBody
      >
        {selectedSale ? (
          <form onSubmit={submitLink} className="space-y-4" aria-label="Link Sales order to Travel invoice">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
              <p className="font-mono font-extrabold text-[#0F172A]">{saleLabel(selectedSale)}</p>
              <p className="mt-1 text-[#475569]">
                {selectedSale.customerName || "—"} · {fmtDate(selectedSale.saleDate)} ·{" "}
                {selectedSale.paymentCount} recorded payment line{selectedSale.paymentCount === 1 ? "" : "s"}
              </p>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  Grand total: <strong>{moneyTk(selectedSale.grandTotal)}</strong>
                </span>
                <span>
                  Paid: <strong>{moneyTk(selectedSale.paidAmount)}</strong>
                </span>
                <span>
                  Due: <strong>{moneyTk(selectedSale.dueAmount)}</strong>
                </span>
              </div>
            </div>

            {optionsLoading ? (
              <p className="text-xs font-semibold text-[#0284C7]" aria-live="polite">
                Loading passengers, purposes and agents…
              </p>
            ) : null}
            {optionsError ? <AlertBanner tone="error" message={optionsError} /> : null}
            {linkError ? <AlertBanner tone="error" message={linkError} /> : null}
            {fieldErrors.length > 0 ? (
              <ul
                role="alert"
                className="list-disc space-y-1 rounded-xl border border-rose-200 bg-rose-50 p-3 pl-6 text-xs font-semibold text-rose-700"
              >
                {fieldErrors.map((fieldError, index) => (
                  <li key={`${fieldError.key || "field"}-${index}`}>{fieldError.message}</li>
                ))}
              </ul>
            ) : null}

            <div className="gp-form-grid">
              <Field label="Passenger *">
                <select
                  required
                  className="gp-input"
                  value={passengerId}
                  onChange={(event) => handlePassengerChange(event.target.value)}
                  disabled={linking || optionsLoading}
                  aria-label="Passenger"
                >
                  <option value="">{optionsLoading ? "Loading passengers…" : "-- Select passenger --"}</option>
                  {passengers.map((passenger) => (
                    <option key={passenger._id} value={passenger._id}>
                      {passenger.fullName}
                      {passenger.passportNumber ? ` (${passenger.passportNumber})` : ""}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Service purpose *">
                <select
                  required
                  className="gp-input font-bold"
                  value={purposeId}
                  onChange={(event) => handlePurposeChange(event.target.value)}
                  disabled={linking || optionsLoading}
                  aria-label="Travel service purpose"
                >
                  <option value="">{optionsLoading ? "Loading purposes…" : "-- Select purpose --"}</option>
                  {purposes.map((purpose) => (
                    <option key={purpose._id} value={purpose._id}>
                      {purpose.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Client mode">
                <select
                  className="gp-input"
                  value={clientType}
                  onChange={(event) => {
                    const next = event.target.value as ClientType;
                    setClientType(next);
                    if (next !== "agent") setAgentId("");
                  }}
                  disabled={linking}
                  aria-label="Client mode"
                >
                  <option value="direct">Direct client</option>
                  <option value="walk_in">Walk-in client</option>
                  <option value="agent">Local / foreign agent</option>
                </select>
              </Field>
              {clientType === "agent" ? (
                <Field label="Agent *">
                  <select
                    required
                    className="gp-input"
                    value={agentId}
                    onChange={(event) => setAgentId(event.target.value)}
                    disabled={linking || optionsLoading}
                    aria-label="Travel agent"
                  >
                    <option value="">-- Select agent --</option>
                    {agents.map((agent) => (
                      <option key={agent._id} value={agent._id}>
                        {agent.name}
                        {agent.agentCode ? ` (${agent.agentCode})` : ""}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : (
                <div />
              )}
            </div>

            {activePurpose ? (
              <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[#0284C7]">
                  {activePurpose.name} service details
                </p>
                <DynamicPurposeFields
                  fields={(activePurpose.formFields || []) as PurposeFieldDef[]}
                  values={purposeDetails}
                  onChange={(key, value) =>
                    setPurposeDetails((prev) => ({ ...prev, [key]: value }))
                  }
                  purposeCode={activePurpose.code}
                  idPrefix="sales-bridge-purpose"
                  disabled={linking}
                />
              </div>
            ) : null}

            <Field label="Additional service details (optional)">
              <textarea
                className="gp-input"
                rows={3}
                value={serviceNotes}
                onChange={(event) => setServiceNotes(event.target.value)}
                placeholder="Extra service notes stored on the Travel invoice, e.g. PNR, route or travel date."
                disabled={linking}
                aria-label="Additional service details"
              />
            </Field>

            {selectedSale.paidAmount > MONEY_EPSILON ? (
              <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <div className="space-y-1 text-xs leading-relaxed text-amber-900">
                  <p className="font-extrabold uppercase tracking-wide text-amber-950">
                    Historical payments require approval
                  </p>
                  <p>
                    This Sales order already has {moneyTk(selectedSale.paidAmount)} recorded across{" "}
                    {selectedSale.paymentCount} payment line
                    {selectedSale.paymentCount === 1 ? "" : "s"}. Linking carries those payments forward through the{" "}
                    <strong>Sales payment clearing account</strong>. <strong>No new Cash/Bank receipt</strong> is created.
                  </p>
                </div>
                <label className="flex items-start gap-2 text-xs font-semibold leading-snug text-amber-950">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-[#0EA5E9]"
                    checked={historicalApproved}
                    onChange={(event) => setHistoricalApproved(event.target.checked)}
                    disabled={linking}
                  />
                  <span>
                    I approve carrying these historical Sales payments forward and understand that no new Cash/Bank
                    receipt will be created.
                  </span>
                </label>
                <Field label="Historical payment approval reference *">
                  <input
                    className="gp-input"
                    value={approvalReference}
                    onChange={(event) => setApprovalReference(event.target.value)}
                    placeholder="Board / management approval reference"
                    disabled={linking}
                    aria-label="Historical payment approval reference"
                  />
                </Field>
                <p className="text-[11px] leading-relaxed text-amber-800">
                  The server requires both the approval checkbox and a reference. If the Sales payment clearing
                  account is not mapped, it returns <code>sales_payment_clearing_mapping_required</code>.
                </p>
              </div>
            ) : null}

            <p className="text-[11px] leading-relaxed text-[#64748B]">
              Retrying is safe: the backend reuses an existing SalesTravelLink/TravelInvoice instead of creating a
              duplicate. The Sales order itself is read-only and is never modified by this action.
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E2E8F0] pt-3">
              <button
                type="button"
                className="gp-btn gp-btn-ghost"
                onClick={closeLinkModal}
                disabled={linking}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="gp-btn gp-btn-primary"
                disabled={linking || optionsLoading}
                aria-busy={linking}
              >
                <Link2 className="h-4 w-4" /> {linking ? "Linking…" : "Link to Travel Invoice"}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
