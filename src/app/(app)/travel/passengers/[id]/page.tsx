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
  clientType: string;
  agentId?: { _id: string; name: string; agentCode: string };
  notes?: string;
  tasks: {
    _id: string;
    taskType: string;
    status: string;
    assignedStaffName?: string;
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

  if (loading) return <div className="gp-desk p-6 text-sm text-[#756F67]">Loading passenger profile...</div>;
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
          <h2 className="border-b border-[#E9E1D5] pb-2 font-bold text-[#30251B]">Passport & Personal Details</h2>
          <p><span className="text-[#756F67]">Passport No:</span> <b className="font-mono">{data.passportNumber}</b></p>
          <p><span className="text-[#756F67]">DOB / Category:</span> {fmtDate(data.dateOfBirth)} (<b className="capitalize">{data.ageCategory}</b>)</p>
          <p><span className="text-[#756F67]">Issue / Expiry:</span> {fmtDate(data.passportIssueDate)} → {fmtDate(data.passportExpiryDate)}</p>
          <p className="flex items-center gap-2"><span className="text-[#756F67]">Validity:</span> <TravelStatusBadge status={data.expiryStatus} label={`${data.daysRemaining} days`} /></p>
          <p className="flex items-center gap-2"><span className="text-[#756F67]">Original Passport:</span> <TravelStatusBadge status={data.originalPassportStatus} /></p>
          <p><span className="text-[#756F67]">Nationality / Gender:</span> {data.nationality} · {data.gender}</p>
          <p><span className="text-[#756F67]">Address:</span> {data.address || "—"}</p>
          <p>
            <span className="text-[#756F67]">Client Source:</span>{" "}
            {data.clientType === "agent" && data.agentId ? (
              <Link href={`/travel/agents/${data.agentId._id}`} className="font-bold text-[#8C6318] hover:underline">
                {data.agentId.name} ({data.agentId.agentCode})
              </Link>
            ) : (
              <span className="capitalize font-semibold">{data.clientType.replace("_", "-")}</span>
            )}
          </p>

          <div className="pt-2 border-t border-[#E9E1D5] flex flex-wrap gap-2 no-print">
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
              <span className="text-xs text-[#756F67]">No photo uploaded</span>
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
              <span className="text-xs text-[#756F67]">No passport copy uploaded</span>
            )}
          </div>
        </div>

        <div className="dash-panel lg:col-span-2 space-y-3">
          <h2 className="border-b border-[#E9E1D5] pb-2 font-bold text-[#30251B]">Independent 5-Stage Processing Status</h2>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {data.tasks.map((t) => (
              <div key={t._id} className="rounded-xl border border-[#E9E1D5] bg-[#F8F7F4] p-3">
                <div className="flex items-center justify-between">
                  <b className="uppercase text-xs tracking-wider text-[#30251B]">{t.taskType}</b>
                  <TravelStatusBadge status={t.status} />
                </div>
                <p className="mt-1.5 text-xs text-[#756F67]">Staff: {t.assignedStaffName || "Unassigned"}</p>
                <p className="text-xs text-[#756F67]">Date: {fmtDate(t.processingDate || t.completionDate)}</p>
                {t.notes ? <p className="mt-1 text-xs text-[#30251B]">{t.notes}</p> : null}
                {t.history?.length ? (
                  <p className="mt-1.5 text-[0.68rem] text-[#756F67] border-t border-[#E9E1D5] pt-1">
                    Last: {t.history[t.history.length - 1].toStatus} by {t.history[t.history.length - 1].changedByName}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>

      {previewDoc ? (
        <div className="dash-panel space-y-2 no-print">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[#30251B]">{previewDoc.title}</h3>
            <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => setPreviewDoc(null)}>Close Preview</button>
          </div>
          {previewDoc.mime === "application/pdf" ? (
            <iframe src={previewDoc.dataUrl} className="h-[460px] w-full rounded border border-[#E9E1D5]" title={previewDoc.title} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewDoc.dataUrl} alt={previewDoc.title} className="max-h-96 rounded border border-[#E9E1D5] object-contain" />
          )}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="dash-panel space-y-2">
          <h2 className="font-bold text-[#30251B]">Invoices ({data.invoices.length})</h2>
          {data.invoices.length === 0 ? (
            <p className="text-xs text-[#756F67]">No invoices yet.</p>
          ) : (
            <div className="gp-table-wrap">
              <table className="gp-table">
                <thead>
                  <tr><th>Invoice</th><th>Purpose</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {data.invoices.map((inv) => (
                    <tr key={inv._id}>
                      <td><Link href={`/travel/invoices/${inv._id}`} className="font-bold text-[#8C6318] hover:underline">{inv.invoiceNo}</Link></td>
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
          <h2 className="font-bold text-[#30251B]">Vendor Costs ({data.vendorBills.length})</h2>
          {data.vendorBills.length === 0 ? (
            <p className="text-xs text-[#756F67]">No vendor bills linked.</p>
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
