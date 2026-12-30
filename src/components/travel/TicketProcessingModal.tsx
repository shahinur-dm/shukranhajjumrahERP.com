"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileText,
  Plane,
  Printer,
  RefreshCw,
  Ticket as TicketIcon,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { moneyTk } from "@/components/travel/TravelUI";
import {
  emptyServiceBillingState,
  serializeServiceBillingPayload,
  ServiceBillingSection,
  type ServiceBillingFormState,
} from "@/components/travel/ServiceBillingSection";

export type TicketDocumentMeta = {
  fileName: string;
  mimeType: string;
  fileSize: number;
  uploadedAt?: string | Date | null;
};

export type TicketModalTaskData = {
  paxId: string;
  paxName: string;
  paxCode: string;
  status: string;
  pnrNumber: string;
  ticketNumber: string;
  flightDate: string;
  ticketDeliveredAt: string;
  ticketMode?: "standalone" | "package_included" | null;
  ticketInvoiceId?: string | null;
  ticketVendorBillId?: string | null;
  notes: string;
  ticketDocumentId: string | null;
  ticketDocumentMeta: TicketDocumentMeta | null;
};

type StagedTicketDoc = {
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
};

const ACCEPT_ATTR = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";
const MAX_TICKET_BYTES = 10 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const m = dataUrl.match(/^data:([^;,]+);base64,(.+)$/);
  if (!m) throw new Error("Invalid file data");
  const bin = atob(m[2]);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    arr[i] = bin.charCodeAt(i);
  }
  return new Blob([arr], { type: m[1] });
}

function TicketProcessingModalInner({
  initial,
  onClose,
  onSaved,
}: {
  initial: TicketModalTaskData;
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
}) {
  const [status, setStatus] = useState(initial.status || "pending");
  const [pnrNumber, setPnrNumber] = useState(initial.pnrNumber || "");
  const [ticketNumber, setTicketNumber] = useState(initial.ticketNumber || "");
  const [flightDate, setFlightDate] = useState(initial.flightDate || "");
  const [ticketDeliveredAt, setTicketDeliveredAt] = useState(initial.ticketDeliveredAt || "");
  const [ticketMode, setTicketMode] = useState<"" | "standalone" | "package_included">(initial.ticketMode || "");
  const [ticketInvoiceId, setTicketInvoiceId] = useState(initial.ticketInvoiceId || "");
  const [ticketVendorBillId, setTicketVendorBillId] = useState(initial.ticketVendorBillId || "");
  const [linkInvoices, setLinkInvoices] = useState<Array<{ _id: string; invoiceNo?: string; purposeCode?: string; purposeName?: string; totalAmount?: number; outstandingAmount?: number }>>([]);
  const [linkBills, setLinkBills] = useState<Array<{ _id: string; billNo?: string; serviceType?: string; totalCost?: number; invoiceId?: string | { _id?: string; invoiceNo?: string } }>>([]);
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [notes, setNotes] = useState(initial.notes || "");
  const [serviceBilling, setServiceBilling] = useState<ServiceBillingFormState>(() =>
    emptyServiceBillingState(initial.flightDate || undefined),
  );

  const persistedDocId = initial.ticketDocumentId || null;
  const persistedMeta = initial.ticketDocumentMeta || null;
  const mouseDownOnBackdropRef = useRef(false);
  const [stagedDoc, setStagedDoc] = useState<StagedTicketDoc | null>(null);
  const [markedRemoved, setMarkedRemoved] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string>("");
  const [previewLoading, setPreviewLoading] = useState(false);

  const [printing, setPrinting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewBlobRef = useRef<string | null>(null);

  const clearPreviewBlob = useCallback(() => {
    if (previewBlobRef.current) {
      URL.revokeObjectURL(previewBlobRef.current);
      previewBlobRef.current = null;
    }
  }, []);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
      clearPreviewBlob();
    };
  }, [saving, onClose, clearPreviewBlob]);

  // Finance links: load this passenger's sale invoices and vendor purchase bills.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      setLinkLoading(true);
      setLinkError("");
      fetch(`/api/travel/passengers/${initial.paxId}`)
        .then(async (res) => {
          const json = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(json.message || json.error || "Could not load invoices and vendor bills.");
          if (cancelled) return;
          setLinkInvoices(Array.isArray(json.data?.invoices) ? json.data.invoices : []);
          setLinkBills(Array.isArray(json.data?.vendorBills) ? json.data.vendorBills : []);
        })
        .catch((err) => {
          if (!cancelled) setLinkError(err instanceof Error ? err.message : "Could not load invoice/bill links.");
        })
        .finally(() => {
          if (!cancelled) setLinkLoading(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [initial.paxId]);

  const eligibleInvoices = useMemo(
    () => linkInvoices.filter((inv) => {
      if (ticketMode === "standalone") return inv.purposeCode === "air_ticket";
      if (ticketMode === "package_included") return ["umrah", "hajj"].includes(String(inv.purposeCode));
      return false;
    }),
    [linkInvoices, ticketMode],
  );
  const eligibleBills = useMemo(
    () => linkBills.filter((bill) => {
      if (!ticketInvoiceId) return false;
      const billInvoiceId = typeof bill.invoiceId === "object" && bill.invoiceId ? bill.invoiceId._id : bill.invoiceId;
      return String(billInvoiceId || "") === ticketInvoiceId;
    }),
    [linkBills, ticketInvoiceId],
  );

  const activeDocInfo = useMemo(() => {
    if (stagedDoc) {
      return {
        source: "staged" as const,
        fileName: stagedDoc.originalFileName,
        mimeType: stagedDoc.mimeType,
        fileSize: stagedDoc.fileSize,
      };
    }
    if (!markedRemoved && persistedDocId && persistedMeta?.fileName) {
      return {
        source: "persisted" as const,
        fileName: persistedMeta.fileName,
        mimeType: persistedMeta.mimeType,
        fileSize: persistedMeta.fileSize,
      };
    }
    return null;
  }, [stagedDoc, markedRemoved, persistedDocId, persistedMeta]);

  const canPrint = Boolean(activeDocInfo) && uploadProgress === null;

  async function handleFileChosen(file: File | undefined | null) {
    if (!file) return;
    setUploadError("");
    setConfirmRemove(false);

    if (file.size === 0) {
      setUploadError("Selected ticket file is empty.");
      return;
    }
    if (file.size > MAX_TICKET_BYTES) {
      setUploadError("Ticket document exceeds the 10MB maximum size limit.");
      return;
    }

    setUploadProgress(5);
    try {
      const fd = new FormData();
      fd.append("file", file);

      const result = await new Promise<{ ok: boolean; validated?: StagedTicketDoc; message?: string }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", `/api/travel/passengers/${initial.paxId}/ticket-document?validateOnly=1`);
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const pct = Math.min(95, Math.max(10, Math.round((ev.loaded / ev.total) * 90)));
            setUploadProgress(pct);
          }
        };
        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText || "{}");
            if (xhr.status >= 200 && xhr.status < 300 && parsed.validated) {
              setUploadProgress(100);
              resolve(parsed);
            } else {
              reject(new Error(parsed.message || parsed.error || "Ticket file validation failed."));
            }
          } catch {
            reject(new Error("Unexpected response while verifying ticket document."));
          }
        };
        xhr.onerror = () => reject(new Error("Network error while uploading ticket file."));
        xhr.send(fd);
      });

      if (result.validated) {
        clearPreviewBlob();
        setStagedDoc(result.validated);
        setMarkedRemoved(false);
        setPreviewOpen(false);
        setPreviewUrl(null);
        setTimeout(() => setUploadProgress(null), 250);
      }
    } catch (err) {
      setUploadProgress(null);
      setUploadError(err instanceof Error ? err.message : "Failed to upload ticket document.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function togglePreview() {
    if (!activeDocInfo) return;
    if (previewOpen) {
      setPreviewOpen(false);
      return;
    }
    setPreviewLoading(true);
    setUploadError("");
    try {
      clearPreviewBlob();
      if (activeDocInfo.source === "staged" && stagedDoc) {
        if (stagedDoc.mimeType === "application/pdf") {
          const blobUrl = URL.createObjectURL(dataUrlToBlob(stagedDoc.dataUrl));
          previewBlobRef.current = blobUrl;
          setPreviewUrl(blobUrl);
        } else {
          setPreviewUrl(stagedDoc.dataUrl);
        }
        setPreviewMime(stagedDoc.mimeType);
      } else if (persistedDocId) {
        if (activeDocInfo.mimeType === "application/pdf") {
          setPreviewUrl(
            `/api/travel/passengers/${initial.paxId}/ticket-document?docId=${encodeURIComponent(persistedDocId)}&inline=1`,
          );
          setPreviewMime("application/pdf");
        } else {
          const res = await fetch(
            `/api/travel/passengers/${initial.paxId}/ticket-document?docId=${encodeURIComponent(persistedDocId)}`,
          );
          const json = await res.json();
          if (!res.ok || !json.data?.dataUrl) {
            throw new Error(json.message || "Could not load ticket preview.");
          }
          setPreviewUrl(json.data.dataUrl);
          setPreviewMime(json.data.mimeType || activeDocInfo.mimeType);
        }
      }
      setPreviewOpen(true);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Unable to preview ticket document.");
    } finally {
      setPreviewLoading(false);
    }
  }

  function printPdfFromUrl(pdfUrl: string, revokeAfter: boolean) {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "1px";
    iframe.style.height = "1px";
    iframe.style.opacity = "0";
    iframe.style.border = "0";
    iframe.setAttribute("aria-hidden", "true");
    iframe.src = pdfUrl;
    document.body.appendChild(iframe);

    iframe.onload = () => {
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          window.open(pdfUrl, "_blank", "noopener,noreferrer");
        } finally {
          setTimeout(() => {
            iframe.remove();
            if (revokeAfter) URL.revokeObjectURL(pdfUrl);
          }, 60000);
        }
      }, 200);
    };
  }

  async function handlePrintTicket() {
    if (!canPrint || !activeDocInfo) return;
    setPrinting(true);
    setUploadError("");

    try {
      let docMime = activeDocInfo.mimeType;
      let docDataUrl = stagedDoc?.dataUrl || "";

      if (activeDocInfo.source === "persisted" && persistedDocId) {
        if (docMime === "application/pdf") {
          const res = await fetch(
            `/api/travel/passengers/${initial.paxId}/ticket-document?docId=${encodeURIComponent(persistedDocId)}&inline=1`,
          );
          if (!res.ok) throw new Error("Failed to fetch ticket PDF for printing.");
          const blob = await res.blob();
          const pdfBlobUrl = URL.createObjectURL(blob);
          printPdfFromUrl(pdfBlobUrl, true);
          return;
        }
        const res = await fetch(
          `/api/travel/passengers/${initial.paxId}/ticket-document?docId=${encodeURIComponent(persistedDocId)}`,
        );
        const json = await res.json();
        if (!res.ok || !json.data?.dataUrl) {
          throw new Error(json.message || "Failed to retrieve ticket for printing.");
        }
        docDataUrl = json.data.dataUrl;
        docMime = json.data.mimeType || docMime;
      }

      if (docMime === "application/pdf") {
        const blob = dataUrlToBlob(docDataUrl);
        const pdfBlobUrl = URL.createObjectURL(blob);
        printPdfFromUrl(pdfBlobUrl, true);
        return;
      }

      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      iframe.setAttribute("aria-hidden", "true");
      document.body.appendChild(iframe);

      const safeTitle = `${initial.paxName} Ticket`.replace(/[<>&"]/g, "");
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!doc || !iframe.contentWindow) {
        iframe.remove();
        throw new Error("Print frame could not be initialized.");
      }
      doc.open();
      doc.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${safeTitle}</title>
  <style>
    @page { size: A4; margin: 10mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: 100%; background: #ffffff; }
    .ticket-print-sheet { width: 100%; min-height: 100vh; display: flex; align-items: center; justify-content: center; }
    .ticket-print-sheet img { max-width: 100%; max-height: 277mm; width: auto; height: auto; object-fit: contain; display: block; }
  </style>
</head>
<body>
  <div class="ticket-print-sheet"><img id="ticket-img" src="${docDataUrl}" alt="${safeTitle}" /></div>
</body>
</html>`);
      doc.close();

      const img = doc.getElementById("ticket-img") as HTMLImageElement | null;
      const triggerPrint = () => {
        setTimeout(() => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } finally {
            setTimeout(() => iframe.remove(), 60000);
          }
        }, 80);
      };
      if (img && !img.complete) {
        img.onload = triggerPrint;
        img.onerror = () => {
          iframe.remove();
          setUploadError("Unable to render ticket image for printing.");
        };
      } else {
        triggerPrint();
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Failed to prepare ticket for printing.");
    } finally {
      setPrinting(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving || uploadProgress !== null) return;
    setSaving(true);
    setSaveError("");

    try {
      const payload: Record<string, unknown> = {
        taskType: "ticket",
        status,
        notes,
      };

      if (status === "completed") {
        payload.pnrNumber = pnrNumber.trim();
        payload.ticketNumber = ticketNumber.trim();
        payload.flightDate = flightDate || null;
        payload.ticketDeliveredAt = ticketDeliveredAt || null;
        payload.ticketMode = ticketMode || null;
        payload.ticketInvoiceId = ticketInvoiceId || null;
        payload.ticketVendorBillId = ticketVendorBillId || null;
      }

      if (stagedDoc) {
        payload.ticketAction = persistedDocId ? "replace" : "attach";
        payload.ticketDocument = {
          fileName: stagedDoc.originalFileName,
          claimedMime: stagedDoc.mimeType,
          dataUrl: stagedDoc.dataUrl,
        };
      } else if (markedRemoved && persistedDocId) {
        payload.ticketAction = "remove";
      }

      const billingPayload = serializeServiceBillingPayload(serviceBilling, "ticket");
      if (billingPayload) {
        payload.serviceBilling = billingPayload;
      }

      const res = await fetch(`/api/travel/passengers/${initial.paxId}/tasks`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.message || json.error || "Failed to save Ticket Processing status.");
      }

      await onSaved(`Ticket status updated for ${initial.paxName}`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to save Ticket Processing status.");
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[rgba(11,15,25,0.62)] p-3 sm:p-5 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        mouseDownOnBackdropRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const startedOnBackdrop = mouseDownOnBackdropRef.current;
        mouseDownOnBackdropRef.current = false;
        if (startedOnBackdrop && e.target === e.currentTarget && !saving) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ticket-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="flex w-[min(1260px,94vw)] max-h-[92vh] flex-col overflow-hidden rounded-2xl border border-[#1E293B] bg-white shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between bg-[#0B0F19] px-6 py-4 text-white border-b border-[#1E293B]">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#38BDF8]">
              Shukran Air International ERP
            </p>
            <h2 id="ticket-modal-title" className="mt-0.5 text-lg font-extrabold tracking-tight text-white">
              Ticket Processing — {initial.paxName}
            </h2>
            <p className="text-xs text-[#94A3B8]">
              {initial.paxCode} · Updating Ticket stage independently. Other stages remain untouched.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F172A] border border-[#1E293B] text-[#38BDF8]">
              <Plane className="h-4 w-4" />
            </span>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              aria-label="Close Ticket Processing modal"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#334155] bg-[#111827] text-[#E2E8F0] hover:border-[#38BDF8] hover:text-white transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 space-y-6 bg-white">
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0B0F19]">
              <ClipboardCheck className="h-4 w-4 text-[#0EA5E9]" />
              <span>Processing Status</span>
            </div>
            <div>
              <label htmlFor="ticket-status-select" className="mb-1.5 block text-xs font-semibold text-[#475569]">
                Status
              </label>
              <select
                id="ticket-status-select"
                className="gp-input"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="pending">Pending</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="rejected">Rejected / Failed</option>
              </select>
            </div>
          </section>

          {status === "completed" ? (
            <section className="space-y-3 border-t border-[#E2E8F0] pt-5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0B0F19]">
                <TicketIcon className="h-4 w-4 text-[#0EA5E9]" />
                <span>Flight &amp; Ticket Information</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ticket-pnr-input" className="mb-1.5 block text-xs font-semibold text-[#475569]">
                    PNR / PNL Number
                  </label>
                  <input
                    id="ticket-pnr-input"
                    type="text"
                    className="gp-input"
                    value={pnrNumber}
                    onChange={(e) => setPnrNumber(e.target.value)}
                    placeholder="Enter PNR / PNL number..."
                    maxLength={80}
                  />
                </div>
                <div>
                  <label htmlFor="ticket-number-input" className="mb-1.5 block text-xs font-semibold text-[#475569]">
                    Ticket Number
                  </label>
                  <input
                    id="ticket-number-input"
                    type="text"
                    className="gp-input"
                    value={ticketNumber}
                    onChange={(e) => setTicketNumber(e.target.value)}
                    placeholder="Enter ticket number..."
                    maxLength={80}
                  />
                </div>
                <div className="md:col-span-2">
                  <div className="mb-1.5 flex items-center justify-between">
                    <label htmlFor="ticket-flight-date" className="block text-xs font-semibold text-[#475569]">
                      Flight Date (Optional)
                    </label>
                    {flightDate ? (
                      <button
                        type="button"
                        onClick={() => setFlightDate("")}
                        className="text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                      >
                        Clear Flight Date
                      </button>
                    ) : null}
                  </div>
                  <div className="relative flex items-center">
                    <Calendar className="pointer-events-none absolute left-3 h-4 w-4 text-[#64748B]" />
                    <input
                      id="ticket-flight-date"
                      type="date"
                      className="gp-input gp-input-icon-left"
                      value={flightDate}
                      onChange={(e) => setFlightDate(e.target.value)}
                    />
                  </div>
                </div>
                <div className="md:col-span-2">
                  <div className="mb-1.5 flex items-center justify-between">
                    <label htmlFor="ticket-delivered-at" className="block text-xs font-semibold text-[#475569]">
                      Actual Delivery Date (separate from document upload)
                    </label>
                    {ticketDeliveredAt ? (
                      <button
                        type="button"
                        onClick={() => setTicketDeliveredAt("")}
                        className="text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                      >
                        Clear Delivery Date
                      </button>
                    ) : null}
                  </div>
                  <div className="relative flex items-center">
                    <Calendar className="pointer-events-none absolute left-3 h-4 w-4 text-[#64748B]" />
                    <input
                      id="ticket-delivered-at"
                      type="date"
                      className="gp-input gp-input-icon-left"
                      value={ticketDeliveredAt}
                      onChange={(e) => setTicketDeliveredAt(e.target.value)}
                    />
                  </div>
                  <p className="mt-1 text-[0.68rem] text-[#64748B]">
                    Uploading a ticket document does not change this delivery date. Status/document saves create no financial posting.
                  </p>
                </div>
                <div className="md:col-span-2 border-t border-[#E2E8F0] pt-4">
                  <p className="text-xs font-bold text-[#0B0F19]">Ticket finance linkage</p>
                  <p className="mt-1 text-[0.68rem] text-[#64748B]">
                    Link this ticket to its existing sale/package invoice and purchase vendor bill. A standalone ticket needs an Air Ticket invoice; a package-included ticket links to the Umrah/Hajj package invoice and is not a separate ticket sale. The ticket document, status and delivery date do not post any accounting entry.
                  </p>
                  {linkError ? <p className="mt-2 text-xs font-semibold text-rose-600">{linkError}</p> : null}
                  <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
                    <div>
                      <label htmlFor="ticket-finance-mode" className="mb-1.5 block text-xs font-semibold text-[#475569]">Ticket Classification</label>
                      <select
                        id="ticket-finance-mode"
                        className="gp-input"
                        disabled={linkLoading || saving}
                        value={ticketMode}
                        onChange={(e) => {
                          setTicketMode(e.target.value as "" | "standalone" | "package_included");
                          setTicketInvoiceId("");
                          setTicketVendorBillId("");
                        }}
                      >
                        <option value="">Not linked yet</option>
                        <option value="standalone">Standalone ticket</option>
                        <option value="package_included">Included in package</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="ticket-finance-invoice" className="mb-1.5 block text-xs font-semibold text-[#475569]">Sale / Package Invoice</label>
                      <select
                        id="ticket-finance-invoice"
                        className="gp-input"
                        disabled={!ticketMode || linkLoading || saving}
                        value={ticketInvoiceId}
                        onChange={(e) => {
                          setTicketInvoiceId(e.target.value);
                          setTicketVendorBillId("");
                        }}
                      >
                        <option value="">Select invoice</option>
                        {eligibleInvoices.map((inv) => (
                          <option key={inv._id} value={inv._id}>
                            {inv.invoiceNo} — {inv.purposeName || inv.purposeCode} — {moneyTk(Number(inv.totalAmount || 0))}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="ticket-finance-bill" className="mb-1.5 block text-xs font-semibold text-[#475569]">Purchase Vendor Bill</label>
                      <select
                        id="ticket-finance-bill"
                        className="gp-input"
                        disabled={!ticketInvoiceId || linkLoading || saving}
                        value={ticketVendorBillId}
                        onChange={(e) => setTicketVendorBillId(e.target.value)}
                      >
                        <option value="">Select vendor bill</option>
                        {eligibleBills.map((bill) => (
                          <option key={bill._id} value={bill._id}>
                            {bill.billNo} — {bill.serviceType} — {moneyTk(Number(bill.totalCost || 0))}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <p className="mt-2 text-[0.68rem] text-[#64748B]">
                    {ticketMode && !eligibleInvoices.length && !linkLoading
                      ? "No matching invoice is available yet. Create the invoice first, then return here."
                      : ticketInvoiceId && !eligibleBills.length && !linkLoading
                        ? "No vendor bill linked to this invoice is available yet. Create the purchase bill first."
                        : "Choose both an invoice and a purchase bill to complete the linkage. Cost is counted once from the linked vendor bill."}
                  </p>
                </div>
              </div>
            </section>
          ) : null}

          <section className="space-y-3 border-t border-[#E2E8F0] pt-5">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0B0F19]">
              <FileText className="h-4 w-4 text-[#0EA5E9]" />
              <span>Ticket Document</span>
            </div>

            <div className="rounded-xl border border-[#BAE6FD] bg-[#F0F9FF]/70 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E0F2FE] text-[#0284C7]">
                  <Upload className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-bold text-[#0B0F19]">Upload Air Ticket</p>
                  <p className="text-xs text-[#475569]">
                    PDF, JPG, JPEG, PNG or WEBP · Max 10MB per ticket document
                  </p>
                </div>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPT_ATTR}
                className="sr-only"
                onChange={(e) => void handleFileChosen(e.target.files?.[0])}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={saving || uploadProgress !== null}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#0284C7] px-4 text-xs font-bold text-white shadow-sm hover:bg-[#0EA5E9] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {activeDocInfo ? <RefreshCw className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
                  <span>{activeDocInfo ? "Replace Ticket" : "Upload Ticket"}</span>
                </button>

                <button
                  type="button"
                  disabled={!canPrint || printing}
                  onClick={() => void handlePrintTicket()}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#0B0F19] px-4 text-xs font-bold text-white shadow-sm hover:bg-[#1E293B] disabled:cursor-not-allowed disabled:bg-[#334155] disabled:opacity-55 transition-colors cursor-pointer"
                >
                  <Printer className="h-4 w-4" />
                  <span>{printing ? "Preparing Print..." : "Print Ticket"}</span>
                </button>
              </div>

              {uploadProgress !== null ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#0284C7]">
                    <span>Verifying &amp; uploading ticket...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E0F2FE]">
                    <div
                      className="h-full bg-[#0EA5E9] transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              ) : null}

              {uploadError ? (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              ) : null}

              {!activeDocInfo ? (
                <p className="text-xs text-[#475569]">
                  Print becomes available after a valid ticket is attached.
                </p>
              ) : (
                <div className="rounded-lg border border-[#CBD5E1] bg-white p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#0B0F19]">
                          {activeDocInfo.fileName}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          {formatBytes(activeDocInfo.fileSize)} · {activeDocInfo.mimeType} ·{" "}
                          <span className="font-semibold text-emerald-700">
                            {activeDocInfo.source === "staged"
                              ? "Uploaded & staged (click Save Status to attach)"
                              : "Saved in secure storage"}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void togglePreview()}
                        disabled={previewLoading}
                        className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-semibold text-[#0B0F19] hover:border-[#0EA5E9] hover:text-[#0284C7] cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>{previewLoading ? "Loading..." : previewOpen ? "Hide Preview" : "Preview"}</span>
                      </button>

                      {activeDocInfo.source === "persisted" && persistedDocId ? (
                        <a
                          href={`/api/travel/passengers/${initial.paxId}/ticket-document?docId=${encodeURIComponent(persistedDocId)}&download=1`}
                          className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-semibold text-[#0B0F19] hover:border-[#0EA5E9] hover:text-[#0284C7]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Download</span>
                        </a>
                      ) : null}

                      {!confirmRemove ? (
                        <button
                          type="button"
                          onClick={() => setConfirmRemove(true)}
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove Ticket</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1 rounded-md border border-red-300 bg-red-50 px-2 py-1 text-[11px]">
                          <span className="font-semibold text-red-700">Confirm remove?</span>
                          <button
                            type="button"
                            onClick={() => {
                              clearPreviewBlob();
                              setStagedDoc(null);
                              setMarkedRemoved(true);
                              setPreviewOpen(false);
                              setPreviewUrl(null);
                              setConfirmRemove(false);
                            }}
                            className="font-bold text-red-700 underline cursor-pointer"
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemove(false)}
                            className="font-semibold text-[#475569] underline cursor-pointer ml-1"
                          >
                            No
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {previewOpen && previewUrl ? (
                    <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2">
                      {previewMime === "application/pdf" ? (
                        <iframe
                          src={previewUrl}
                          title="Ticket PDF Preview"
                          className="h-[340px] w-full rounded bg-white"
                        />
                      ) : (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={previewUrl}
                          alt="Uploaded ticket preview"
                          className="mx-auto max-h-[340px] w-auto rounded object-contain bg-white"
                        />
                      )}
                    </div>
                  ) : null}
                </div>
              )}

              {markedRemoved && persistedDocId && !stagedDoc ? (
                <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  <span>Attached ticket marked for removal when you click Save Status.</span>
                  <button
                    type="button"
                    onClick={() => setMarkedRemoved(false)}
                    className="font-bold underline cursor-pointer"
                  >
                    Undo
                  </button>
                </div>
              ) : null}
            </div>
          </section>

          <ServiceBillingSection
            passengerId={initial.paxId}
            taskType="ticket"
            value={serviceBilling}
            onChange={setServiceBilling}
          />

          <section className="space-y-2 border-t border-[#E2E8F0] pt-5">
            <label htmlFor="ticket-notes-input" className="block text-sm font-bold text-[#0B0F19]">
              Notes
            </label>
            <textarea
              id="ticket-notes-input"
              rows={3}
              className="gp-input min-h-[88px]"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Enter additional ticket or passenger notes..."
            />
          </section>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-6 py-3.5">
          <div className="min-w-0 flex-1">
            {saveError ? (
              <p className="text-xs font-semibold text-red-600">{saveError}</p>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="gp-btn gp-btn-ghost"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || uploadProgress !== null}
              className="gp-btn gp-btn-primary bg-[#0B0F19] hover:bg-[#1E293B]"
            >
              {saving ? "Saving..." : "Save Status"}
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body,
  );
}

export default function TicketProcessingModal({
  open,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial: TicketModalTaskData | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
}) {
  if (!open || !initial || typeof document === "undefined") return null;
  return <TicketProcessingModalInner key={initial.paxId} initial={initial} onClose={onClose} onSaved={onSaved} />;
}
