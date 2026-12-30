"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Calculator,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Download,
  Eye,
  FileText,
  FileUp,
  Loader2,
  Pencil,
  Plane,
  Plus,
  Printer,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  Wallet,
  XCircle,
} from "lucide-react";
import { AlertBanner, Field, Modal, PageHeader } from "@/components/ui";
import { SettlementManagerSection } from "@/components/travel/SettlementManagerSection";
import { fmtDate, moneyTk, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";
import { TRAVEL_PAYMENT_METHODS, TRAVEL_PAYMENT_METHOD_LABELS, type TravelPaymentMethod } from "@/lib/travel/payment-methods";

type AgentDocMeta = {
  _id: string;
  documentType: "PHOTO" | "ID_CARD" | "PASSPORT" | "PREVIOUS_LEDGER";
  documentSide: "FRONT" | "BACK" | "COMBINED";
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  amount?: number | null;
  balanceDirection?: "agent_owes" | "advance_held" | null;
  referenceNo?: string;
  documentDate?: string | null;
  notes?: string;
  uploadedByName?: string;
  createdAt?: string;
  updatedAt?: string;
};

type AgentAirTicketRow = {
  _id: string;
  ticketCode: string;
  passengerName?: string;
  passportNumber?: string;
  route?: string;
  airline?: string;
  flightNumber?: string;
  flightDate?: string | null;
  pnr?: string;
  gdsPnr?: string;
  airlinesPnr?: string;
  billingMode?: string;
  customerTotalAmount?: number;
  customerPaidAmount?: number;
  customerDueAmount?: number;
  customerPaymentStatus?: string;
  status?: string;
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
    airTicketTotal?: number;
    airTicketPaid?: number;
    airTicketDue?: number;
    previousDocsCount?: number;
    outstandingBalance: number;
    advanceBalance: number;
    unallocatedAdvance?: number;
    commissionPayable?: number | null;
    commissionPaid?: number;
    commissionAccrued?: number;
    commissionEstimated?: number;
    commissionRecovery?: number;
    totalBookings?: number;
    openingBalanceClass?: string;
  };
  receipts?: AgentReceiptRow[];
  commissions?: AgentCommissionRow[];
  commissionPayouts?: AgentCommissionPayoutRow[];
  airTickets?: AgentAirTicketRow[];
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
    purposeCode?: string;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    paymentStatus: string;
    invoiceDate?: string;
    createdAt?: string;
    passengerId?: { _id?: string; fullName: string };
  }[];
  documents?: AgentDocMeta[];
  canManageDocuments?: boolean;
  canManageFinance?: boolean;
};

type AgentReceiptAllocation = {
  invoiceId?: string | { _id?: string; invoiceNo?: string; purposeName?: string; outstandingAmount?: number };
  passengerId?: string | { fullName?: string; paxCode?: string };
  amount: number;
  source?: "receipt" | "advance";
  appliedAt?: string;
};

type AgentReceiptRow = {
  _id: string;
  receiptNo: string;
  amount: number;
  method: "cash" | "bank" | string;
  bankName?: string;
  bankAccount?: string;
  transactionRef?: string;
  paymentDate?: string;
  note?: string;
  status: "posted" | "reversed" | string;
  unallocatedAmount?: number;
  allocations?: AgentReceiptAllocation[];
};

type AgentCommissionRow = {
  _id: string;
  commissionNo: string;
  amount: number;
  paidAmount?: number;
  outstandingAmount?: number;
  approvalStatus: "pending" | "approved" | "rejected" | string;
  status: string;
  accrualPostedAt?: string | null;
  note?: string;
  createdAt?: string;
  invoiceId?: { _id?: string; invoiceNo?: string; purposeName?: string; purposeCode?: string };
  passengerId?: { fullName?: string; paxCode?: string };
};

type AgentCommissionPayoutRow = {
  _id: string;
  payoutNo: string;
  commissionId?: string | { _id?: string };
  amount: number;
  method: "cash" | "bank" | string;
  bankName?: string;
  transactionRef?: string;
  paymentDate?: string;
  status: "posted" | "reversed" | string;
};

type OpenInvoiceOption = {
  invoiceId?: string;
  invoiceNo?: string;
  passengerName?: string;
  debtorName?: string;
  purposeName?: string;
  outstandingAmount?: number;
  paymentStatus?: string;
};

type BankOption = { id: string; name: string; label?: string; accountNoMasked?: string; type?: string };

type AgentTab = "overview" | "finance" | "ledger" | "kyc";

function fmtDocBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function roundTwo(n: number) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

export default function AgentStatementPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<AgentStatementData | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [activeTab, setActiveTab] = useState<AgentTab>("overview");
  const [dueBreakdownOpen, setDueBreakdownOpen] = useState(true);
  const breakdownRef = useRef<HTMLDivElement>(null);

  // Previous Document & Opening Balance modal state
  const [openingModalOpen, setOpeningModalOpen] = useState(false);
  const [openingMode, setOpeningMode] = useState<"set" | "add">("set");
  const [openingDirection, setOpeningDirection] = useState<"agent_owes" | "advance_held">("agent_owes");
  const [openingAmount, setOpeningAmount] = useState("");
  const [openingDate, setOpeningDate] = useState(new Date().toISOString().slice(0, 10));
  const [openingRef, setOpeningRef] = useState("");
  const [openingNotes, setOpeningNotes] = useState("");
  const [openingFile, setOpeningFile] = useState<File | null>(null);
  const [openingBusy, setOpeningBusy] = useState(false);
  const [openingError, setOpeningError] = useState("");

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

  const [financeNotice, setFinanceNotice] = useState("");
  const [financeError, setFinanceError] = useState("");
  const [financeBusy, setFinanceBusy] = useState(false);
  const [banks, setBanks] = useState<BankOption[]>([]);
  const [openInvoices, setOpenInvoices] = useState<OpenInvoiceOption[]>([]);
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptForm, setReceiptForm] = useState({
    amount: "",
    method: "cash" as TravelPaymentMethod,
    bankAccountId: "",
    paymentDate: new Date().toISOString().slice(0, 10),
    transactionRef: "",
    note: "",
  });
  const [receiptAlloc, setReceiptAlloc] = useState<Record<string, string>>({});
  const [receiptError, setReceiptError] = useState("");
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [advanceOpen, setAdvanceOpen] = useState<AgentReceiptRow | null>(null);
  const [advanceInvoiceId, setAdvanceInvoiceId] = useState("");
  const [advanceAmount, setAdvanceAmount] = useState("");
  const [advanceError, setAdvanceError] = useState("");
  const [advanceBusy, setAdvanceBusy] = useState(false);
  const [commissionOpen, setCommissionOpen] = useState(false);
  const [commissionForm, setCommissionForm] = useState({ invoiceId: "", amount: "", note: "" });
  const [commissionError, setCommissionError] = useState("");
  const [commissionBusy, setCommissionBusy] = useState(false);
  const [payoutCommission, setPayoutCommission] = useState<AgentCommissionRow | null>(null);
  const [payoutForm, setPayoutForm] = useState({
    amount: "",
    method: "cash" as TravelPaymentMethod,
    bankAccountId: "",
    paymentDate: new Date().toISOString().slice(0, 10),
    transactionRef: "",
    note: "",
  });
  const [payoutError, setPayoutError] = useState("");
  const [payoutBusy, setPayoutBusy] = useState(false);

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

  function openOpeningBalanceModal(defaultMode?: "set" | "add") {
    if (!data) return;
    const current = Number(data.agent.openingBalance || 0);
    const mode = defaultMode || (current !== 0 ? "add" : "set");
    setOpeningMode(mode);
    setOpeningDirection(current < 0 && mode === "set" ? "advance_held" : "agent_owes");
    setOpeningAmount(mode === "set" && current !== 0 ? String(Math.abs(current)) : "");
    setOpeningDate(
      data.agent.openingBalanceDate && mode === "set"
        ? String(data.agent.openingBalanceDate).slice(0, 10)
        : new Date().toISOString().slice(0, 10),
    );
    setOpeningRef(mode === "set" ? data.agent.openingBalanceRef || "" : "");
    setOpeningNotes("");
    setOpeningFile(null);
    setOpeningError("");
    setOpeningModalOpen(true);
  }

  async function submitOpeningBalance(e: FormEvent) {
    e.preventDefault();
    setOpeningError("");
    const num = Number(openingAmount || 0);
    if (!Number.isFinite(num) || num < 0) {
      setOpeningError("Please enter a valid amount (0 or greater).");
      return;
    }
    if (openingMode === "add" && num === 0 && !openingFile) {
      setOpeningError("Enter a balance amount or attach a previous document.");
      return;
    }
    setOpeningBusy(true);
    try {
      const fd = new FormData();
      fd.append("mode", openingMode);
      fd.append("direction", openingDirection);
      fd.append("amount", String(num));
      fd.append("effectiveDate", openingDate);
      fd.append("reference", openingRef);
      fd.append("notes", openingNotes);
      if (openingFile) fd.append("file", openingFile);

      const res = await fetch(`/api/travel/agents/${params.id}/opening-balance`, {
        method: "POST",
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not update opening balance.");

      setOpeningModalOpen(false);
      setFinanceNotice("Opening balance & due calculation updated.");
      setActiveTab("overview");
      setDueBreakdownOpen(true);
      await load();
    } catch (err) {
      setOpeningError(err instanceof Error ? err.message : "Failed to save opening balance.");
    } finally {
      setOpeningBusy(false);
    }
  }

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
      setDocNotice("Document updated.");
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

  async function deleteDocument(doc: AgentDocMeta) {
    setDocError("");
    setDocNotice("");
    let recalculate = false;
    if (doc.documentType === "PREVIOUS_LEDGER" && Number(doc.amount || 0) > 0) {
      const dirLabel = doc.balanceDirection === "advance_held" ? "Admin Payable" : "Client Due";
      const ok = window.confirm(
        `Remove "${doc.originalFileName}" and also subtract ${moneyTk(Number(doc.amount))} (${dirLabel}) from the Opening Balance?\n\nPress OK to remove & recalculate balance, or Cancel to abort.`,
      );
      if (!ok) return;
      recalculate = true;
    } else if (!window.confirm(`Remove "${doc.originalFileName}"?`)) {
      return;
    }

    setDocBusy(true);
    try {
      const res = await fetch(
        `/api/travel/agents/${params.id}/documents?docId=${doc._id}${recalculate ? "&recalculate=1" : ""}`,
        { method: "DELETE" },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not remove document.");
      setDocNotice(
        recalculate
          ? "Previous document removed and opening balance recalculated."
          : "Document removed.",
      );
      await load();
    } catch (err) {
      setDocError(err instanceof Error ? err.message : "Failed to remove document.");
    } finally {
      setDocBusy(false);
    }
  }

  async function loadBanks() {
    const res = await fetch("/api/travel/payment-accounts");
    const json = await res.json().catch(() => ({}));
    if (res.ok) setBanks(Array.isArray(json.banks) ? json.banks : []);
  }

  async function loadOpenInvoices() {
    const res = await fetch("/api/travel/due-list?all=1");
    const json = await res.json().catch(() => ({}));
    if (res.ok) setOpenInvoices(Array.isArray(json.data) ? json.data : []);
    else setFinanceError(json.message || json.error || "Could not load open invoices.");
  }

  async function openReceiptModal() {
    setFinanceError("");
    setReceiptError("");
    setReceiptForm({
      amount: "",
      method: "cash",
      bankAccountId: "",
      paymentDate: new Date().toISOString().slice(0, 10),
      transactionRef: "",
      note: "",
    });
    setReceiptAlloc({});
    setInvoiceSearch("");
    setReceiptOpen(true);
    await Promise.all([loadBanks(), loadOpenInvoices()]);
  }

  async function submitReceipt() {
    setReceiptError("");
    const amount = Number(receiptForm.amount || 0);
    if (amount <= 0) {
      setReceiptError("Enter a receipt amount greater than zero.");
      return;
    }
    if (receiptForm.method !== "cash" && !receiptForm.bankAccountId) {
      setReceiptError("Select a payment account for a non-cash receipt.");
      return;
    }
    const allocations = Object.entries(receiptAlloc)
      .map(([invoiceId, amountText]) => ({ invoiceId, amount: Number(amountText || 0) }))
      .filter((a) => a.amount > 0);
    const allocated = allocations.reduce((s, a) => s + a.amount, 0);
    if (allocated > amount + 0.005) {
      setReceiptError("Allocated amounts cannot exceed the receipt amount.");
      return;
    }
    setReceiptBusy(true);
    try {
      const res = await fetch(`/api/travel/agents/${params.id}/receipts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          method: receiptForm.method,
          bankAccountId: receiptForm.method !== "cash" ? receiptForm.bankAccountId : undefined,
          paymentDate: receiptForm.paymentDate,
          transactionRef: receiptForm.transactionRef,
          note: receiptForm.note,
          allocations,
          idempotencyKey: `agent-ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not record the receipt.");
      setReceiptOpen(false);
      setFinanceNotice(`Agent receipt ${json?.data?.receipt?.receiptNo || ""} recorded.`);
      await load();
    } catch (err) {
      setReceiptError(err instanceof Error ? err.message : "Could not record the receipt.");
    } finally {
      setReceiptBusy(false);
    }
  }

  async function openAdvanceModal(receipt: AgentReceiptRow) {
    setFinanceError("");
    setAdvanceError("");
    setAdvanceInvoiceId("");
    setAdvanceAmount(String(receipt.unallocatedAmount || ""));
    setInvoiceSearch("");
    setAdvanceOpen(receipt);
    await loadOpenInvoices();
  }

  async function submitAdvance() {
    if (!advanceOpen) return;
    setAdvanceError("");
    const amount = Number(advanceAmount || 0);
    if (!advanceInvoiceId || amount <= 0) {
      setAdvanceError("Select an open invoice and enter a positive amount.");
      return;
    }
    setAdvanceBusy(true);
    try {
      const res = await fetch(`/api/travel/agents/${params.id}/receipts/${advanceOpen._id}/apply-advance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          allocations: [{ invoiceId: advanceInvoiceId, amount }],
          idempotencyKey: `advance-ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not apply the advance.");
      setAdvanceOpen(null);
      setFinanceNotice("Advance applied without a new cash movement.");
      await load();
    } catch (err) {
      setAdvanceError(err instanceof Error ? err.message : "Could not apply the advance.");
    } finally {
      setAdvanceBusy(false);
    }
  }

  async function reverseReceipt(receipt: AgentReceiptRow) {
    const reason = window.prompt(`Reason for reversing receipt ${receipt.receiptNo}?`, "Correction / reversal");
    if (reason === null) return;
    setFinanceBusy(true);
    setFinanceError("");
    try {
      const res = await fetch(`/api/travel/agents/${params.id}/receipts/${receipt._id}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not reverse the receipt.");
      setFinanceNotice(`Receipt ${receipt.receiptNo} reversed; invoices, cash/bank and GL were reversed.`);
      await load();
    } catch (err) {
      setFinanceError(err instanceof Error ? err.message : "Could not reverse the receipt.");
    } finally {
      setFinanceBusy(false);
    }
  }

  async function openCommissionModal() {
    setFinanceError("");
    setCommissionError("");
    setCommissionForm({ invoiceId: "", amount: "", note: "" });
    setCommissionOpen(true);
  }

  async function submitCommission() {
    setCommissionError("");
    const amount = Number(commissionForm.amount || 0);
    if (!commissionForm.invoiceId || amount <= 0) {
      setCommissionError("Select an invoice and enter a positive commission amount.");
      return;
    }
    setCommissionBusy(true);
    try {
      const res = await fetch(`/api/travel/agents/${params.id}/commissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: commissionForm.invoiceId,
          amount,
          note: commissionForm.note,
          idempotencyKey: `commission-ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not record the commission.");
      setCommissionOpen(false);
      setFinanceNotice("Commission recorded as pending approval.");
      await load();
    } catch (err) {
      setCommissionError(err instanceof Error ? err.message : "Could not record the commission.");
    } finally {
      setCommissionBusy(false);
    }
  }

  async function approveCommission(commission: AgentCommissionRow) {
    setFinanceBusy(true);
    setFinanceError("");
    try {
      const res = await fetch(`/api/travel/agents/${params.id}/commissions/${commission._id}/approve`, { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not approve the commission.");
      setFinanceNotice(json?.data?.payable
        ? `Commission ${commission.commissionNo} approved and posted as payable.`
        : `Commission ${commission.commissionNo} approved; it will become payable after package completion + full settlement.`);
      await load();
    } catch (err) {
      setFinanceError(err instanceof Error ? err.message : "Could not approve the commission.");
    } finally {
      setFinanceBusy(false);
    }
  }

  async function rejectCommission(commission: AgentCommissionRow) {
    const reason = window.prompt(`Rejection reason for ${commission.commissionNo}?`, "");
    if (reason === null) return;
    setFinanceBusy(true);
    setFinanceError("");
    try {
      const res = await fetch(`/api/travel/agents/${params.id}/commissions/${commission._id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not reject the commission.");
      setFinanceNotice(`Commission ${commission.commissionNo} rejected.`);
      await load();
    } catch (err) {
      setFinanceError(err instanceof Error ? err.message : "Could not reject the commission.");
    } finally {
      setFinanceBusy(false);
    }
  }

  async function openPayoutModal(commission: AgentCommissionRow) {
    setFinanceError("");
    setPayoutError("");
    setPayoutForm({
      amount: String(commission.outstandingAmount || ""),
      method: "cash",
      bankAccountId: "",
      paymentDate: new Date().toISOString().slice(0, 10),
      transactionRef: "",
      note: "",
    });
    setPayoutCommission(commission);
    await loadBanks();
  }

  async function submitPayout() {
    if (!payoutCommission) return;
    const amount = Number(payoutForm.amount || 0);
    if (amount <= 0) {
      setPayoutError("Enter a payout amount greater than zero.");
      return;
    }
    if (payoutForm.method !== "cash" && !payoutForm.bankAccountId) {
      setPayoutError("Select a payment account for a non-cash payout.");
      return;
    }
    setPayoutBusy(true);
    setPayoutError("");
    try {
      const res = await fetch(`/api/travel/agents/${params.id}/commissions/${payoutCommission._id}/payouts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          method: payoutForm.method,
          bankAccountId: payoutForm.method !== "cash" ? payoutForm.bankAccountId : undefined,
          paymentDate: payoutForm.paymentDate,
          transactionRef: payoutForm.transactionRef,
          note: payoutForm.note,
          idempotencyKey: `payout-ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not record the commission payout.");
      setPayoutCommission(null);
      setFinanceNotice("Commission payout recorded. No new commission expense was posted.");
      await load();
    } catch (err) {
      setPayoutError(err instanceof Error ? err.message : "Could not record the commission payout.");
    } finally {
      setPayoutBusy(false);
    }
  }

  async function reversePayout(commission: AgentCommissionRow, payout: AgentCommissionPayoutRow) {
    const reason = window.prompt(`Reason for reversing payout ${payout.payoutNo}?`, "Correction / reversal");
    if (reason === null) return;
    setFinanceBusy(true);
    setFinanceError("");
    try {
      const res = await fetch(`/api/travel/agents/${params.id}/commissions/${commission._id}/payouts/${payout._id}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not reverse the commission payout.");
      setFinanceNotice(`Payout ${payout.payoutNo} reversed; payable was restored without duplicating expense.`);
      await load();
    } catch (err) {
      setFinanceError(err instanceof Error ? err.message : "Could not reverse the commission payout.");
    } finally {
      setFinanceBusy(false);
    }
  }

  function focusBreakdown() {
    setActiveTab("overview");
    setDueBreakdownOpen(true);
    requestAnimationFrame(() => {
      breakdownRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  if (loading) return <div className="gp-desk p-6 text-sm text-[#64748B]">Loading agent ledger...</div>;
  if (!data) return <AlertBanner tone="error" message={error || "Agent not found"} />;

  const docs = data.documents || [];
  const previousDocs = docs.filter((d) => d.documentType === "PREVIOUS_LEDGER");
  const kycDocs = docs.filter((d) => d.documentType !== "PREVIOUS_LEDGER");
  const hasPhoto = kycDocs.some((d) => d.documentType === "PHOTO");
  const hasIdCard = kycDocs.some((d) => d.documentType === "ID_CARD");
  const hasPassport = kycDocs.some((d) => d.documentType === "PASSPORT");
  const canManageDocs = Boolean(data.canManageDocuments);
  const canManageFinance = Boolean(data.canManageFinance);
  const receipts = data.receipts || [];
  const commissions = data.commissions || [];
  const commissionPayouts = data.commissionPayouts || [];
  const airTickets = data.airTickets || [];
  const dueAirTickets = airTickets.filter(
    (t) => t.billingMode !== "package_included" && Number(t.customerDueAmount || 0) > 0,
  );
  const dueInvoices = data.invoices.filter((inv) => Number(inv.outstandingAmount || 0) > 0);
  const commissionInvoiceOptions = (data.invoices || []).filter((inv) => ["umrah", "hajj"].includes(String(inv.purposeCode || "")));

  // Core 1-glance financial metrics (single source of truth matching backend computeAgentReceivablesMap)
  const openingSigned = roundTwo(data.agent.openingBalance || 0);
  const openingDue = openingSigned > 0 ? openingSigned : 0;
  const invoiceReceivable = roundTwo(data.summary.invoiceReceivable || 0);
  const airTicketDue = roundTwo(data.summary.airTicketDue || 0);
  const clientDue = roundTwo(data.summary.outstandingBalance || 0);
  const unallocatedAdvance = roundTwo(data.summary.unallocatedAdvance ?? 0);
  const totalAdvanceHeld = roundTwo(roundTwo(data.summary.advanceBalance || 0) + unallocatedAdvance);
  const commissionPayable = roundTwo(data.summary.commissionPayable || 0);
  const commissionPendingApprovalOrSettlement = roundTwo(
    Math.max(0, Number(data.summary.commissionEstimated || 0) - Number(data.summary.commissionPaid || 0) - commissionPayable),
  );
  // How much Admin owes this agent (Advance Held + Approved Payable Commissions)
  const agentPayable = roundTwo(totalAdvanceHeld + commissionPayable);
  // Final net position: positive => Agent owes Admin; negative => Admin owes Agent
  const netPosition = roundTwo(clientDue - agentPayable);

  // Live preview inside Opening Balance modal
  const previewInputNum = Math.max(0, Number(openingAmount || 0) || 0);
  const previewSignedInput = previewInputNum === 0 ? 0 : openingDirection === "agent_owes" ? previewInputNum : -previewInputNum;
  const previewNextOpening = openingMode === "add" ? roundTwo(openingSigned + previewSignedInput) : roundTwo(previewSignedInput);
  const previewNetWithoutOpening = roundTwo((clientDue - data.summary.advanceBalance) - openingSigned);
  const previewRawClient = roundTwo(previewNetWithoutOpening + previewNextOpening);
  const previewNextClientDue = previewRawClient > 0 ? previewRawClient : 0;
  const previewNextAdvanceFromOpening = previewRawClient < 0 ? Math.abs(previewRawClient) : 0;
  const previewNextAgentPayable = roundTwo(previewNextAdvanceFromOpening + unallocatedAdvance + commissionPayable);
  const previewNextNet = roundTwo(previewNextClientDue - previewNextAgentPayable);

  const receiptSearchLower = invoiceSearch.trim().toLowerCase();
  const filteredOpenInvoices = openInvoices
    .filter((row) => {
      if (!receiptSearchLower) return true;
      return [row.invoiceNo, row.passengerName, row.debtorName, row.purposeName]
        .some((value) => String(value || "").toLowerCase().includes(receiptSearchLower));
    })
    .slice(0, 40);
  const receiptAllocatedPreview = Object.values(receiptAlloc).reduce((sum, value) => sum + Number(value || 0), 0);
  const receiptAdvancePreview = Math.max(0, Number(receiptForm.amount || 0) - receiptAllocatedPreview);

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead
        centerTitle={`STATEMENT — ${data.agent.name.toUpperCase()}`}
        centerSubtitle={`${data.agent.agentCode}${data.agent.country ? ` · ${data.agent.country}` : ""}`}
      />

      <div className="no-print">
        <PageHeader
          kicker={`Agent Profile & Ledger · ${data.agent.agentCode}`}
          title={data.agent.name}
          subtitle={`${data.agent.agentType.toUpperCase()} · ${data.agent.country} · ${data.agent.phone}`}
          actions={
            <>
              <Link href="/travel/agents" className="gp-btn gp-btn-ghost">
                <ArrowLeft className="h-4 w-4" /> Back
              </Link>
              {canManageDocs ? (
                <button
                  type="button"
                  className="gp-btn gp-btn-ghost border-[#BAE6FD] bg-[#F0F9FF] text-[#0284C7]"
                  onClick={() => openOpeningBalanceModal()}
                >
                  <FileUp className="h-4 w-4" /> Previous Doc &amp; Balance
                </button>
              ) : null}
              {canManageFinance ? (
                <button type="button" className="gp-btn gp-btn-ghost" onClick={() => void openReceiptModal()}>
                  <Wallet className="h-4 w-4" /> Receive Payment
                </button>
              ) : null}
              <button type="button" className="gp-btn gp-btn-primary" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print A4 Statement
              </button>
            </>
          }
        />
      </div>

      {/* Minimal 4-Card 1-Glance Summary */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 no-print">
        {/* Card 1: Opening Balance (Clickable -> reveals due breakdown + edit/upload) */}
        <div
          onClick={focusBreakdown}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              focusBreakdown();
            }
          }}
          className="gp-card group cursor-pointer border-l-4 border-l-[#0F172A] p-4 text-left transition hover:border-[#0EA5E9] hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#475569]">
                Opening Balance
              </span>
              <p className="gp-money mt-1 text-2xl font-extrabold text-[#0F172A]">
                {moneyTk(Math.abs(openingSigned))}
              </p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                  openingSigned > 0
                    ? "border border-rose-200 bg-rose-50 text-rose-700"
                    : openingSigned < 0
                      ? "border border-violet-200 bg-violet-50 text-violet-700"
                      : "border border-slate-200 bg-slate-100 text-slate-600"
                }`}
              >
                {openingSigned > 0 ? "Receivable" : openingSigned < 0 ? "Payable" : "None"}
              </span>
              {canManageDocs ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openOpeningBalanceModal(openingSigned === 0 ? "set" : "add");
                  }}
                  className="no-print inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2 py-0.5 text-[10px] font-bold text-[#0284C7] hover:border-[#0284C7] hover:bg-[#F0F9FF]"
                >
                  <Pencil className="h-2.5 w-2.5" /> {openingSigned === 0 ? "Set / Upload" : "Add / Edit"}
                </button>
              ) : null}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#64748B]">
            <span className="truncate">
              {data.agent.openingBalanceRef ? `Ref: ${data.agent.openingBalanceRef}` : "Click to inspect due"}
              {data.agent.openingBalanceDate ? ` · ${fmtDate(data.agent.openingBalanceDate)}` : ""}
            </span>
            <span className="font-bold text-[#0284C7] group-hover:underline">
              {previousDocs.length > 0 ? `${previousDocs.length} Doc(s)` : "View due →"}
            </span>
          </div>
        </div>

        {/* Card 2: Client Due (Agent Owes Admin) */}
        <button
          type="button"
          onClick={focusBreakdown}
          className="gp-card cursor-pointer border-l-4 border-l-rose-600 p-4 text-left transition hover:border-rose-400 hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700">
                Client Due (We Receive)
              </span>
              <p className="gp-money mt-1 text-2xl font-extrabold text-rose-700">
                {moneyTk(clientDue)}
              </p>
            </div>
            <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
              Receivable
            </span>
          </div>
          <p className="mt-2 text-[11px] font-medium text-[#64748B]">
            Opening {moneyTk(openingDue)} · Invoices {moneyTk(invoiceReceivable)} · Tickets {moneyTk(airTicketDue)}
          </p>
        </button>

        {/* Card 3: Agent Payable (Admin -> Agent) */}
        <button
          type="button"
          onClick={() => setActiveTab("finance")}
          className="gp-card cursor-pointer border-l-4 border-l-violet-600 p-4 text-left transition hover:border-violet-400 hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-violet-700">
                Agent Payable
              </span>
              <p className="gp-money mt-1 text-2xl font-extrabold text-violet-700">
                {moneyTk(agentPayable)}
              </p>
            </div>
            <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
              Payable
            </span>
          </div>
          <p className="mt-2 text-[11px] font-medium text-[#64748B]">
            Advance {moneyTk(totalAdvanceHeld)} · Comm. Payable {moneyTk(commissionPayable)}
            {commissionPendingApprovalOrSettlement > 0
              ? ` · Pending ${moneyTk(commissionPendingApprovalOrSettlement)}`
              : ""}
          </p>
        </button>

        {/* Card 4: Net Final Position */}
        <div
          className={`gp-card border-l-4 p-4 ${
            netPosition > 0
              ? "border-l-amber-500 bg-amber-50/30"
              : netPosition < 0
                ? "border-l-sky-600 bg-sky-50/30"
                : "border-l-emerald-600 bg-emerald-50/30"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#475569]">
                Net Position (1-Glance)
              </span>
              <p
                className={`gp-money mt-1 text-2xl font-extrabold ${
                  netPosition > 0
                    ? "text-rose-700"
                    : netPosition < 0
                      ? "text-[#0284C7]"
                      : "text-emerald-700"
                }`}
              >
                {moneyTk(Math.abs(netPosition))}
              </p>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                netPosition > 0
                  ? "border border-rose-200 bg-rose-50 text-rose-700"
                  : netPosition < 0
                    ? "border border-sky-200 bg-sky-50 text-[#0284C7]"
                    : "border border-emerald-200 bg-emerald-50 text-emerald-700"
              }`}
            >
              {netPosition > 0 ? "Agent Owes Us" : netPosition < 0 ? "Admin Owes Agent" : "Settled"}
            </span>
          </div>
          <p className="mt-2 text-[11px] font-medium text-[#475569]">
            Pax {data.summary.totalPassengers} · Billed {moneyTk(data.summary.totalBilling)} · Collected{" "}
            {moneyTk(data.summary.totalCollected)}
          </p>
        </div>
      </div>

      {financeError ? <AlertBanner tone="error" message={financeError} onClose={() => setFinanceError("")} /> : null}
      {financeNotice ? <AlertBanner tone="success" message={financeNotice} onClose={() => setFinanceNotice("")} /> : null}
      {docError ? <AlertBanner tone="error" message={docError} onClose={() => setDocError("")} /> : null}
      {docNotice ? <AlertBanner tone="success" message={docNotice} onClose={() => setDocNotice("")} /> : null}

      {/* Clean Minimal Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2 no-print">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "overview" as const, label: "Overview & Due Breakdown" },
            {
              id: "finance" as const,
              label: `Receipts & Commission (${receipts.length + commissions.length})`,
            },
            {
              id: "ledger" as const,
              label: `Statement & Invoices (${data.statement.length})`,
            },
            {
              id: "kyc" as const,
              label: `KYC / ID Docs (${kycDocs.length})`,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                activeTab === tab.id
                  ? "bg-[#0F172A] text-white shadow-sm"
                  : "bg-white text-[#475569] border border-[#E2E8F0] hover:border-[#0EA5E9] hover:text-[#0F172A]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: OVERVIEW & DUE BREAKDOWN */}
      {activeTab === "overview" ? (
        <div className="space-y-4 no-print" ref={breakdownRef}>
          {/* Interactive Click-to-View Due & Previous Document Section */}
          <div className="dash-panel space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setDueBreakdownOpen((v) => !v)}
                className="flex items-center gap-2 text-left cursor-pointer"
              >
                <Calculator className="h-4 w-4 text-[#0284C7]" />
                <span className="font-bold text-[#0F172A]">
                  Due Calculation &amp; Previous Documents
                </span>
                {dueBreakdownOpen ? (
                  <ChevronUp className="h-4 w-4 text-[#64748B]" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[#64748B]" />
                )}
              </button>
              <div className="flex flex-wrap gap-2">
                {canManageDocs ? (
                  <button
                    type="button"
                    className="gp-btn gp-btn-primary text-xs"
                    onClick={() => openOpeningBalanceModal(openingSigned === 0 ? "set" : "add")}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {openingSigned === 0 ? "Upload Previous Doc & Set Opening" : "Add Previous Doc / Adjust"}
                  </button>
                ) : null}
                {canManageFinance && clientDue > 0 ? (
                  <button
                    type="button"
                    className="gp-btn gp-btn-ghost border-emerald-200 bg-emerald-50 text-xs text-emerald-700"
                    onClick={() => void openReceiptModal()}
                  >
                    <Plus className="h-3.5 w-3.5" /> Collect Due
                  </button>
                ) : null}
              </div>
            </div>

            {dueBreakdownOpen ? (
              <div className="grid gap-4 lg:grid-cols-2">
                {/* Left: Clean Automated Formula Sheet */}
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-extrabold uppercase tracking-wide text-[#0F172A]">
                      Automatic Balance Calculation
                    </p>
                    {canManageDocs ? (
                      <button
                        type="button"
                        onClick={() => openOpeningBalanceModal("set")}
                        className="text-[11px] font-bold text-[#0284C7] hover:underline cursor-pointer"
                      >
                        Edit Total Opening
                      </button>
                    ) : null}
                  </div>
                  <div className="divide-y divide-[#E2E8F0] rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs">
                    <div className="flex items-center justify-between py-2">
                      <div>
                        <span className="font-semibold text-[#0F172A]">Opening Balance (Previous)</span>
                        {data.agent.openingBalanceRef ? (
                          <span className="ml-1.5 text-[11px] text-[#64748B]">({data.agent.openingBalanceRef})</span>
                        ) : null}
                      </div>
                      <span
                        className={`gp-money font-bold ${
                          openingSigned > 0
                            ? "text-rose-700"
                            : openingSigned < 0
                              ? "text-violet-700"
                              : "text-[#475569]"
                        }`}
                      >
                        {openingSigned < 0 ? `−${moneyTk(Math.abs(openingSigned))}` : moneyTk(openingSigned)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="font-semibold text-[#0F172A]">
                        + Unpaid Invoices ({dueInvoices.length})
                      </span>
                      <span className="gp-money font-bold text-[#0F172A]">{moneyTk(invoiceReceivable)}</span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="font-semibold text-[#0F172A]">
                        + Standalone Air Tickets Due ({dueAirTickets.length})
                      </span>
                      <span className="gp-money font-bold text-[#0F172A]">{moneyTk(airTicketDue)}</span>
                    </div>
                    <div className="flex items-center justify-between bg-rose-50/50 py-2 font-extrabold text-rose-700">
                      <span>= Total Client Due (Agent Owes Us)</span>
                      <span className="gp-money">{moneyTk(clientDue)}</span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="font-semibold text-violet-700">
                        Less: Agent Advance Held (Unapplied / Credit)
                      </span>
                      <span className="gp-money font-bold text-violet-700">{moneyTk(totalAdvanceHeld)}</span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="font-semibold text-violet-700">
                        Less: Approved Commission Payable
                      </span>
                      <span className="gp-money font-bold text-violet-700">{moneyTk(commissionPayable)}</span>
                    </div>
                    <div className="flex items-center justify-between py-2.5 font-extrabold text-[#0F172A]">
                      <span>
                        = Final Net ({netPosition > 0 ? "Agent Owes Us" : netPosition < 0 ? "Admin Owes Agent" : "Settled"})
                      </span>
                      <span
                        className={`gp-money text-sm ${
                          netPosition > 0
                            ? "text-rose-700"
                            : netPosition < 0
                              ? "text-[#0284C7]"
                              : "text-emerald-700"
                        }`}
                      >
                        {moneyTk(Math.abs(netPosition))}
                      </span>
                    </div>
                  </div>
                  {String(data.agent.openingBalanceType || data.summary.openingBalanceClass || "").startsWith("legacy_") ? (
                    <p className="text-[11px] font-semibold text-amber-700">
                      Note: Legacy opening balance detected — click &ldquo;Edit Total Opening&rdquo; to confirm its date/reference or attach proof.
                    </p>
                  ) : null}
                </div>

                {/* Right: Previous Statement / Old Due Documents */}
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-extrabold uppercase tracking-wide text-[#0F172A]">
                      Previous Documents &amp; Proof ({previousDocs.length})
                    </p>
                    {canManageDocs ? (
                      <button
                        type="button"
                        onClick={() => openOpeningBalanceModal(openingSigned === 0 ? "set" : "add")}
                        className="text-[11px] font-bold text-[#0284C7] hover:underline cursor-pointer"
                      >
                        + Upload Previous Doc
                      </button>
                    ) : null}
                  </div>
                  {previousDocs.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-white p-5 text-center space-y-2">
                      <p className="text-xs text-[#64748B]">
                        No previous ledger or opening due document uploaded yet. Upload your previous khata, PDF, or statement slip to store proof and auto-calculate opening balance &amp; due.
                      </p>
                      {canManageDocs ? (
                        <button
                          type="button"
                          onClick={() => openOpeningBalanceModal("set")}
                          className="gp-btn gp-btn-primary text-xs"
                        >
                          <FileUp className="h-3.5 w-3.5" /> Upload Previous Document
                        </button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {previousDocs.map((doc) => (
                        <div
                          key={doc._id}
                          className="rounded-lg border border-[#E2E8F0] bg-white p-3 space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F172A] text-[#38BDF8]">
                                <FileText className="h-4 w-4" />
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-xs font-bold text-[#0F172A]" title={doc.originalFileName}>
                                  {doc.originalFileName}
                                </p>
                                <p className="text-[11px] text-[#64748B]">
                                  {doc.documentDate ? fmtDate(doc.documentDate) : doc.createdAt ? fmtDate(doc.createdAt) : "—"}
                                  {doc.referenceNo ? ` · Ref: ${doc.referenceNo}` : ""}
                                  {` · ${fmtDocBytes(doc.fileSize)}`}
                                </p>
                              </div>
                            </div>
                            {Number(doc.amount || 0) > 0 ? (
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                                  doc.balanceDirection === "advance_held"
                                    ? "border border-violet-200 bg-violet-50 text-violet-700"
                                    : "border border-rose-200 bg-rose-50 text-rose-700"
                                }`}
                              >
                                {doc.balanceDirection === "advance_held" ? "Payable: " : "Receivable: "}
                                {moneyTk(Number(doc.amount))}
                              </span>
                            ) : null}
                          </div>
                          {doc.notes ? <p className="text-[11px] text-[#475569]">{doc.notes}</p> : null}
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            <button
                              type="button"
                              className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                              onClick={() => void openDocumentPreview(doc._id)}
                            >
                              <Eye className="h-3 w-3" /> Preview
                            </button>
                            <a
                              href={`/api/travel/agents/${params.id}/documents?docId=${doc._id}&download=1`}
                              className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                            >
                              <Download className="h-3 w-3" /> Download
                            </a>
                            {canManageDocs ? (
                              <button
                                type="button"
                                className="gp-btn gp-btn-ghost px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50"
                                disabled={docBusy}
                                onClick={() => void deleteDocument(doc)}
                              >
                                <Trash2 className="h-3 w-3" /> Remove
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>

          {/* Open / Due Invoices */}
          <div className="dash-panel space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-[#0F172A]">Open Invoices ({dueInvoices.length})</h2>
              <span className="text-xs font-bold text-rose-700">Total Invoice Due: {moneyTk(invoiceReceivable)}</span>
            </div>
            <div className="gp-table-wrap">
              <table className="gp-table">
                <thead>
                  <tr><th>Invoice</th><th>Passenger</th><th>Purpose</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {dueInvoices.length === 0 ? (
                    <tr><td colSpan={7} className="p-4 text-center text-xs text-[#64748B]">No open unpaid invoices.</td></tr>
                  ) : dueInvoices.map((inv) => (
                    <tr key={inv._id}>
                      <td><Link href={`/travel/invoices/${inv._id}`} className="font-bold text-[#0284C7] hover:underline">{inv.invoiceNo}</Link></td>
                      <td>{inv.passengerId?.fullName || "—"}</td>
                      <td>{inv.purposeName}</td>
                      <td className="gp-money">{moneyTk(inv.totalAmount)}</td>
                      <td className="gp-money text-emerald-700">{moneyTk(inv.paidAmount)}</td>
                      <td className="gp-money font-bold text-rose-700">{moneyTk(inv.outstandingAmount)}</td>
                      <td><TravelStatusBadge status={inv.paymentStatus} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Standalone Air Tickets Due */}
          {airTickets.length > 0 ? (
            <div className="dash-panel space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 font-bold text-[#0F172A]">
                  <Plane className="h-4 w-4 text-[#0284C7]" />
                  Agent Air Tickets ({airTickets.length})
                </h2>
                <span className="text-xs font-bold text-rose-700">Ticket Due: {moneyTk(airTicketDue)}</span>
              </div>
              <div className="gp-table-wrap">
                <table className="gp-table">
                  <thead>
                    <tr><th>Ticket</th><th>Passenger</th><th>Route &amp; Flight</th><th>PNR</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {airTickets.map((t) => (
                      <tr key={t._id}>
                        <td className="font-mono text-xs font-bold">{t.ticketCode}</td>
                        <td>
                          <div className="font-semibold text-[#0F172A]">{t.passengerName || "—"}</div>
                          <div className="text-[11px] text-[#64748B]">{t.passportNumber || ""}</div>
                        </td>
                        <td>
                          <div className="text-xs font-semibold">{t.route || "—"}</div>
                          <div className="text-[11px] text-[#64748B]">
                            {t.airline || ""} {t.flightDate ? `· ${fmtDate(t.flightDate)}` : ""}
                          </div>
                        </td>
                        <td className="font-mono text-xs">{t.airlinesPnr || t.gdsPnr || t.pnr || "—"}</td>
                        <td className="gp-money">{moneyTk(t.customerTotalAmount || 0)}</td>
                        <td className="gp-money text-emerald-700">{moneyTk(t.customerPaidAmount || 0)}</td>
                        <td className="gp-money font-bold text-rose-700">{moneyTk(t.customerDueAmount || 0)}</td>
                        <td><TravelStatusBadge status={t.customerPaymentStatus || t.status || "pending"} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* TAB 2: RECEIPTS & COMMISSIONS */}
      {activeTab === "finance" ? (
        <div className="space-y-4 no-print">
          <div className="dash-panel space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-bold text-[#0F172A]">Receipts &amp; Advances ({receipts.length})</h2>
                <p className="mt-1 text-xs text-[#64748B]">
                  One receipt can be allocated across multiple passenger invoices. Any unallocated amount remains an advance owned by this paying agent.
                </p>
              </div>
              {canManageFinance ? (
                <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={() => void openReceiptModal()}>
                  <Plus className="h-3.5 w-3.5" /> Record Agent Receipt
                </button>
              ) : null}
            </div>
            <div className="gp-table-wrap">
              <table className="gp-table">
                <thead>
                  <tr><th>Date</th><th>Receipt</th><th>Method</th><th>Amount</th><th>Allocated</th><th>Advance</th><th>Status</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {receipts.length === 0 ? (
                    <tr><td colSpan={8} className="p-4 text-center text-xs text-[#64748B]">No agent receipts yet.</td></tr>
                  ) : receipts.map((receipt) => {
                    const allocated = (receipt.allocations || []).reduce((sum, a) => sum + Number(a.amount || 0), 0);
                    return (
                      <tr key={receipt._id}>
                        <td>{receipt.paymentDate ? fmtDate(receipt.paymentDate) : "—"}</td>
                        <td>
                          <div className="font-mono text-xs font-bold">{receipt.receiptNo}</div>
                          <div className="mt-0.5 text-[0.68rem] text-[#64748B]">
                            {(receipt.allocations || []).length
                              ? (receipt.allocations || []).map((a) => {
                                  const inv = typeof a.invoiceId === "object" && a.invoiceId ? a.invoiceId.invoiceNo || "Invoice" : "Invoice";
                                  const pax = typeof a.passengerId === "object" && a.passengerId ? a.passengerId.fullName || "" : "";
                                  return `${inv}${pax ? ` (${pax})` : ""}: ${moneyTk(Number(a.amount || 0))}`;
                                }).join(" · ")
                              : "Advance only"}
                          </div>
                        </td>
                        <td>{receipt.method}{receipt.bankName ? ` · ${receipt.bankName}` : ""}</td>
                        <td className="gp-money">{moneyTk(receipt.amount)}</td>
                        <td className="gp-money">{moneyTk(allocated)}</td>
                        <td className="gp-money text-sky-700">{moneyTk(receipt.unallocatedAmount || 0)}</td>
                        <td>
                          <span className={`rounded-full px-2 py-0.5 text-[0.64rem] font-bold ${receipt.status === "posted" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-rose-50 text-rose-700 border border-rose-200"}`}>
                            {receipt.status}
                          </span>
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {canManageFinance && receipt.status === "posted" && Number(receipt.unallocatedAmount || 0) > 0 ? (
                              <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px] text-sky-700" disabled={financeBusy} onClick={() => void openAdvanceModal(receipt)}>Apply Advance</button>
                            ) : null}
                            {canManageFinance && receipt.status === "posted" ? (
                              <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px] text-rose-700" disabled={financeBusy} onClick={() => void reverseReceipt(receipt)}>Reverse</button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="dash-panel space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-bold text-[#0F172A]">Commission Approvals &amp; Payouts ({commissions.length})</h2>
                <p className="mt-1 text-xs text-[#64748B]">
                  Commission becomes payable after approval, package completion, and full settlement. Payouts reduce the agent payable balance.
                </p>
              </div>
              {canManageFinance ? (
                <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={() => void openCommissionModal()}>
                  <Plus className="h-3.5 w-3.5" /> Record Commission
                </button>
              ) : null}
            </div>
            <div className="gp-table-wrap">
              <table className="gp-table">
                <thead>
                  <tr><th>Commission</th><th>Invoice / Passenger</th><th>Amount</th><th>Approval</th><th>Status</th><th>Paid</th><th>Payable</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {commissions.length === 0 ? (
                    <tr><td colSpan={8} className="p-4 text-center text-xs text-[#64748B]">No commission records yet.</td></tr>
                  ) : commissions.map((commission) => (
                    <tr key={commission._id}>
                      <td>
                        <div className="font-mono text-xs font-bold">{commission.commissionNo}</div>
                        <div className="text-[0.68rem] text-[#64748B]">{commission.createdAt ? fmtDate(commission.createdAt) : ""}</div>
                      </td>
                      <td>
                        <div>{commission.invoiceId?.invoiceNo || "—"}</div>
                        <div className="text-[0.68rem] text-[#64748B]">{commission.passengerId?.fullName || "—"}</div>
                      </td>
                      <td className="gp-money">{moneyTk(commission.amount)}</td>
                      <td className="text-xs font-bold uppercase">{commission.approvalStatus}</td>
                      <td className="text-xs font-bold uppercase">{commission.status}</td>
                      <td className="gp-money text-emerald-700">{moneyTk(commission.paidAmount || 0)}</td>
                      <td className="gp-money text-violet-700">{moneyTk(commission.outstandingAmount || 0)}</td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {canManageFinance && commission.approvalStatus === "pending" ? (
                            <>
                              <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px] text-emerald-700" disabled={financeBusy} onClick={() => void approveCommission(commission)}>
                                <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                              </button>
                              <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px] text-rose-700" disabled={financeBusy} onClick={() => void rejectCommission(commission)}>
                                <XCircle className="h-3.5 w-3.5" /> Reject
                              </button>
                            </>
                          ) : null}
                          {commission.approvalStatus === "approved" && commission.status === "pending" ? (
                            <span className="text-[0.68rem] font-semibold text-amber-700">Awaiting completion + full settlement</span>
                          ) : null}
                          {canManageFinance && ["payable", "partially_paid"].includes(commission.status) ? (
                            <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px] text-violet-700" disabled={financeBusy} onClick={() => void openPayoutModal(commission)}>
                              <CreditCard className="h-3.5 w-3.5" /> Payout
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {commissionPayouts.length > 0 ? (
              <div className="pt-2">
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#64748B]">Commission Payout History</h3>
                <div className="gp-table-wrap">
                  <table className="gp-table">
                    <thead><tr><th>Payout</th><th>Commission</th><th>Date</th><th>Method</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead>
                    <tbody>
                      {commissionPayouts.map((payout) => {
                        const pid = typeof payout.commissionId === "object" && payout.commissionId ? payout.commissionId._id : payout.commissionId;
                        const commission = commissions.find((c) => String(c._id) === String(pid));
                        return (
                          <tr key={payout._id}>
                            <td className="font-mono text-xs">{payout.payoutNo}</td>
                            <td className="font-mono text-xs">{commission?.commissionNo || "—"}</td>
                            <td>{payout.paymentDate ? fmtDate(payout.paymentDate) : "—"}</td>
                            <td>{payout.method}{payout.bankName ? ` · ${payout.bankName}` : ""}</td>
                            <td className="gp-money">{moneyTk(payout.amount)}</td>
                            <td className="text-xs font-bold uppercase">{payout.status}</td>
                            <td>
                              {canManageFinance && commission && payout.status === "posted" ? (
                                <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px] text-rose-700" disabled={financeBusy} onClick={() => void reversePayout(commission, payout)}>Reverse</button>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* TAB 3: STATEMENT LEDGER & ALL INVOICES */}
      {activeTab === "ledger" ? (
        <div className="space-y-4 no-print">
          <div className="dash-panel grid gap-2 p-3 sm:grid-cols-3 sm:items-end">
            <Field label="From Date"><input type="date" className="gp-input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="To Date"><input type="date" className="gp-input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
            <div className="flex gap-2">
              <button type="button" className="gp-btn gp-btn-primary flex-1" onClick={() => void load()}>Filter</button>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => { setFrom(""); setTo(""); }}>Reset</button>
            </div>
          </div>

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
            <h2 className="font-bold text-[#0F172A]">All Agent Invoices ({data.invoices.length})</h2>
            <div className="gp-table-wrap">
              <table className="gp-table">
                <thead>
                  <tr><th>Invoice</th><th>Passenger</th><th>Purpose</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {data.invoices.length === 0 ? (
                    <tr><td colSpan={7} className="p-4 text-center text-xs text-[#64748B]">No invoices billed to this agent yet.</td></tr>
                  ) : data.invoices.map((inv) => (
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
      ) : null}

      {/* TAB 4: KYC / IDENTIFICATION DOCUMENTS */}
      {activeTab === "kyc" ? (
        <div className="dash-panel space-y-3 no-print">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 font-bold text-[#0F172A]">
                <ShieldCheck className="h-4 w-4 text-[#0284C7]" />
                Identification Documents (KYC)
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
                {kycDocs.length === 0 ? (
                  <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-slate-600">
                    No KYC Documents Attached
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

          {kycDocs.length === 0 ? (
            <p className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3 text-xs text-[#64748B]">
              No identification documents attached yet. Use the upload selector above to attach a photo, ID card, or passport copy.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {kycDocs.map((doc) => {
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
                                  doc.documentType as "PHOTO" | "ID_CARD" | "PASSPORT",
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
                            onClick={() => void deleteDocument(doc)}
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
      ) : null}

      <div className="no-print">
        <SettlementManagerSection
          settlementType="agent"
          partyId={data.agent._id}
          partyName={data.agent.name}
          items={(data.invoices || []).map((inv) => ({
            id: inv._id,
            refNo: inv.invoiceNo,
            date: inv.invoiceDate || inv.createdAt || "",
            passengerId: inv.passengerId?._id,
            passengerName: inv.passengerId?.fullName || "Agent Passenger",
            serviceType: inv.purposeCode || inv.purposeName,
            description: inv.purposeName,
            grossAmount: inv.totalAmount,
            paidAmount: inv.paidAmount,
            outstandingAmount: inv.outstandingAmount,
            status: inv.paymentStatus,
          }))}
          onRefreshParent={() => void load()}
        />
      </div>

      {/* Print-Only Full Statement View */}
      <div className="hidden print:block space-y-5">
        <div className="rounded-xl border border-[#CBD5E1] bg-white p-3">
          <table className="gp-table w-full text-xs">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Reference</th>
                <th>Passenger</th>
                <th>Notes</th>
                <th className="text-right">Debit (Bill)</th>
                <th className="text-right">Credit (Paid)</th>
                <th className="text-right">Balance</th>
              </tr>
            </thead>
            <tbody>
              {openingSigned !== 0 ? (
                <tr className="bg-slate-50 font-semibold">
                  <td>{data.agent.openingBalanceDate ? fmtDate(data.agent.openingBalanceDate) : "—"}</td>
                  <td className="uppercase text-[11px] font-bold">OPENING</td>
                  <td className="font-mono text-[11px]">{data.agent.openingBalanceRef || "Opening Balance"}</td>
                  <td>—</td>
                  <td>{openingSigned > 0 ? "Previous Receivable Balance" : "Previous Advance / Payable Balance"}</td>
                  <td className="gp-money text-right">{openingSigned > 0 ? moneyTk(openingSigned) : "—"}</td>
                  <td className="gp-money text-right">{openingSigned < 0 ? moneyTk(Math.abs(openingSigned)) : "—"}</td>
                  <td className="gp-money text-right font-bold">{moneyTk(openingSigned)}</td>
                </tr>
              ) : null}
              {data.statement.length === 0 ? (
                <tr><td colSpan={8} className="p-4 text-center text-xs text-[#64748B]">No ledger entries in this period.</td></tr>
              ) : (
                data.statement.map((row) => (
                  <tr key={row._id}>
                    <td>{fmtDate(row.entryDate)}</td>
                    <td className="uppercase text-[11px] font-bold">{row.entryType}</td>
                    <td className="font-mono text-[11px]">{row.referenceNo}</td>
                    <td>{row.passengerId?.fullName || "—"}</td>
                    <td>{row.note}</td>
                    <td className="gp-money text-right">{row.debit > 0 ? moneyTk(row.debit) : "—"}</td>
                    <td className="gp-money text-right text-emerald-700">{row.credit > 0 ? moneyTk(row.credit) : "—"}</td>
                    <td className="gp-money text-right font-bold">{moneyTk(row.runningBalance)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Final Clear Financial Summary Box at Bottom */}
        <div className="rounded-xl border-2 border-[#0F172A] bg-white p-4 space-y-3">
          <div className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
            <div className="rounded-lg border border-[#E2E8F0] p-2.5">
              <p className="text-[10px] font-bold uppercase text-[#64748B]">Total Billed</p>
              <p className="gp-money mt-0.5 text-sm font-extrabold text-[#0F172A]">{moneyTk(data.summary.totalBilling)}</p>
            </div>
            <div className="rounded-lg border border-[#E2E8F0] p-2.5">
              <p className="text-[10px] font-bold uppercase text-[#64748B]">Total Paid / Collected</p>
              <p className="gp-money mt-0.5 text-sm font-extrabold text-emerald-700">{moneyTk(data.summary.totalCollected)}</p>
            </div>
            <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-2.5">
              <p className="text-[10px] font-bold uppercase text-[#0284C7]">Advance / Receivable</p>
              <p className="gp-money mt-0.5 text-sm font-extrabold text-[#0284C7]">
                Adv: {moneyTk(totalAdvanceHeld)} · Recv: {moneyTk(clientDue)}
              </p>
            </div>
            <div className="rounded-lg border border-violet-200 bg-violet-50/50 p-2.5">
              <p className="text-[10px] font-bold uppercase text-violet-700">Payable / Commission</p>
              <p className="gp-money mt-0.5 text-sm font-extrabold text-violet-700">{moneyTk(agentPayable)}</p>
            </div>
          </div>

          <div className="flex items-center justify-between border-t-2 border-[#E2E8F0] pt-3">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">
                {netPosition > 0
                  ? "Total Due Balance (Receivable)"
                  : netPosition < 0
                    ? "Total Payable Balance"
                    : "Final Account Balance"}
              </p>
              <p className="text-[11px] text-[#64748B]">
                {netPosition > 0
                  ? `Receivable ${moneyTk(clientDue)}${agentPayable > 0 ? ` minus Payable/Advance ${moneyTk(agentPayable)}` : ""}`
                  : netPosition < 0
                    ? `Advance / Payable ${moneyTk(agentPayable)} minus Receivable ${moneyTk(clientDue)}`
                    : "All bills and advances are settled."}
              </p>
            </div>
            <div
              className={`gp-money text-2xl font-black ${
                netPosition !== 0 ? "text-rose-700" : "text-emerald-700"
              }`}
            >
              {netPosition > 0
                ? `DUE: ${moneyTk(netPosition)}`
                : netPosition < 0
                  ? `PAYABLE: ${moneyTk(Math.abs(netPosition))}`
                  : "৳0 (SETTLED)"}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-10 pt-8 text-xs text-[#475569]">
          <div className="border-t border-slate-400 pt-1.5 font-semibold">
            {data.agent.name} Signature
          </div>
          <div className="border-t border-slate-400 pt-1.5 text-right font-semibold">
            Authorized Signature — Shukran Air International
          </div>
        </div>
      </div>

      {/* Previous Document & Opening Balance Modal */}
      <Modal
        open={openingModalOpen}
        onClose={() => { if (!openingBusy) setOpeningModalOpen(false); }}
        title="Previous Document & Opening Balance"
      >
        <form onSubmit={(e) => void submitOpeningBalance(e)} className="space-y-3">
          {openingSigned !== 0 ? (
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2">
              <button
                type="button"
                onClick={() => {
                  setOpeningMode("add");
                  setOpeningAmount("");
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  openingMode === "add" ? "bg-[#0F172A] text-white" : "text-[#475569] hover:bg-white"
                }`}
              >
                + Add Previous Document
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpeningMode("set");
                  setOpeningAmount(String(Math.abs(openingSigned)));
                  setOpeningDirection(openingSigned < 0 ? "advance_held" : "agent_owes");
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  openingMode === "set" ? "bg-[#0F172A] text-white" : "text-[#475569] hover:bg-white"
                }`}
              >
                Set Total Opening Balance
              </button>
            </div>
          ) : null}

          <Field label="Previous Statement / Khata / Proof Document (Optional — JPG, PNG, WebP, PDF)">
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed border-[#94A3B8] bg-[#F8FAFC] px-3 py-2.5 text-xs hover:border-[#0EA5E9] hover:bg-[#F0F9FF]">
              <span className="flex items-center gap-2 truncate font-semibold text-[#0F172A]">
                <FileUp className="h-4 w-4 shrink-0 text-[#0284C7]" />
                {openingFile ? `${openingFile.name} (${fmtDocBytes(openingFile.size)})` : "Choose previous statement, sheet, or voucher..."}
              </span>
              <span className="shrink-0 rounded-md bg-white px-2 py-0.5 text-[11px] font-bold text-[#0284C7] shadow-sm">
                Browse
              </span>
              <input
                type="file"
                className="hidden"
                accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                onChange={(e) => setOpeningFile(e.target.files?.[0] || null)}
              />
            </label>
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Balance Type">
              <select
                className="gp-input"
                value={openingDirection}
                onChange={(e) => setOpeningDirection(e.target.value as "agent_owes" | "advance_held")}
              >
                <option value="agent_owes">Receivable (Agent Owes Admin)</option>
                <option value="advance_held">Payable (Admin Owes Agent)</option>
              </select>
            </Field>
            <Field label={openingMode === "add" ? "Amount to Add (BDT)" : "Opening Balance Amount (BDT)"}>
              <input
                type="number"
                min="0"
                step="0.01"
                className="gp-input"
                placeholder="e.g. 50000"
                value={openingAmount}
                onChange={(e) => setOpeningAmount(e.target.value)}
              />
            </Field>
            <Field label="Effective Date">
              <input
                type="date"
                className="gp-input"
                value={openingDate}
                onChange={(e) => setOpeningDate(e.target.value)}
              />
            </Field>
            <Field label="Reference (e.g. Old Khata / Sheet)">
              <input
                className="gp-input"
                placeholder="e.g. Old Ledger Page-4"
                value={openingRef}
                onChange={(e) => setOpeningRef(e.target.value)}
              />
            </Field>
          </div>

          <Field label="Notes (Optional)">
            <input
              className="gp-input"
              placeholder="Summary of previous settlement or due"
              value={openingNotes}
              onChange={(e) => setOpeningNotes(e.target.value)}
            />
          </Field>

          {/* Real-time Live Preview */}
          <div className="rounded-xl border border-sky-200 bg-[#F0F9FF] p-3 text-xs space-y-1">
            <p className="font-extrabold uppercase tracking-wide text-[#0284C7]">
              Live Calculation Preview
            </p>
            <div className="flex justify-between text-[#334155]">
              <span>New Opening Balance:</span>
              <span className="gp-money font-bold">
                {previewNextOpening < 0 ? `−${moneyTk(Math.abs(previewNextOpening))}` : moneyTk(previewNextOpening)}
              </span>
            </div>
            <div className="flex justify-between text-rose-700">
              <span>Updated Client Due (Receivable):</span>
              <span className="gp-money font-bold">{moneyTk(previewNextClientDue)}</span>
            </div>
            <div className="flex justify-between text-violet-700">
              <span>Updated Agent Payable:</span>
              <span className="gp-money font-bold">{moneyTk(previewNextAgentPayable)}</span>
            </div>
            <div className="flex justify-between border-t border-sky-200 pt-1 font-extrabold text-[#0F172A]">
              <span>Net Position ({previewNextNet > 0 ? "Agent Owes Us" : previewNextNet < 0 ? "Admin Owes Agent" : "Settled"}):</span>
              <span className="gp-money">{moneyTk(Math.abs(previewNextNet))}</span>
            </div>
          </div>

          {openingError ? <AlertBanner tone="error" message={openingError} /> : null}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={openingBusy} onClick={() => setOpeningModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={openingBusy}>
              {openingBusy ? "Saving..." : "Save & Calculate"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Document Preview Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={previewDoc ? `${previewDoc.documentType.replace("_", " ")} — ${previewDoc.originalFileName}` : "Preview"}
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

      {/* Record Receipt Modal */}
      <Modal
        open={receiptOpen}
        onClose={() => { if (!receiptBusy) setReceiptOpen(false); }}
        title="Record Agent Receipt"
        wide
      >
        <form onSubmit={(e) => { e.preventDefault(); void submitReceipt(); }} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Receipt Amount (BDT)">
              <input type="number" min="0" step="0.01" className="gp-input" value={receiptForm.amount} onChange={(e) => setReceiptForm({ ...receiptForm, amount: e.target.value })} />
            </Field>
            <Field label="Method">
              <select className="gp-input" value={receiptForm.method} onChange={(e) => setReceiptForm({ ...receiptForm, method: e.target.value as TravelPaymentMethod, bankAccountId: "" })}>
                {TRAVEL_PAYMENT_METHODS.map((value) => <option key={value} value={value}>{TRAVEL_PAYMENT_METHOD_LABELS[value]}</option>)}
              </select>
            </Field>
            {receiptForm.method !== "cash" ? (
              <Field label={`${TRAVEL_PAYMENT_METHOD_LABELS[receiptForm.method]} Account`}>
                <select className="gp-input" value={receiptForm.bankAccountId} onChange={(e) => setReceiptForm({ ...receiptForm, bankAccountId: e.target.value })}>
                  <option value="">Select {TRAVEL_PAYMENT_METHOD_LABELS[receiptForm.method]} account</option>
                  {banks.filter((bank) => bank.type === receiptForm.method).map((bank) => <option key={bank.id} value={bank.id}>{bank.label || bank.name}</option>)}
                </select>
              </Field>
            ) : null}
            <Field label="Payment Date">
              <input type="date" className="gp-input" value={receiptForm.paymentDate} onChange={(e) => setReceiptForm({ ...receiptForm, paymentDate: e.target.value })} />
            </Field>
            <Field label="Transaction Ref">
              <input className="gp-input" value={receiptForm.transactionRef} onChange={(e) => setReceiptForm({ ...receiptForm, transactionRef: e.target.value })} />
            </Field>
            <Field label="Note">
              <input className="gp-input" value={receiptForm.note} onChange={(e) => setReceiptForm({ ...receiptForm, note: e.target.value })} />
            </Field>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#475569]">Search open invoices (invoice, passenger, debtor or purpose)</label>
            <input className="gp-input" value={invoiceSearch} onChange={(e) => setInvoiceSearch(e.target.value)} placeholder="Type to find an open invoice, including directly billed passenger invoices" />
          </div>
          <div className="max-h-64 overflow-y-auto rounded-xl border border-[#E2E8F0]">
            <table className="gp-table">
              <thead><tr><th>Allocate</th><th>Invoice</th><th>Passenger / Debtor</th><th>Purpose</th><th>Due</th><th>Allocation (BDT)</th></tr></thead>
              <tbody>
                {filteredOpenInvoices.length === 0 ? (
                  <tr><td colSpan={6} className="p-3 text-center text-xs text-[#64748B]">No open invoice matches this search.</td></tr>
                ) : filteredOpenInvoices.map((row) => {
                  const id = String(row.invoiceId || "");
                  const checked = receiptAlloc[id] !== undefined;
                  return (
                    <tr key={id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) setReceiptAlloc((prev) => ({ ...prev, [id]: String(row.outstandingAmount || "") }));
                            else setReceiptAlloc((prev) => { const next = { ...prev }; delete next[id]; return next; });
                          }}
                        />
                      </td>
                      <td className="font-mono text-xs">{row.invoiceNo}</td>
                      <td>{row.passengerName || "—"}<div className="text-[0.68rem] text-[#64748B]">{row.debtorName || ""}</div></td>
                      <td>{row.purposeName}</td>
                      <td className="gp-money">{moneyTk(Number(row.outstandingAmount || 0))}</td>
                      <td>
                        {checked ? (
                          <input type="number" min="0" step="0.01" className="gp-input w-28" value={receiptAlloc[id]} onChange={(e) => setReceiptAlloc((prev) => ({ ...prev, [id]: e.target.value }))} />
                        ) : <span className="text-xs text-[#94A3B8]">Not allocated</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
            <span>Receipt total: <strong>{moneyTk(Number(receiptForm.amount || 0))}</strong></span>
            <span>Allocated to invoices: <strong>{moneyTk(receiptAllocatedPreview)}</strong></span>
            <span>Unallocated advance: <strong className="text-sky-700">{moneyTk(receiptAdvancePreview)}</strong></span>
          </div>
          {receiptError ? <AlertBanner tone="error" message={receiptError} /> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={receiptBusy} onClick={() => setReceiptOpen(false)}>Cancel</button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={receiptBusy}>{receiptBusy ? "Recording..." : "Record Receipt"}</button>
          </div>
        </form>
      </Modal>

      {/* Apply Advance Modal */}
      <Modal
        open={Boolean(advanceOpen)}
        onClose={() => { if (!advanceBusy) setAdvanceOpen(null); }}
        title={advanceOpen ? `Apply Advance — ${advanceOpen.receiptNo}` : "Apply Advance"}
      >
        <div className="space-y-3">
          <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs">
            Unallocated advance available: <strong>{moneyTk(advanceOpen?.unallocatedAmount || 0)}</strong>. Applying it reduces the advance and invoice receivable without moving cash again.
          </div>
          <Field label="Search open invoices">
            <input className="gp-input" value={invoiceSearch} onChange={(e) => setInvoiceSearch(e.target.value)} placeholder="Invoice, passenger, debtor or purpose" />
          </Field>
          <Field label="Invoice to settle from the advance">
            <select className="gp-input" value={advanceInvoiceId} onChange={(e) => setAdvanceInvoiceId(e.target.value)}>
              <option value="">Select open invoice</option>
              {filteredOpenInvoices.map((row) => (
                <option key={String(row.invoiceId)} value={String(row.invoiceId)}>
                  {row.invoiceNo} — {row.passengerName || row.debtorName || "—"} — due {moneyTk(Number(row.outstandingAmount || 0))}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Advance amount to apply (BDT)">
            <input type="number" min="0" step="0.01" className="gp-input" value={advanceAmount} onChange={(e) => setAdvanceAmount(e.target.value)} />
          </Field>
          {advanceError ? <AlertBanner tone="error" message={advanceError} /> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={advanceBusy} onClick={() => setAdvanceOpen(null)}>Cancel</button>
            <button type="button" className="gp-btn gp-btn-primary" disabled={advanceBusy} onClick={() => void submitAdvance()}>{advanceBusy ? "Applying..." : "Apply Advance"}</button>
          </div>
        </div>
      </Modal>

      {/* Record Commission Modal */}
      <Modal
        open={commissionOpen}
        onClose={() => { if (!commissionBusy) setCommissionOpen(false); }}
        title="Record Hajj/Umrah Commission"
      >
        <form onSubmit={(e) => { e.preventDefault(); void submitCommission(); }} className="space-y-3">
          <Field label="Hajj / Umrah invoice (billed to this agent)">
            <select className="gp-input" value={commissionForm.invoiceId} onChange={(e) => setCommissionForm({ ...commissionForm, invoiceId: e.target.value })}>
              <option value="">Select invoice</option>
              {commissionInvoiceOptions.map((inv) => (
                <option key={inv._id} value={inv._id}>
                  {inv.invoiceNo} — {inv.purposeName} — {inv.passengerId?.fullName || "—"} — {moneyTk(inv.totalAmount)} {inv.purposeCode ? `(${inv.purposeCode})` : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Commission amount (BDT)">
            <input type="number" min="0" step="0.01" className="gp-input" value={commissionForm.amount} onChange={(e) => setCommissionForm({ ...commissionForm, amount: e.target.value })} />
          </Field>
          <Field label="Note">
            <input className="gp-input" value={commissionForm.note} onChange={(e) => setCommissionForm({ ...commissionForm, note: e.target.value })} />
          </Field>
          <p className="text-[0.68rem] text-[#64748B]">Commission is created pending. It becomes payable only after approval AND package completion/full settlement; standalone ticket airline commission is intentionally not supported.</p>
          {commissionError ? <AlertBanner tone="error" message={commissionError} /> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={commissionBusy} onClick={() => setCommissionOpen(false)}>Cancel</button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={commissionBusy}>{commissionBusy ? "Saving..." : "Record Commission"}</button>
          </div>
        </form>
      </Modal>

      {/* Commission Payout Modal */}
      <Modal
        open={Boolean(payoutCommission)}
        onClose={() => { if (!payoutBusy) setPayoutCommission(null); }}
        title={payoutCommission ? `Commission Payout — ${payoutCommission.commissionNo}` : "Commission Payout"}
      >
        <form onSubmit={(e) => { e.preventDefault(); void submitPayout(); }} className="space-y-3">
          <div className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-xs">
            Payable balance: <strong>{moneyTk(payoutCommission?.outstandingAmount || 0)}</strong>. A payout reduces commission payable and cash/bank only; it never posts another commission expense.
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Payout amount (BDT)">
              <input type="number" min="0" step="0.01" className="gp-input" value={payoutForm.amount} onChange={(e) => setPayoutForm({ ...payoutForm, amount: e.target.value })} />
            </Field>
            <Field label="Method">
              <select className="gp-input" value={payoutForm.method} onChange={(e) => setPayoutForm({ ...payoutForm, method: e.target.value as TravelPaymentMethod, bankAccountId: "" })}>
                {TRAVEL_PAYMENT_METHODS.map((value) => <option key={value} value={value}>{TRAVEL_PAYMENT_METHOD_LABELS[value]}</option>)}
              </select>
            </Field>
            {payoutForm.method !== "cash" ? (
              <Field label={`${TRAVEL_PAYMENT_METHOD_LABELS[payoutForm.method]} Account`}>
                <select className="gp-input" value={payoutForm.bankAccountId} onChange={(e) => setPayoutForm({ ...payoutForm, bankAccountId: e.target.value })}>
                  <option value="">Select {TRAVEL_PAYMENT_METHOD_LABELS[payoutForm.method]} account</option>
                  {banks.filter((bank) => bank.type === payoutForm.method).map((bank) => <option key={bank.id} value={bank.id}>{bank.label || bank.name}</option>)}
                </select>
              </Field>
            ) : null}
            <Field label="Payment Date">
              <input type="date" className="gp-input" value={payoutForm.paymentDate} onChange={(e) => setPayoutForm({ ...payoutForm, paymentDate: e.target.value })} />
            </Field>
            <Field label="Transaction Ref">
              <input className="gp-input" value={payoutForm.transactionRef} onChange={(e) => setPayoutForm({ ...payoutForm, transactionRef: e.target.value })} />
            </Field>
            <Field label="Note">
              <input className="gp-input" value={payoutForm.note} onChange={(e) => setPayoutForm({ ...payoutForm, note: e.target.value })} />
            </Field>
          </div>
          {payoutError ? <AlertBanner tone="error" message={payoutError} /> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={payoutBusy} onClick={() => setPayoutCommission(null)}>Cancel</button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={payoutBusy}>{payoutBusy ? "Posting..." : "Record Payout"}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
