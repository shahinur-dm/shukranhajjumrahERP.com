"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CreditCard, Download, Eye, Printer } from "lucide-react";
import { AlertBanner, PageHeader } from "@/components/ui";
import RecordPaymentModal, { type PayInvoiceLike } from "@/components/travel/RecordPaymentModal";
import { fmtDate, moneyTk, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";
import { ServiceCostPanel } from "@/components/travel/ServiceCostPanel";

type PaxDetail = {
  _id: string;
  paxCode: string;
  fullName: string;
  passportNumber: string;
  dateOfBirth: string;
  ageCategory: string;
  gender: string;
  nationality: string;
  mobile: string;
  address?: string;
  passportIssueDate?: string;
  passportExpiryDate: string;
  originalPassportStatus: string;
  expiryStatus: string;
  daysRemaining: number;
  hasPhoto: boolean;
  hasPassportCopy: boolean;
  givenName?: string;
  surname?: string;
  placeOfBirth?: string;
  fatherName?: string;
  motherName?: string;
  spouseName?: string;
  personalNumber?: string;
  nationalId?: string;
  passportType?: string;
  issuingCountry?: string;
  issuingCountryCode?: string;
  issuingAuthority?: string;
  previousPassportNumber?: string;
  email?: string;
  extractionStatus?: string;
  validationStatus?: string;
  additionalPassportData?: {
    key: string;
    label: string;
    value: string;
    status?: string;
  }[];
  clientType: string;
  agentId?: { _id: string; name: string; agentCode: string };
  notes?: string;
  tasks: {
    _id: string;
    taskType: string;
    status: string;
    assignedStaffName?: string;
    medicalCenterName?: string;
    pnrNumber?: string;
    ticketNumber?: string;
    flightDate?: string | null;
    ticketDeliveredAt?: string | null;
    ticketDocumentId?: string | null;
    ticketDocumentMeta?: { fileName?: string; mimeType?: string; fileSize?: number } | null;
    processingDate?: string;
    completionDate?: string;
    notes?: string;
    history?: { fromStatus: string; toStatus: string; changedByName: string; note: string; changedAt: string }[];
  }[];
  invoices: {
    _id: string;
    invoiceNo: string;
    purposeName: string;
    clientType?: string;
    agentId?: { name?: string; agentCode?: string } | null;
    billedTo?: string;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    paymentStatus: string;
    invoiceDate: string;
  }[];
  vendorBills: {
    _id: string;
    billNo: string;
    invoiceId?: { invoiceNo?: string } | null;
    vendorId?: { name: string };
    serviceType: string;
    totalCost: number;
    paidAmount: number;
    outstandingAmount: number;
    status: string;
  }[];
  payments: {
    _id: string;
    receiptNo: string;
    amount: number;
    method: string;
    bankName?: string;
    transactionRef?: string;
    paymentDate: string;
    paidBy: string;
    invoiceId?: { invoiceNo?: string; purposeName?: string } | null;
  }[];
  serviceSummary?: {
    key: string;
    label: string;
    invoiceCount: number;
    invoiceIds: string[];
    invoiceNos: string[];
    invoiced: number;
    discount: number;
    received: number;
    due: number;
    vendorBillCount: number;
    vendorBillIds: string[];
    vendorBillNos: string[];
    vendorCost: number;
    vendorPaid: number;
    vendorDue: number;
    receiptNos: string[];
    tasks: Array<{ taskType: string; status: string; includedInPackage: boolean }>;
  }[];
  hajjRegistrations?: {
    _id: string;
    groupName?: string;
    packageName?: string;
    totalPackagePrice: number;
    paidAmount: number;
    remainingAmount: number;
    status: string;
    invoiceId?: { _id?: string; invoiceNo?: string } | null;
    installments?: Array<{ title?: string; dueDate?: string; amountDue?: number; amountPaid?: number; paidAt?: string; status?: string }>;
  }[];
  legacyMedical?: {
    preserved: boolean;
    taskCount: number;
    feeTaskCount: number;
    totalFee: number;
    note: string;
  };
  billing: {
    referralAgent: string;
    invoiceCount: number;
    receiptCount: number;
    invoiced: number;
    discount: number;
    received: number;
    due: number;
    advanceApplied?: number;
    agentReceiptPaid?: number;
    vendorCost: number;
    vendorPaid: number;
    vendorDue: number;
  };
  audits: { _id: string; action: string; summary: string; actorName: string; createdAt: string }[];
};

export default function PassengerDetailPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<PaxDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [previewDoc, setPreviewDoc] = useState<{ title: string; dataUrl: string; mime: string } | null>(null);
  const [payTarget, setPayTarget] = useState<PayInvoiceLike | null>(null);
  const [banner, setBanner] = useState<string>("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/travel/passengers/${params.id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load");
      setData(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function viewDoc(kind: "photo" | "passport") {
    try {
      const res = await fetch(`/api/travel/passengers/${params.id}/document?kind=${kind}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Cannot load document");
      setPreviewDoc({
        title: kind === "photo" ? "Passenger Photo" : "Passport Copy",
        dataUrl: json.data.dataUrl,
        mime: json.data.mime,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Access error");
    }
  }

  if (loading) return <div className="gp-desk p-6 text-sm text-[#64748B]">Loading passenger profile...</div>;
  if (!data) return <AlertBanner tone="error" message={error || "Passenger not found"} />;

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead title={`Passenger Profile — ${data.paxCode}`} subtitle={data.fullName} />

      <div className="no-print">
        <PageHeader
          kicker={`Passport / Pax Profile · ${data.paxCode}`}
          title={data.fullName}
          subtitle={`Passport: ${data.passportNumber} · Mobile: ${data.mobile} · Category: ${data.ageCategory.toUpperCase()}`}
          actions={
            <>
              <Link href="/travel/passengers" className="gp-btn gp-btn-ghost">
                <ArrowLeft className="h-4 w-4" />
                Back
              </Link>
              <button type="button" className="gp-btn gp-btn-primary" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                Print A4
              </button>
            </>
          }
        />
      </div>

        {error ? <AlertBanner tone="error" message={error} onClose={() => setError("")} /> : null}
        {banner ? <AlertBanner tone="success" message={banner} onClose={() => setBanner("")} /> : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="dash-panel space-y-2 text-sm">
          <h2 className="border-b border-[#E2E8F0] pb-2 font-bold text-[#0F172A]">Passport & Personal Details</h2>
          <p><span className="text-[#64748B]">Passport No:</span> <b className="font-mono">{data.passportNumber}</b></p>
          <p><span className="text-[#64748B]">DOB / Category:</span> {fmtDate(data.dateOfBirth)} (<b className="capitalize">{data.ageCategory}</b>)</p>
          <p><span className="text-[#64748B]">Issue / Expiry:</span> {fmtDate(data.passportIssueDate)} → {fmtDate(data.passportExpiryDate)}</p>
          <p className="flex items-center gap-2"><span className="text-[#64748B]">Validity:</span> <TravelStatusBadge status={data.expiryStatus} label={`${data.daysRemaining} days`} /></p>
          <p className="flex items-center gap-2"><span className="text-[#64748B]">Original Passport:</span> <TravelStatusBadge status={data.originalPassportStatus} /></p>
          <p><span className="text-[#475569]">Nationality / Gender:</span> {data.nationality} · {data.gender}</p>
          {data.placeOfBirth ? <p><span className="text-[#475569]">Place of Birth:</span> {data.placeOfBirth}</p> : null}
          {data.nationalId ? <p><span className="text-[#475569]">National ID / NID:</span> <b className="font-mono">{data.nationalId}</b></p> : null}
          {data.personalNumber ? <p><span className="text-[#475569]">Personal No:</span> <b className="font-mono">{data.personalNumber}</b></p> : null}
          {data.fatherName ? <p><span className="text-[#475569]">Father&apos;s Name:</span> {data.fatherName}</p> : null}
          {data.motherName ? <p><span className="text-[#475569]">Mother&apos;s Name:</span> {data.motherName}</p> : null}
          {data.spouseName ? <p><span className="text-[#475569]">Spouse Name:</span> {data.spouseName}</p> : null}
          {data.issuingAuthority ? <p><span className="text-[#475569]">Issuing Authority:</span> {data.issuingAuthority}</p> : null}
          <p><span className="text-[#475569]">Address:</span> {data.address || "—"}</p>
          <p>
            <span className="text-[#64748B]">Client Source:</span>{" "}
            {data.clientType === "agent" && data.agentId ? (
              <Link href={`/travel/agents/${data.agentId._id}`} className="font-bold text-[#0284C7] hover:underline">
                {data.agentId.name} ({data.agentId.agentCode})
              </Link>
            ) : (
              <span className="capitalize font-semibold">{data.clientType.replace("_", "-")}</span>
            )}
          </p>

          <div className="pt-2 border-t border-[#E2E8F0] flex flex-wrap gap-2 no-print">
            {data.hasPhoto ? (
              <>
                <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => void viewDoc("photo")}>
                  <Eye className="h-3.5 w-3.5" /> View Photo
                </button>
                <a href={`/api/travel/passengers/${data._id}/document?kind=photo&download=1`} className="gp-btn gp-btn-ghost text-xs">
                  <Download className="h-3.5 w-3.5" /> Photo
                </a>
              </>
            ) : (
              <span className="text-xs text-[#64748B]">No photo uploaded</span>
            )}
            {data.hasPassportCopy ? (
              <>
                <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => void viewDoc("passport")}>
                  <Eye className="h-3.5 w-3.5" /> View Passport
                </button>
                <a href={`/api/travel/passengers/${data._id}/document?kind=passport&download=1`} className="gp-btn gp-btn-ghost text-xs">
                  <Download className="h-3.5 w-3.5" /> Passport Copy
                </a>
              </>
            ) : (
              <span className="text-xs text-[#64748B]">No passport copy uploaded</span>
            )}
          </div>
        </div>

        <div className="dash-panel lg:col-span-2 space-y-3">
          <h2 className="border-b border-[#E2E8F0] pb-2 font-bold text-[#0F172A]">Independent 5-Stage Processing Status</h2>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {data.tasks.map((t) => (
              <div key={t._id} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <div className="flex items-center justify-between">
                  <b className="uppercase text-xs tracking-wider text-[#0F172A]">{t.taskType}</b>
                  <TravelStatusBadge status={t.status} />
                </div>
                <p className="mt-1.5 text-xs text-[#475569]">
                  {t.taskType === "medical" && t.medicalCenterName
                    ? `Medical: ${t.medicalCenterName}`
                    : t.taskType === "ticket" && (t.pnrNumber || t.ticketNumber)
                      ? `PNR: ${t.pnrNumber || "—"} · Ticket: ${t.ticketNumber || "—"}`
                      : `Staff: ${t.assignedStaffName || "Unassigned"}`}
                </p>
                <p className="text-xs text-[#475569]">
                  {t.taskType === "ticket" && t.flightDate
                    ? `Flight Date: ${fmtDate(t.flightDate)}`
                    : `Date: ${fmtDate(t.processingDate || t.completionDate)}`}
                </p>
                {t.taskType === "ticket" && t.ticketDeliveredAt ? (
                  <p className="text-xs text-[#475569]">Ticket Delivered: {fmtDate(t.ticketDeliveredAt)}</p>
                ) : null}
                {t.taskType === "ticket" && t.ticketDocumentId && t.ticketDocumentMeta?.fileName ? (
                  <a
                    href={`/api/travel/passengers/${data._id}/ticket-document?docId=${encodeURIComponent(t.ticketDocumentId)}&download=1`}
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] hover:underline"
                  >
                    <Download className="h-3 w-3" /> {t.ticketDocumentMeta.fileName}
                  </a>
                ) : null}
                {t.notes ? <p className="mt-1 text-xs text-[#0F172A]">{t.notes}</p> : null}
                {t.history?.length ? (
                  <p className="mt-1.5 text-[0.68rem] text-[#475569] border-t border-[#E2E8F0] pt-1">
                    Last: {t.history[t.history.length - 1].toStatus} by {t.history[t.history.length - 1].changedByName}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
          {data.additionalPassportData && data.additionalPassportData.length > 0 ? (
            <div className="mt-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0284C7] mb-2">
                Additional Passport Information
              </h3>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                {data.additionalPassportData.map((item, idx) => (
                  <div key={`${item.key}-${idx}`} className="rounded border border-[#E2E8F0] bg-white px-2.5 py-1.5">
                    <span className="block text-[10px] font-semibold uppercase text-[#64748B]">{item.label}</span>
                    <span className="font-semibold text-[#0F172A] break-words">{item.value}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {previewDoc ? (
        <div className="dash-panel space-y-2 no-print">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[#0F172A]">{previewDoc.title}</h3>
            <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => setPreviewDoc(null)}>Close Preview</button>
          </div>
          {previewDoc.mime === "application/pdf" ? (
            <iframe src={previewDoc.dataUrl} className="h-[460px] w-full rounded border border-[#E2E8F0]" title={previewDoc.title} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewDoc.dataUrl} alt={previewDoc.title} className="max-h-96 rounded border border-[#E2E8F0] object-contain" />
          )}
        </div>
      ) : null}

      <div className="dash-panel space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-bold text-[#0F172A]">Billing &amp; Payments</h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Referral Agent: <b className="text-[#334155]">{data.billing.referralAgent}</b> · Billed To is resolved from each invoice; Paid By is recorded independently on each receipt.
            </p>
          </div>
          <span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[0.68rem] font-bold text-[#475569]">
            {data.billing.invoiceCount} invoice{data.billing.invoiceCount === 1 ? "" : "s"} · {data.billing.receiptCount} receipt{data.billing.receiptCount === 1 ? "" : "s"}
          </span>
        </div>

        <div className="grid gap-2 grid-cols-2 sm:grid-cols-4 xl:grid-cols-9">
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
            <p className="text-[0.6rem] font-bold uppercase tracking-wide text-[#64748B]">Invoiced</p>
            <p className="mt-0.5 text-sm font-extrabold text-[#0F172A]">{moneyTk(data.billing.invoiced)}</p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
            <p className="text-[0.6rem] font-bold uppercase tracking-wide text-emerald-700">Received</p>
            <p className="mt-0.5 text-sm font-extrabold text-emerald-800">{moneyTk(data.billing.received)}</p>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2">
            <p className="text-[0.6rem] font-bold uppercase tracking-wide text-rose-700">Due</p>
            <p className="mt-0.5 text-sm font-extrabold text-rose-800">{moneyTk(data.billing.due)}</p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
            <p className="text-[0.6rem] font-bold uppercase tracking-wide text-[#64748B]">Discounts</p>
            <p className="mt-0.5 text-sm font-extrabold text-[#0F172A]">{moneyTk(data.billing.discount)}</p>
          </div>
          <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2">
            <p className="text-[0.6rem] font-bold uppercase tracking-wide text-sky-700">Advance Applied</p>
            <p className="mt-0.5 text-sm font-extrabold text-sky-800">{moneyTk(data.billing.advanceApplied || 0)}</p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
            <p className="text-[0.6rem] font-bold uppercase tracking-wide text-emerald-700">Agent Receipts</p>
            <p className="mt-0.5 text-sm font-extrabold text-emerald-800">{moneyTk(data.billing.agentReceiptPaid || 0)}</p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
            <p className="text-[0.6rem] font-bold uppercase tracking-wide text-amber-800">Vendor Cost</p>
            <p className="mt-0.5 text-sm font-extrabold text-amber-900">{moneyTk(data.billing.vendorCost)}</p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
            <p className="text-[0.6rem] font-bold uppercase tracking-wide text-[#64748B]">Vendor Paid</p>
            <p className="mt-0.5 text-sm font-extrabold text-[#0F172A]">{moneyTk(data.billing.vendorPaid)}</p>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2">
            <p className="text-[0.6rem] font-bold uppercase tracking-wide text-rose-700">Vendor Due</p>
            <p className="mt-0.5 text-sm font-extrabold text-rose-800">{moneyTk(data.billing.vendorDue)}</p>
          </div>
        </div>

        <p className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-[0.68rem] text-[#64748B]">
          Referral agent, Billed To and Paid By remain independent. The passenger view reads the same invoices, receipt allocations and vendor bills as the Invoice, Due List and Agent ledgers; it does not create a second receivable or duplicate a package service cost.
        </p>

        {data.legacyMedical && data.legacyMedical.feeTaskCount > 0 ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[0.7rem] text-amber-900">
            <strong>Legacy Medical Fee preserved:</strong> {data.legacyMedical.feeTaskCount} task(s), total {moneyTk(data.legacyMedical.totalFee)}. {data.legacyMedical.note}
          </div>
        ) : null}

        <div className="space-y-2">
          <h3 className="font-bold text-[#0F172A]">Service-wise Charges &amp; Costs ({data.serviceSummary?.length || 0})</h3>
          {(data.serviceSummary || []).length === 0 ? (
            <p className="text-xs text-[#64748B]">No service charges or vendor costs recorded.</p>
          ) : (
            <div className="gp-table-wrap">
              <table className="gp-table">
                <thead>
                  <tr><th>Service</th><th>Invoices</th><th>Customer Charge</th><th>Received</th><th>Due</th><th>Vendor Cost</th><th>Paid</th><th>Vendor Due</th><th>Receipts</th><th>Processing</th></tr>
                </thead>
                <tbody>
                  {(data.serviceSummary || []).map((row) => (
                    <tr key={row.key}>
                      <td className="text-xs font-bold">{row.label}</td>
                      <td className="text-xs">
                        {row.invoiceNos.length === 0 ? "—" : row.invoiceNos.map((no, i) => (
                          <span key={`${row.key}-${no}-${i}`}>
                            {i > 0 ? ", " : ""}
                            <Link href={`/travel/invoices/${row.invoiceIds[i]}`} className="font-mono font-bold text-[#0284C7] hover:underline">{no}</Link>
                          </span>
                        ))}
                      </td>
                      <td className="gp-money">{moneyTk(row.invoiced)}</td>
                      <td className="gp-money text-emerald-700">{moneyTk(row.received)}</td>
                      <td className="gp-money text-rose-700">{moneyTk(row.due)}</td>
                      <td className="gp-money">{moneyTk(row.vendorCost)}<div className="text-[0.62rem] font-normal text-[#64748B]">{row.vendorBillNos.length ? row.vendorBillNos.join(", ") : "—"}</div></td>
                      <td className="gp-money">{moneyTk(row.vendorPaid)}</td>
                      <td className="gp-money text-rose-700">{moneyTk(row.vendorDue)}</td>
                      <td className="text-[0.68rem] text-[#64748B]">{row.receiptNos.length ? row.receiptNos.join(", ") : "—"}</td>
                      <td className="text-[0.68rem]">
                        {row.tasks.length ? row.tasks.map((t, i) => (
                          <span key={`${row.key}-task-${i}`} className="mr-1 inline-block rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-semibold">
                            {t.taskType}: {t.status}{t.includedInPackage ? " · package included" : ""}
                          </span>
                        )) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {(data.hajjRegistrations || []).length > 0 ? (
          <div className="space-y-2">
            <h3 className="font-bold text-[#0F172A]">Hajj Registrations &amp; Installments</h3>
            <div className="space-y-3">
              {(data.hajjRegistrations || []).map((reg) => (
                <div key={reg._id} className="rounded-xl border border-[#E2E8F0] bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <b>{reg.packageName || "Hajj Package"}</b>
                      {reg.invoiceId?.invoiceNo ? (
                        <>
                          {" · "}
                          <Link href={`/travel/invoices/${reg.invoiceId?._id || ""}`} className="font-mono font-bold text-[#0284C7] hover:underline">
                            {reg.invoiceId.invoiceNo}
                          </Link>
                        </>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <span>Total <b>{moneyTk(reg.totalPackagePrice)}</b></span>
                      <span className="text-emerald-700">Paid <b>{moneyTk(reg.paidAmount)}</b></span>
                      <span className="text-rose-700">Remaining <b>{moneyTk(reg.remainingAmount)}</b></span>
                      <TravelStatusBadge status={reg.status} />
                    </div>
                  </div>
                  {(reg.installments || []).length ? (
                    <div className="gp-table-wrap mt-2">
                      <table className="gp-table">
                        <thead><tr><th>Installment</th><th>Due Date</th><th>Amount Due</th><th>Paid</th><th>Status</th></tr></thead>
                        <tbody>
                          {(reg.installments || []).map((ins, idx) => (
                            <tr key={`${reg._id}-ins-${idx}`}>
                              <td className="text-xs">{ins.title || `Installment ${idx + 1}`}</td>
                              <td className="text-xs">{ins.dueDate ? fmtDate(ins.dueDate) : "—"}</td>
                              <td className="gp-money">{moneyTk(ins.amountDue || 0)}</td>
                              <td className="gp-money text-emerald-700">{moneyTk(ins.amountPaid || 0)}</td>
                              <td className="text-xs capitalize">{ins.status || "unpaid"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="grid gap-4 xl:grid-cols-2">
          <div className="space-y-2">
            <h3 className="font-bold text-[#0F172A]">Invoices ({data.billing.invoiceCount})</h3>
            {data.invoices.length === 0 ? (
              <p className="text-xs text-[#64748B]">No invoices yet.</p>
            ) : (
              <div className="gp-table-wrap">
                <table className="gp-table">
                  <thead>
                    <tr><th>Invoice</th><th>Purpose</th><th>Billed To</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th><th className="no-print">Action</th></tr>
                  </thead>
                  <tbody>
                    {data.invoices.map((inv) => {
                      const invExtra = inv as unknown as {
                        approvalStatus?: string;
                        subtotal?: number;
                        discount?: number;
                        tax?: number;
                        clientType?: string;
                        agentId?: { name?: string } | null;
                      };
                      const approval = invExtra.approvalStatus || "approved";
                      const canPay = approval === "approved" && Number(inv.outstandingAmount || 0) > 0;
                      return (
                        <tr key={inv._id}>
                          <td><Link href={`/travel/invoices/${inv._id}`} className="font-bold text-[#0284C7] hover:underline">{inv.invoiceNo}</Link></td>
                          <td>
                            {inv.purposeName}
                            {approval !== "approved" ? (
                              <span className="ml-1.5 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                                {approval.replace(/_/g, " ")}
                              </span>
                            ) : null}
                          </td>
                          <td className="text-xs">{inv.billedTo || (inv.clientType === "agent" ? "Agent" : inv.clientType === "walk_in" ? "Walk-in client" : "Direct client")}</td>
                          <td className="gp-money">{moneyTk(inv.totalAmount)}</td>
                          <td className="gp-money">{moneyTk(inv.paidAmount)}</td>
                          <td className="gp-money text-rose-700">{moneyTk(inv.outstandingAmount)}</td>
                          <td><TravelStatusBadge status={inv.paymentStatus} /></td>
                          <td className="no-print">
                            {canPay ? (
                              <button
                                type="button"
                                className="gp-btn gp-btn-primary px-2 py-1 text-[11px]"
                                onClick={() =>
                                  setPayTarget({
                                    _id: inv._id,
                                    invoiceNo: inv.invoiceNo,
                                    passengerId: { _id: data._id, fullName: data.fullName },
                                    agentId: invExtra.agentId || null,
                                    clientType: invExtra.clientType || inv.clientType,
                                    subtotal: invExtra.subtotal,
                                    discount: invExtra.discount,
                                    tax: invExtra.tax,
                                    totalAmount: inv.totalAmount,
                                    paidAmount: inv.paidAmount,
                                    outstandingAmount: inv.outstandingAmount,
                                    paymentStatus: inv.paymentStatus,
                                  })
                                }
                              >
                                <CreditCard className="h-3 w-3" /> Pay
                              </button>
                            ) : (
                              <Link href={`/travel/invoices/${inv._id}`} className="text-xs font-semibold text-[#0284C7] hover:underline">
                                {approval !== "approved" ? "Review / Approve" : "View"}
                              </Link>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="font-bold text-[#0F172A]">Receipts &amp; Payments ({data.billing.receiptCount})</h3>
            {data.payments.length === 0 ? (
              <p className="text-xs text-[#64748B]">No receipts recorded yet.</p>
            ) : (
              <div className="gp-table-wrap">
                <table className="gp-table">
                  <thead>
                    <tr><th>Receipt</th><th>Date</th><th>Invoice</th><th>Paid By</th><th>Method / Ref</th><th>Amount</th></tr>
                  </thead>
                  <tbody>
                    {data.payments.map((pay) => (
                      <tr key={pay._id}>
                        <td className="font-mono text-xs font-bold">{pay.receiptNo}</td>
                        <td className="text-xs">{fmtDate(pay.paymentDate)}</td>
                        <td className="font-mono text-xs">{pay.invoiceId?.invoiceNo || "—"}</td>
                        <td className="text-xs">{pay.paidBy}</td>
                        <td className="text-xs capitalize">
                          {pay.method}
                          {pay.bankName ? ` · ${pay.bankName}` : ""}
                          {pay.transactionRef ? <span className="block font-mono text-[0.66rem] text-[#64748B]">Ref: {pay.transactionRef}</span> : null}
                        </td>
                        <td className="gp-money">{moneyTk(pay.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-2 border-t border-[#E2E8F0] pt-3">
          <h3 className="font-bold text-[#0F172A]">Vendor Costs ({data.vendorBills.length})</h3>
          {data.vendorBills.length === 0 ? (
            <p className="text-xs text-[#64748B]">No vendor bills linked.</p>
          ) : (
            <div className="gp-table-wrap">
              <table className="gp-table">
                <thead>
                  <tr><th>Bill</th><th>Invoice</th><th>Vendor</th><th>Service</th><th>Cost</th><th>Paid</th><th>Due</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {data.vendorBills.map((vb) => (
                    <tr key={vb._id}>
                      <td className="font-mono font-bold">{vb.billNo}</td>
                      <td className="font-mono text-xs">{vb.invoiceId?.invoiceNo || "—"}</td>
                      <td>{vb.vendorId?.name || "—"}</td>
                      <td className="capitalize">{vb.serviceType.replace("_", " ")}</td>
                      <td className="gp-money">{moneyTk(vb.totalCost)}</td>
                      <td className="gp-money">{moneyTk(vb.paidAmount)}</td>
                      <td className="gp-money text-rose-700">{moneyTk(vb.outstandingAmount)}</td>
                      <td><TravelStatusBadge status={vb.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <ServiceCostPanel passengerId={data._id} />
      </div>

      <RecordPaymentModal
        open={Boolean(payTarget)}
        invoice={payTarget}
        canApplyDiscount={false}
        onClose={() => setPayTarget(null)}
        onCommitted={(msg) => {
          setBanner(msg);
          void load();
        }}
        onPaid={(msg) => {
          setBanner(msg);
          setPayTarget(null);
          void load();
        }}
      />
    </div>
  );
}
