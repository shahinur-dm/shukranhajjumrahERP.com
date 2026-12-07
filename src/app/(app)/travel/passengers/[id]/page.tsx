"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Download, Eye, Printer } from "lucide-react";
import { AlertBanner, PageHeader } from "@/components/ui";
import { fmtDate, moneyTk, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";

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
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    paymentStatus: string;
    invoiceDate: string;
  }[];
  vendorBills: {
    _id: string;
    billNo: string;
    vendorId?: { name: string };
    serviceType: string;
    totalCost: number;
    paidAmount: number;
    outstandingAmount: number;
    status: string;
  }[];
  audits: { _id: string; action: string; summary: string; actorName: string; createdAt: string }[];
};

export default function PassengerDetailPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<PaxDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [previewDoc, setPreviewDoc] = useState<{ title: string; dataUrl: string; mime: string } | null>(null);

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

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="dash-panel space-y-2">
          <h2 className="font-bold text-[#0F172A]">Invoices ({data.invoices.length})</h2>
          {data.invoices.length === 0 ? (
            <p className="text-xs text-[#64748B]">No invoices yet.</p>
          ) : (
            <div className="gp-table-wrap">
              <table className="gp-table">
                <thead>
                  <tr><th>Invoice</th><th>Purpose</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {data.invoices.map((inv) => (
                    <tr key={inv._id}>
                      <td><Link href={`/travel/invoices/${inv._id}`} className="font-bold text-[#0284C7] hover:underline">{inv.invoiceNo}</Link></td>
                      <td>{inv.purposeName}</td>
                      <td className="gp-money">{moneyTk(inv.totalAmount)}</td>
                      <td className="gp-money">{moneyTk(inv.paidAmount)}</td>
                      <td className="gp-money text-rose-700">{moneyTk(inv.outstandingAmount)}</td>
                      <td><TravelStatusBadge status={inv.paymentStatus} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="dash-panel space-y-2">
          <h2 className="font-bold text-[#0F172A]">Vendor Costs ({data.vendorBills.length})</h2>
          {data.vendorBills.length === 0 ? (
            <p className="text-xs text-[#64748B]">No vendor bills linked.</p>
          ) : (
            <div className="gp-table-wrap">
              <table className="gp-table">
                <thead>
                  <tr><th>Bill</th><th>Vendor</th><th>Service</th><th>Cost</th><th>Paid</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {data.vendorBills.map((vb) => (
                    <tr key={vb._id}>
                      <td className="font-mono font-bold">{vb.billNo}</td>
                      <td>{vb.vendorId?.name || "—"}</td>
                      <td className="capitalize">{vb.serviceType.replace("_", " ")}</td>
                      <td className="gp-money">{moneyTk(vb.totalCost)}</td>
                      <td className="gp-money">{moneyTk(vb.paidAmount)}</td>
                      <td><TravelStatusBadge status={vb.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
