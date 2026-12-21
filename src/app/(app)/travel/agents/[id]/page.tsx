"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  CreditCard,
  Download,
  Eye,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { AlertBanner, Field, Modal, PageHeader } from "@/components/ui";
import { fmtDate, moneyTk, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";

type AgentDocMeta = {
  _id: string;
  documentType: "PHOTO" | "ID_CARD" | "PASSPORT";
  documentSide: "FRONT" | "BACK" | "COMBINED";
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  uploadedByName?: string;
  createdAt?: string;
  updatedAt?: string;
};

type AgentStatementData = {
  agent: {
    _id: string;
    agentCode: string;
    name: string;
    agentType: string;
    country: string;
    phone: string;
    whatsapp?: string;
    email?: string;
    address?: string;
    openingBalance: number;
    openingBalanceType?: "agent_owes" | "advance_held" | null;
    openingBalanceDate?: string | null;
    openingBalanceRef?: string | null;
  };
  summary: {
    totalPassengers: number;
    totalBilling: number;
    totalCollected: number;
    invoiceReceivable?: number;
    outstandingBalance: number;
    advanceBalance: number;
    unallocatedAdvance?: number;
    commissionPayable?: number | null;
    openingBalanceClass?: string;
  };
  statement: {
    _id: string;
    entryDate: string;
    entryType: string;
    referenceNo: string;
    note: string;
    debit: number;
    credit: number;
    runningBalance: number;
    passengerId?: { fullName: string; paxCode: string };
    invoiceId?: { invoiceNo: string; purposeName: string };
  }[];
  invoices: {
    _id: string;
    invoiceNo: string;
    purposeName: string;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    paymentStatus: string;
    passengerId?: { fullName: string };
  }[];
  documents?: AgentDocMeta[];
  canManageDocuments?: boolean;
};

function fmtDocBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AgentStatementPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<AgentStatementData | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [docNotice, setDocNotice] = useState("");
  const [docError, setDocError] = useState("");
  const [docBusy, setDocBusy] = useState(false);
  const [addDocType, setAddDocType] = useState<"PHOTO" | "ID_CARD" | "PASSPORT">("PHOTO");
  const [addDocSide, setAddDocSide] = useState<"FRONT" | "BACK" | "COMBINED">("COMBINED");
  const [previewDoc, setPreviewDoc] = useState<{
    originalFileName: string;
    mimeType: string;
    dataUrl: string;
    documentType: string;
    documentSide: string;
    _id: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const res = await fetch(`/api/travel/agents/${params.id}?${qs}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load");
      setData(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setLoading(false);
    }
  }, [params.id, from, to]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function uploadOrReplaceDocument(
    docType: "PHOTO" | "ID_CARD" | "PASSPORT",
    side: "FRONT" | "BACK" | "COMBINED",
    file: File | null,
    replaceDocId?: string,
  ) {
    if (!file) return;
    setDocError("");
    setDocNotice("");
    setDocBusy(true);
    try {
      const fd = new FormData();
      fd.append("documentType", docType);
      fd.append("documentSide", side);
      if (replaceDocId) fd.append("replaceDocId", replaceDocId);
      fd.append("file", file);

      const res = await fetch(`/api/travel/agents/${params.id}/documents`, {
        method: "POST",
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Failed to upload document.");
      setDocNotice("Identification document updated.");
      await load();
    } catch (err) {
      setDocError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setDocBusy(false);
    }
  }

  async function openDocumentPreview(docId: string) {
    setDocError("");
    setDocBusy(true);
    try {
      const res = await fetch(`/api/travel/agents/${params.id}/documents?docId=${docId}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.data) throw new Error("Failed to load document preview.");
      setPreviewDoc(json.data);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : "Could not preview document.");
    } finally {
      setDocBusy(false);
    }
  }

  async function deleteDocument(docId: string) {
    setDocError("");
    setDocNotice("");
    setDocBusy(true);
    try {
      const res = await fetch(`/api/travel/agents/${params.id}/documents?docId=${docId}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not remove document.");
      setDocNotice("Identification document removed.");
      await load();
    } catch (err) {
      setDocError(err instanceof Error ? err.message : "Failed to remove document.");
    } finally {
      setDocBusy(false);
    }
  }

  if (loading) return <div className="gp-desk p-6 text-sm text-[#64748B]">Loading agent ledger...</div>;
  if (!data) return <AlertBanner tone="error" message={error || "Agent not found"} />;

  const docs = data.documents || [];
  const hasPhoto = docs.some((d) => d.documentType === "PHOTO");
  const hasIdCard = docs.some((d) => d.documentType === "ID_CARD");
  const hasPassport = docs.some((d) => d.documentType === "PASSPORT");
  const canManageDocs = Boolean(data.canManageDocuments);

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead
        title={`Agent Statement — ${data.agent.name}`}
        subtitle={`${data.agent.agentCode} (${data.agent.agentType}) · ${data.agent.phone}`}
      />

      <div className="no-print">
        <PageHeader
          kicker={`Agent Ledger · ${data.agent.agentCode}`}
          title={data.agent.name}
          subtitle={`${data.agent.agentType.toUpperCase()} · ${data.agent.country} · ${data.agent.phone}`}
          actions={
            <>
              <Link href="/travel/agents" className="gp-btn gp-btn-ghost">
                <ArrowLeft className="h-4 w-4" /> Back
              </Link>
              <button type="button" className="gp-btn gp-btn-primary" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print A4 Statement
              </button>
            </>
          }
        />
      </div>

      <div className="gp-kpi-grid">
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Passengers</span><p className="gp-money mt-1 text-xl">{data.summary.totalPassengers}</p></div>
        <div className="gp-card p-3.5 border-l-4 border-l-rose-600">
          <span className="text-xs font-bold uppercase text-rose-700">Invoice Receivable</span>
          <p className="gp-money mt-1 text-xl text-rose-700">{moneyTk(data.summary.invoiceReceivable || 0)}</p>
          <p className="text-[0.68rem] text-[#64748B]">Open invoice balances billed to this agent</p>
        </div>
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Total Billing</span><p className="gp-money mt-1 text-xl">{moneyTk(data.summary.totalBilling)}</p></div>
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-emerald-700">Total Collected</span><p className="gp-money mt-1 text-xl text-emerald-700">{moneyTk(data.summary.totalCollected)}</p></div>
        <div className="gp-card p-3.5">
          <span className="text-xs font-bold uppercase text-sky-700">Unallocated Advance</span>
          <p className="gp-money mt-1 text-xl text-sky-700">{moneyTk(data.summary.unallocatedAdvance ?? data.summary.advanceBalance)}</p>
          <p className="text-[0.68rem] text-[#64748B]">Legacy net advance; receipt-level allocations are not yet enabled</p>
        </div>
        <div className="gp-card p-3.5">
          <span className="text-xs font-bold uppercase text-violet-700">Commission Payable</span>
          <p className="gp-money mt-1 text-xl text-violet-700">{data.summary.commissionPayable == null ? "Not tracked" : moneyTk(data.summary.commissionPayable)}</p>
          <p className="text-[0.68rem] text-[#64748B]">Commission subledger / account mapping pending approval</p>
        </div>
      </div>

      <div className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#475569]">
        <span className="font-bold text-[#0F172A]">Opening Balance:</span>{" "}
        {["agent_owes", "legacy_agent_owes"].includes(String(data.agent.openingBalanceType || data.summary.openingBalanceClass))
          ? "Agent Owes Us"
          : ["advance_held", "legacy_advance_held"].includes(String(data.agent.openingBalanceType || data.summary.openingBalanceClass))
            ? "Agent Advance Held"
            : "None"}
        {" · "}Amount: {moneyTk(Math.abs(data.agent.openingBalance || 0))}
        {" · "}Effective: {data.agent.openingBalanceDate ? fmtDate(data.agent.openingBalanceDate) : "Not recorded"}
        {" · "}Reference: {data.agent.openingBalanceRef || "Not recorded"}
        {String(data.agent.openingBalanceType || data.summary.openingBalanceClass || "").startsWith("legacy_") ? (
          <span className="ml-2 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[0.64rem] font-bold text-amber-800">Legacy — not backfilled</span>
        ) : null}
      </div>

      <div className="dash-panel grid gap-2 p-3 sm:grid-cols-3 sm:items-end no-print">
        <Field label="From Date"><input type="date" className="gp-input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To Date"><input type="date" className="gp-input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <div className="flex gap-2">
          <button type="button" className="gp-btn gp-btn-primary flex-1" onClick={() => void load()}>Filter</button>
          <button type="button" className="gp-btn gp-btn-ghost" onClick={() => { setFrom(""); setTo(""); }}>Reset</button>
        </div>
      </div>

      {/* Private Identification Documents Management */}
      <div className="dash-panel space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 font-bold text-[#0F172A]">
              <ShieldCheck className="h-4 w-4 text-[#0284C7]" />
              Identification Documents
            </h2>
            <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] font-bold">
              {hasPhoto ? (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700">
                  Photo Attached
                </span>
              ) : null}
              {hasIdCard ? (
                <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[#0284C7]">
                  ID Card Attached
                </span>
              ) : null}
              {hasPassport ? (
                <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[#0284C7]">
                  Passport Attached
                </span>
              ) : null}
              {docs.length === 0 ? (
                <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-slate-600">
                  No Documents — Existing Agent
                </span>
              ) : null}
            </div>
          </div>

          {canManageDocs ? (
            <div className="flex flex-wrap items-center gap-2">
              <select
                className="gp-input w-auto text-xs"
                value={addDocType}
                onChange={(e) => {
                  const t = e.target.value as "PHOTO" | "ID_CARD" | "PASSPORT";
                  setAddDocType(t);
                  setAddDocSide(t === "ID_CARD" ? "FRONT" : "COMBINED");
                }}
              >
                <option value="PHOTO">Agent Photo</option>
                <option value="ID_CARD">ID Card</option>
                <option value="PASSPORT">Passport Copy</option>
              </select>
              {addDocType === "ID_CARD" ? (
                <select
                  className="gp-input w-auto text-xs"
                  value={addDocSide}
                  onChange={(e) => setAddDocSide(e.target.value as "FRONT" | "BACK" | "COMBINED")}
                >
                  <option value="FRONT">Front Side</option>
                  <option value="BACK">Back Side</option>
                  <option value="COMBINED">Combined PDF</option>
                </select>
              ) : null}
              <label className="gp-btn gp-btn-primary cursor-pointer text-xs">
                {docBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                Add / Attach Document
                <input
                  type="file"
                  className="hidden"
                  accept={
                    addDocType === "PHOTO"
                      ? ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                      : ".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                  }
                  disabled={docBusy}
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    e.target.value = "";
                    void uploadOrReplaceDocument(addDocType, addDocSide, f);
                  }}
                />
              </label>
            </div>
          ) : null}
        </div>

        {docError ? <AlertBanner tone="error" message={docError} onClose={() => setDocError("")} /> : null}
        {docNotice ? <AlertBanner tone="success" message={docNotice} onClose={() => setDocNotice("")} /> : null}

        {docs.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3 text-xs text-[#64748B]">
            No identification documents attached yet. Use the upload selector above to attach a photo, ID card, or passport copy.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {docs.map((doc) => {
              const Icon =
                doc.documentType === "PHOTO"
                  ? Camera
                  : doc.documentType === "ID_CARD"
                    ? CreditCard
                    : FileText;
              const typeLabel =
                doc.documentType === "PHOTO"
                  ? "Agent Photo"
                  : doc.documentType === "ID_CARD"
                    ? `ID Card (${doc.documentSide})`
                    : "Passport Copy";
              return (
                <div key={doc._id} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0B0F19] text-[#38BDF8]">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-[#0F172A]">{typeLabel}</p>
                        <p className="truncate text-[11px] text-[#475569]" title={doc.originalFileName}>
                          {doc.originalFileName}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold text-[#64748B]">
                      {fmtDocBytes(doc.fileSize)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      className="gp-btn gp-btn-ghost px-2 py-1 text-xs"
                      onClick={() => void openDocumentPreview(doc._id)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Preview
                    </button>
                    <a
                      href={`/api/travel/agents/${params.id}/documents?docId=${doc._id}&download=1`}
                      className="gp-btn gp-btn-ghost px-2 py-1 text-xs"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </a>
                    {canManageDocs ? (
                      <>
                        <label className="gp-btn gp-btn-ghost cursor-pointer px-2 py-1 text-xs">
                          <RefreshCw className="h-3.5 w-3.5" />
                          Replace
                          <input
                            type="file"
                            className="hidden"
                            accept={
                              doc.documentType === "PHOTO"
                                ? ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                                : ".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                            }
                            onChange={(e) => {
                              const f = e.target.files?.[0] || null;
                              e.target.value = "";
                              void uploadOrReplaceDocument(
                                doc.documentType,
                                doc.documentSide,
                                f,
                                doc._id,
                              );
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          className="gp-btn gp-btn-ghost px-2 py-1 text-xs text-rose-700 hover:bg-rose-50"
                          onClick={() => void deleteDocument(doc._id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Modal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={previewDoc ? `${previewDoc.documentType} — ${previewDoc.originalFileName}` : "Preview"}
        wide
      >
        {previewDoc ? (
          <div className="space-y-3">
            {previewDoc.mimeType === "application/pdf" ? (
              <iframe
                src={previewDoc.dataUrl}
                title={previewDoc.originalFileName}
                className="h-[65vh] w-full rounded-lg border border-[#E2E8F0]"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewDoc.dataUrl}
                alt={previewDoc.originalFileName}
                className="mx-auto max-h-[65vh] w-auto rounded-lg border border-[#E2E8F0] object-contain"
              />
            )}
            <div className="flex justify-end gap-2">
              <a
                href={`/api/travel/agents/${params.id}/documents?docId=${previewDoc._id}&download=1`}
                className="gp-btn gp-btn-primary"
              >
                <Download className="h-4 w-4" />
                Download File
              </a>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setPreviewDoc(null)}>
                Close
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <div className="dash-panel space-y-2">
        <h2 className="font-bold text-[#0F172A]">Transaction Ledger Statement</h2>
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr><th>Date</th><th>Type</th><th>Reference</th><th>Passenger</th><th>Notes</th><th>Debit (Bill)</th><th>Credit (Paid)</th><th>Balance</th></tr>
            </thead>
            <tbody>
              {data.statement.length === 0 ? (
                <tr><td colSpan={8} className="p-4 text-center text-xs text-[#64748B]">No ledger entries in this period.</td></tr>
              ) : (
                data.statement.map((row) => (
                  <tr key={row._id}>
                    <td>{fmtDate(row.entryDate)}</td>
                    <td className="uppercase text-xs font-bold">{row.entryType}</td>
                    <td className="font-mono text-xs">{row.referenceNo}</td>
                    <td>{row.passengerId?.fullName || "—"}</td>
                    <td>{row.note}</td>
                    <td className="gp-money">{row.debit > 0 ? moneyTk(row.debit) : "—"}</td>
                    <td className="gp-money text-emerald-700">{row.credit > 0 ? moneyTk(row.credit) : "—"}</td>
                    <td className="gp-money font-bold">{moneyTk(row.runningBalance)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="dash-panel space-y-2">
        <h2 className="font-bold text-[#0F172A]">Agent Invoices ({data.invoices.length})</h2>
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr><th>Invoice</th><th>Passenger</th><th>Purpose</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th></tr>
            </thead>
            <tbody>
              {data.invoices.map((inv) => (
                <tr key={inv._id}>
                  <td><Link href={`/travel/invoices/${inv._id}`} className="font-bold text-[#0284C7] hover:underline">{inv.invoiceNo}</Link></td>
                  <td>{inv.passengerId?.fullName || "—"}</td>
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
      </div>
    </div>
  );
}
