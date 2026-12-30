"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FileUp,
  Pencil,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Trash2,
  UserCheck,
} from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, PageHeader, TableSkeleton } from "@/components/ui";
import { fmtDate, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";
import DestinationCountryCombobox from "@/components/travel/DestinationCountryCombobox";
import PassportScannerSection, {
  type AdditionalPassportItem,
  type FieldMetadata,
  type ScannedCandidate,
  type ScanPassportPayload,
} from "@/components/travel/PassportScannerSection";
import type { MedicalCenterOption } from "@/components/travel/MedicalNameCombobox";
import MedicalProcessingFields, {
  MEDICAL_STAGE_LABEL,
  medicalExpiryTone,
  type MedicalDocKind,
  type MedicalDocMeta,
  type MedicalDocsState,
  type MedicalStage,
  type VendorOption,
} from "@/components/travel/MedicalProcessingFields";
import TicketProcessingModal, {
  type TicketDocumentMeta,
  type TicketModalTaskData,
} from "@/components/travel/TicketProcessingModal";
import {
  emptyServiceBillingState,
  serializeServiceBillingPayload,
  ServiceBillingSection,
  type ServiceBillingFormState,
} from "@/components/travel/ServiceBillingSection";

type TaskInfo = {
  status: string;
  assignedStaffName?: string;
  medicalCenterId?: string | null;
  medicalCenterName?: string;
  medicalVendorId?: string | null;
  medicalVendorName?: string;
  medicalFee?: number;
  medicalExpiryDate?: string | null;
  medicalIncompleteReason?: string;
  medicalSlip?: { fileName?: string; mimeType?: string; fileSize?: number } | null;
  medicalCertificate?: { fileName?: string; mimeType?: string; fileSize?: number } | null;
  medicalReport?: { fileName?: string; mimeType?: string; fileSize?: number } | null;
  pnrNumber?: string;
  ticketNumber?: string;
  flightDate?: string | null;
  ticketDeliveredAt?: string | null;
  ticketMode?: "standalone" | "package_included" | null;
  ticketInvoiceId?: string | null;
  ticketVendorBillId?: string | null;
  ticketDocumentId?: string | null;
  ticketDocumentMeta?: TicketDocumentMeta | null;
  notes?: string;
  processingDate?: string;
  completionDate?: string;
};

type PassengerRow = {
  _id: string;
  paxCode: string;
  fullName: string;
  passportNumber: string;
  dateOfBirth: string;
  ageCategory: "adult" | "child" | "infant";
  gender: string;
  nationality: string;
  destinationCountry?: string;
  mobile: string;
  address?: string;
  passportIssueDate?: string;
  passportExpiryDate: string;
  originalPassportStatus: string;
  clientType: "agent" | "direct" | "walk_in";
  agentId?: { _id: string; name: string; agentCode: string };
  notes?: string;
  expiryStatus: "expired" | "expiring_soon" | "valid";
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
  additionalPassportData?: AdditionalPassportItem[];
  extractionStatus?: string;
  validationStatus?: string;
  extractionReviewMetadata?: Record<string, FieldMetadata>;
  tasks: Record<string, TaskInfo>;
};

type AgentOption = { _id: string; name: string; agentCode: string; agentType: string };

const TASK_KEYS = ["medical", "ttc", "finger", "clearance", "ticket"] as const;
const TASK_LABELS: Record<string, { en: string; bn: string }> = {
  medical: { en: "Medical", bn: "মেডিকেল" },
  ttc: { en: "TTC", bn: "টিটিসি" },
  finger: { en: "Finger", bn: "ফিঙ্গার" },
  clearance: { en: "Clearance", bn: "ক্লিয়ারেন্স" },
  ticket: { en: "Ticket", bn: "টিকেট" },
};

const EMPTY_FORM = {
  _id: "",
  fullName: "",
  passportNumber: "",
  dateOfBirth: "",
  gender: "male",
  nationality: "Bangladeshi",
  destinationCountry: "",
  mobile: "",
  address: "",
  passportIssueDate: "",
  passportExpiryDate: "",
  originalPassportStatus: "pending",
  clientType: "direct",
  agentId: "",
  notes: "",
  photoDataUrl: "",
  photoMime: "",
  photoName: "",
  passportCopyDataUrl: "",
  passportCopyMime: "",
  passportCopyName: "",
  givenName: "",
  surname: "",
  placeOfBirth: "",
  fatherName: "",
  motherName: "",
  spouseName: "",
  personalNumber: "",
  nationalId: "",
  passportType: "",
  issuingCountry: "",
  issuingCountryCode: "",
  issuingAuthority: "",
  previousPassportNumber: "",
  email: "",
  additionalPassportData: [] as AdditionalPassportItem[],
  extractionStatus: "none",
  validationStatus: "not_checked",
  extractionReviewMetadata: {} as Record<string, FieldMetadata>,
};

type PassengerFormState = typeof EMPTY_FORM;

function fileToDataUrl(file: File): Promise<{ dataUrl: string; mime: string; name: string }> {
  return new Promise((resolve, reject) => {
    if (file.size > 1_500_000) {
      reject(new Error("File must be under 1.5MB"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () =>
      resolve({ dataUrl: String(reader.result || ""), mime: file.type, name: file.name });
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

export default function TravelPassengersPage() {
  const locale = useLocale();
  const bn = locale === "bn";
  const tScanner = useTranslations("passportScanner");

  const [rows, setRows] = useState<PassengerRow[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [summary, setSummary] = useState({ expiredCount: 0, expiringSoonCount: 0 });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [expiry, setExpiry] = useState("");
  const [medicalExpiry, setMedicalExpiry] = useState("");
  const [originalStatus, setOriginalStatus] = useState("");
  const [ageCategory, setAgeCategory] = useState("");
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<PassengerFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [additionalOpen, setAdditionalOpen] = useState(false);
  const [externalScanTrigger, setExternalScanTrigger] = useState<{ file: File; seq: number } | null>(null);
  const [scannerResetKey, setScannerResetKey] = useState(0);

  const [taskModal, setTaskModal] = useState<{
    pax: PassengerRow;
    taskType: (typeof TASK_KEYS)[number];
    status: string;
    assignedStaffName: string;
    medicalCenterName: string;
    processingDate: string;
    notes: string;
    medicalVendorId: string;
    medicalFee: string;
    medicalExpiryDate: string;
    medicalIncompleteReason: string;
  } | null>(null);
  const [taskDocs, setTaskDocs] = useState<MedicalDocsState>({
    slip: null,
    certificate: null,
    report: null,
  });
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [taskBusy, setTaskBusy] = useState(false);
  const [taskBilling, setTaskBilling] = useState<ServiceBillingFormState>(() => emptyServiceBillingState());
  const [medicalCenters, setMedicalCenters] = useState<MedicalCenterOption[]>([]);
  const [medicalCentersLoading, setMedicalCentersLoading] = useState(false);
  const [ticketModalData, setTicketModalData] = useState<TicketModalTaskData | null>(null);

  const loadMedicalCenters = useCallback(async () => {
    setMedicalCentersLoading(true);
    try {
      const res = await fetch("/api/travel/medical-centers");
      if (res.ok) {
        const json = await res.json();
        setMedicalCenters(json.data || []);
      }
    } catch {
      // Keep existing loaded list on transient failure
    } finally {
      setMedicalCentersLoading(false);
    }
  }, []);

  const loadVendors = useCallback(async () => {
    try {
      const res = await fetch("/api/travel/vendors");
      if (res.ok) {
        const json = await res.json();
        setVendors(
          (json.data || []).map((v: { _id: string; name: string; category?: string }) => ({
            _id: v._id,
            name: v.name,
            category: v.category,
          })),
        );
      }
    } catch {
      // Vendor list is optional context; the modal still saves without it
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: "20" });
      if (q.trim()) qs.set("q", q.trim());
      if (expiry) qs.set("expiry", expiry);
      if (medicalExpiry) qs.set("medicalExpiry", medicalExpiry);
      if (originalStatus) qs.set("originalStatus", originalStatus);
      if (ageCategory) qs.set("ageCategory", ageCategory);

      const [paxRes, agRes] = await Promise.all([
        fetch(`/api/travel/passengers?${qs}`),
        fetch("/api/travel/agents"),
      ]);
      const paxJson = await paxRes.json();
      const agJson = await agRes.json();
      if (!paxRes.ok) throw new Error(paxJson.message || paxJson.error || "Failed to load");
      setRows(paxJson.data || []);
      setTotal(paxJson.pagination?.total || 0);
      setTotalPages(paxJson.pagination?.totalPages || 1);
      setSummary(paxJson.summary || { expiredCount: 0, expiringSoonCount: 0 });
      if (agRes.ok) setAgents(agJson.data || []);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Load error" });
    } finally {
      setLoading(false);
    }
  }, [page, q, expiry, medicalExpiry, originalStatus, ageCategory]);

  useEffect(() => {
    // One-time deep link from the dashboard medical-expiry card.
    const fromUrl = new URLSearchParams(window.location.search).get("medicalExpiry");
    if (fromUrl && ["expired", "expiring_soon", "valid", "all_alerts"].includes(fromUrl)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMedicalExpiry(fromUrl);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function openNew() {
    setForm(EMPTY_FORM);
    setFormError("");
    setAdditionalOpen(false);
    setExternalScanTrigger(null);
    setScannerResetKey((k) => k + 1);
    setFormOpen(true);
  }

  function openEdit(row: PassengerRow) {
    const hasExtra = Boolean(
      row.givenName ||
        row.surname ||
        row.placeOfBirth ||
        row.fatherName ||
        row.motherName ||
        row.spouseName ||
        row.personalNumber ||
        row.nationalId ||
        row.passportType ||
        row.issuingCountry ||
        row.issuingCountryCode ||
        row.issuingAuthority ||
        row.previousPassportNumber ||
        row.email ||
        (row.additionalPassportData && row.additionalPassportData.length > 0),
    );
    setForm({
      ...EMPTY_FORM,
      _id: row._id,
      fullName: row.fullName,
      passportNumber: row.passportNumber,
      dateOfBirth: row.dateOfBirth ? row.dateOfBirth.slice(0, 10) : "",
      gender: row.gender || "male",
      nationality: row.nationality || "Bangladeshi",
      destinationCountry: row.destinationCountry || "",
      mobile: row.mobile || "",
      address: row.address || "",
      passportIssueDate: row.passportIssueDate ? row.passportIssueDate.slice(0, 10) : "",
      passportExpiryDate: row.passportExpiryDate ? row.passportExpiryDate.slice(0, 10) : "",
      originalPassportStatus: row.originalPassportStatus || "pending",
      clientType: row.clientType || "direct",
      agentId: row.agentId?._id || "",
      notes: row.notes || "",
      givenName: row.givenName || "",
      surname: row.surname || "",
      placeOfBirth: row.placeOfBirth || "",
      fatherName: row.fatherName || "",
      motherName: row.motherName || "",
      spouseName: row.spouseName || "",
      personalNumber: row.personalNumber || "",
      nationalId: row.nationalId || "",
      passportType: row.passportType || "",
      issuingCountry: row.issuingCountry || "",
      issuingCountryCode: row.issuingCountryCode || "",
      issuingAuthority: row.issuingAuthority || "",
      previousPassportNumber: row.previousPassportNumber || "",
      email: row.email || "",
      additionalPassportData: row.additionalPassportData || [],
      extractionStatus: row.extractionStatus || "none",
      validationStatus: row.validationStatus || "not_checked",
      extractionReviewMetadata: row.extractionReviewMetadata || {},
    });
    setAdditionalOpen(hasExtra);
    setFormError("");
    setExternalScanTrigger(null);
    setScannerResetKey((k) => k + 1);
    setFormOpen(true);
  }

  function updateField<K extends keyof PassengerFormState>(key: K, value: PassengerFormState[K]) {
    setForm((prev) => {
      const nextReview = { ...prev.extractionReviewMetadata };
      if (nextReview[String(key)]) {
        nextReview[String(key)] = {
          ...nextReview[String(key)],
          status: "manual_edited",
        };
      }
      return {
        ...prev,
        [key]: value,
        extractionReviewMetadata: nextReview,
      };
    });
  }

  function hasManualScannerOverlap() {
    return Boolean(
      form.fullName.trim() ||
        form.passportNumber.trim() ||
        form.dateOfBirth.trim() ||
        form.passportExpiryDate.trim(),
    );
  }

  function applyScannedCandidate(
    candidate: ScannedCandidate,
    payload: ScanPassportPayload,
    mode: "fill_empty" | "overwrite_all",
  ) {
    const f = candidate.result.fields;
    setForm((prev) => {
      const pick = (current: string, scanned: string) => {
        if (!scanned) return current;
        if (mode === "overwrite_all") return scanned;
        return current.trim() ? current : scanned;
      };
      const pickNationality = (current: string, scanned: string) => {
        if (!scanned) return current;
        if (mode === "overwrite_all") return scanned;
        return !current.trim() || current === "Bangladeshi" ? scanned : current;
      };

      const next: PassengerFormState = {
        ...prev,
        fullName: pick(prev.fullName, f.fullName),
        passportNumber: pick(prev.passportNumber, f.passportNumber),
        dateOfBirth: pick(prev.dateOfBirth, f.dateOfBirth),
        passportExpiryDate: pick(prev.passportExpiryDate, f.passportExpiryDate),
        passportIssueDate: pick(prev.passportIssueDate, f.passportIssueDate),
        gender:
          candidate.result.reviewMetadata?.gender?.status &&
          candidate.result.reviewMetadata.gender.status !== "not_detected" &&
          (mode === "overwrite_all" || !prev.fullName.trim())
            ? f.gender || prev.gender
            : prev.gender,
        nationality: pickNationality(prev.nationality, f.nationality),
        address: pick(prev.address, f.address),
        givenName: pick(prev.givenName, f.givenName),
        surname: pick(prev.surname, f.surname),
        placeOfBirth: pick(prev.placeOfBirth, f.placeOfBirth),
        fatherName: pick(prev.fatherName, f.fatherName),
        motherName: pick(prev.motherName, f.motherName),
        spouseName: pick(prev.spouseName, f.spouseName),
        personalNumber: pick(prev.personalNumber, f.personalNumber),
        nationalId: pick(prev.nationalId, f.nationalId),
        passportType: pick(prev.passportType, f.passportType),
        issuingCountry: pick(prev.issuingCountry, f.issuingCountry),
        issuingCountryCode: pick(prev.issuingCountryCode, f.issuingCountryCode),
        issuingAuthority: pick(prev.issuingAuthority, f.issuingAuthority),
        previousPassportNumber: pick(prev.previousPassportNumber, f.previousPassportNumber),
        additionalPassportData:
          mode === "overwrite_all" || prev.additionalPassportData.length === 0
            ? candidate.result.additionalPassportData || []
            : prev.additionalPassportData,
        extractionStatus: candidate.result.extractionStatus,
        validationStatus: candidate.result.validationStatus,
        extractionReviewMetadata: candidate.result.reviewMetadata || {},
        passportCopyDataUrl: payload.storedDocumentDataUrl || prev.passportCopyDataUrl,
        passportCopyMime: payload.storedDocumentMime || prev.passportCopyMime,
        passportCopyName: payload.fileName || prev.passportCopyName,
      };
      return next;
    });
    if (
      candidate.result.additionalPassportData?.length > 0 ||
      f.fatherName ||
      f.motherName ||
      f.nationalId ||
      f.placeOfBirth ||
      f.personalNumber
    ) {
      setAdditionalOpen(true);
    }
  }

  function clearScanFields() {
    setForm((prev) => ({
      ...prev,
      passportCopyDataUrl: "",
      passportCopyMime: "",
      passportCopyName: "",
      extractionStatus: "none",
      validationStatus: "not_checked",
      extractionReviewMetadata: {},
    }));
    setFormError("");
  }

  function renderReviewBadge(fieldKey: string) {
    const meta = form.extractionReviewMetadata?.[fieldKey];
    if (!meta || meta.status === "not_detected" || meta.status === "manual_edited") return null;
    if (meta.status === "conflicting") {
      return (
        <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700" title={meta.note || "OCR and MRZ differ"}>
          Conflict
        </span>
      );
    }
    if (meta.status === "needs_review") {
      return (
        <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800" title={meta.note || "Please review"}>
          Review
        </span>
      );
    }
    if (meta.status === "validated") {
      return (
        <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700" title="Validated against MRZ / check digits">
          Validated
        </span>
      );
    }
    return (
      <span className="ml-1.5 rounded bg-[#E0F2FE] px-1.5 py-0.5 text-[10px] font-bold text-[#0284C7]" title={meta.note || `Extracted (${meta.source.toUpperCase()})`}>
        Extracted
      </span>
    );
  }

  async function savePassenger(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      const isEdit = Boolean(form._id);
      const url = isEdit ? `/api/travel/passengers/${form._id}` : "/api/travel/passengers";
      const method = isEdit ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.message || json.error || "Could not save passenger.");
        return;
      }
      if (isEdit && (form.photoDataUrl || form.passportCopyDataUrl)) {
        if (form.photoDataUrl) {
          await fetch(`/api/travel/passengers/${form._id}/document`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              kind: "photo",
              dataUrl: form.photoDataUrl,
              fileName: form.photoName,
            }),
          });
        }
        if (form.passportCopyDataUrl) {
          await fetch(`/api/travel/passengers/${form._id}/document`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              kind: "passport",
              dataUrl: form.passportCopyDataUrl,
              fileName: form.passportCopyName,
            }),
          });
        }
      }
      setFormOpen(false);
      setBanner({
        tone: "success",
        message: isEdit
          ? bn ? "যাত্রী তথ্য আপডেট হয়েছে" : "Passenger updated"
          : bn ? "নতুন যাত্রী নিবন্ধিত হয়েছে" : "Passenger registered",
      });
      await load();
    } catch {
      setFormError("Network error while saving.");
    } finally {
      setSaving(false);
    }
  }

  function handleMedicalDocPick(kind: MedicalDocKind, file: File | null) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setBanner({ tone: "error", message: "File is larger than the 10MB limit." });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      setTaskDocs((prev) => ({
        ...prev,
        [kind]: {
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          fileSize: file.size,
          dataUrl,
        } satisfies MedicalDocMeta,
      }));
    };
    reader.onerror = () => setBanner({ tone: "error", message: "Could not read that file." });
    reader.readAsDataURL(file);
  }

  async function saveTaskUpdate(e: FormEvent) {
    e.preventDefault();
    if (!taskModal) return;
    setTaskBusy(true);
    try {
      const isMedical = taskModal.taskType === "medical";

      // Medical documents upload one kind at a time; send each staged file.
      const stagedDocs: { kind: MedicalDocKind; doc: MedicalDocMeta }[] = (
        ["slip", "certificate", "report"] as MedicalDocKind[]
      )
        .map((kind) => ({ kind, doc: taskDocs[kind] }))
        .filter((entry): entry is { kind: MedicalDocKind; doc: MedicalDocMeta } =>
          Boolean(entry.doc),
        );

      const serviceBillingPayload = serializeServiceBillingPayload(taskBilling, taskModal.taskType);
      const medicalPayload = {
        taskType: "medical",
        status: taskModal.status,
        medicalCenterName: taskModal.medicalCenterName,
        medicalVendorId: taskModal.medicalVendorId || "",
        medicalFee: Number(taskModal.medicalFee || 0),
        medicalExpiryDate: taskModal.medicalExpiryDate || null,
        medicalIncompleteReason: taskModal.medicalIncompleteReason,
        processingDate: taskModal.processingDate || null,
        notes: taskModal.notes,
        ...(serviceBillingPayload ? { serviceBilling: serviceBillingPayload } : {}),
      };

      if (isMedical && stagedDocs.length > 0) {
        for (const entry of stagedDocs) {
          const res = await fetch(`/api/travel/passengers/${taskModal.pax._id}/tasks`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...medicalPayload,
              medicalDocument: {
                kind: entry.kind,
                action: "attach",
                fileName: entry.doc.fileName,
                claimedMime: entry.doc.mimeType,
                dataUrl: entry.doc.dataUrl,
              },
            }),
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(json.message || json.error || "Document upload failed");
          }
        }
      }

      const res = await fetch(`/api/travel/passengers/${taskModal.pax._id}/tasks`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isMedical
            ? medicalPayload
            : {
                taskType: taskModal.taskType,
                status: taskModal.status,
                assignedStaffName: taskModal.assignedStaffName,
                processingDate: taskModal.processingDate || undefined,
                notes: taskModal.notes,
                ...(serviceBillingPayload ? { serviceBilling: serviceBillingPayload } : {}),
              },
        ),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Update failed");
      setTaskModal(null);
      setTaskDocs({ slip: null, certificate: null, report: null });
      setBanner({
        tone: "success",
        message: `${TASK_LABELS[taskModal.taskType].en} status updated for ${taskModal.pax.fullName}`,
      });
      await Promise.all([load(), ...(isMedical ? [loadMedicalCenters()] : [])]);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Failed" });
    } finally {
      setTaskBusy(false);
    }
  }

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead
        title="Passport & Passenger Register"
        subtitle={`Total Listed: ${total}`}
      />

      <div className="no-print">
        <PageHeader
          kicker={bn ? "শুকরান এয়ার ইন্টারন্যাশনাল · মডিউল ১" : "Shukran Air International · Module 1"}
          title={bn ? "পাসপোর্ট ও যাত্রী ব্যবস্থাপনা" : "Passport & Pax Management"}
          subtitle={
            bn
              ? "ডুপ্লিকেট পাসপোর্ট যাচাই, মেয়াদ সতর্কতা, ডকুমেন্ট সংরক্ষণ এবং স্বাধীন ৫-ধাপ প্রসেসিং ট্র্যাকিং।"
              : "Unique passport validation, 6-month expiry alerts, secure documents, and independent 5-stage processing."
          }
          stats={[
            { label: bn ? "মোট যাত্রী" : "Total Pax", value: total },
            { label: bn ? "মেয়াদ <৬ মাস" : "Expiring <6m", value: summary.expiringSoonCount },
            { label: bn ? "মেয়াদ উত্তীর্ণ" : "Expired", value: summary.expiredCount },
          ]}
          actions={
            <>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                {bn ? "রিপোর্ট প্রিন্ট" : "Print Report"}
              </button>
              <button type="button" className="gp-btn gp-btn-primary" onClick={openNew}>
                <Plus className="h-4 w-4" />
                {bn ? "নতুন যাত্রী" : "Add Passenger"}
              </button>
            </>
          }
        />
      </div>

      {banner ? (
        <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} />
      ) : null}

      <div className="gp-kpi-grid no-print">
        <button
          type="button"
          onClick={() => { setExpiry(""); setPage(1); }}
          className="gp-card p-3.5 text-left hover:border-[#0EA5E9] transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-[#475569]">{bn ? "সকল যাত্রী" : "All Passengers"}</span>
            <UserCheck className="h-4 w-4 text-[#0EA5E9]" />
          </div>
          <p className="gp-money mt-1.5 text-xl text-[#0F172A]">{total}</p>
        </button>
        <button
          type="button"
          onClick={() => { setExpiry("expiring_soon"); setPage(1); }}
          className="gp-card p-3.5 text-left border-l-4 border-l-amber-500 hover:border-[#0EA5E9] transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-amber-800">{bn ? "৬ মাসের কম মেয়াদ" : "Expiring < 6 Months"}</span>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <p className="gp-money mt-1.5 text-xl text-amber-800">{summary.expiringSoonCount}</p>
        </button>
        <button
          type="button"
          onClick={() => { setExpiry("expired"); setPage(1); }}
          className="gp-card p-3.5 text-left border-l-4 border-l-rose-600 hover:border-rose-400 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-rose-700">{bn ? "মেয়াদোত্তীর্ণ পাসপোর্ট" : "Expired Passports"}</span>
            <ShieldAlert className="h-4 w-4 text-rose-600" />
          </div>
          <p className="gp-money mt-1.5 text-xl text-rose-700">{summary.expiredCount}</p>
        </button>
        <button
          type="button"
          onClick={() => { setExpiry("valid"); setPage(1); }}
          className="gp-card p-3.5 text-left border-l-4 border-l-emerald-600 hover:border-emerald-400 transition cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-emerald-700">{bn ? "বৈধ পাসপোর্ট" : "Valid (>6m)"}</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="gp-money mt-1.5 text-xl text-emerald-700">
            {Math.max(0, total - summary.expiredCount - summary.expiringSoonCount)}
          </p>
        </button>
      </div>

      <div className="dash-panel grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-6 no-print">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            className="gp-input gp-input-icon-left"
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
            placeholder={bn ? "নাম, পাসপোর্ট নং, মোবাইল বা কোড..." : "Search name, passport no, mobile, code..."}
          />
        </div>
        <select
          className="gp-input"
          value={expiry}
          onChange={(e) => { setExpiry(e.target.value); setPage(1); }}
        >
          <option value="">{bn ? "সব মেয়াদ স্ট্যাটাস" : "All Expiry Status"}</option>
          <option value="valid">{bn ? "বৈধ (>৬ মাস)" : "Valid (>6 Months)"}</option>
          <option value="expiring_soon">{bn ? "সতর্কতা (<৬ মাস)" : "Expiring Soon (<6m)"}</option>
          <option value="expired">{bn ? "মেয়াদোত্তীর্ণ" : "Expired"}</option>
        </select>
        <select
          className="gp-input"
          value={originalStatus}
          onChange={(e) => { setOriginalStatus(e.target.value); setPage(1); }}
        >
          <option value="">{bn ? "অরিজিনাল পাসপোর্ট" : "Original Passport: All"}</option>
          <option value="received">Received</option>
          <option value="not_received">Not Received</option>
          <option value="returned">Returned</option>
          <option value="pending">Pending</option>
        </select>
        <select
          className="gp-input"
          value={medicalExpiry}
          onChange={(e) => { setMedicalExpiry(e.target.value); setPage(1); }}
        >
          <option value="">Medical Expiry: All</option>
          <option value="all_alerts">Medical Alerts (Expired + &lt;60d)</option>
          <option value="valid">Medical Valid (&gt;60 Days)</option>
          <option value="expiring_soon">Medical Expiring (&lt;60d)</option>
          <option value="expired">Medical Expired</option>
        </select>
        <select
          className="gp-input"
          value={ageCategory}
          onChange={(e) => { setAgeCategory(e.target.value); setPage(1); }}
        >
          <option value="">{bn ? "সব বয়স ক্যাটাগরি" : "All Age Categories"}</option>
          <option value="adult">Adult</option>
          <option value="child">Child</option>
          <option value="infant">Infant</option>
        </select>
      </div>

      {loading ? (
        <TableSkeleton rows={6} cols={8} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={bn ? "কোনো যাত্রী পাওয়া যায়নি" : "No passengers found"}
          message={bn ? "নতুন যাত্রী যোগ করুন অথবা ফিল্টার পরিবর্তন করুন।" : "Add a passenger or adjust your search filters."}
        />
      ) : (
        <div className="gp-table-wrap">
          <table className="gp-table w-full [&_th]:!px-2 [&_td]:!px-2 xl:[&_th]:!px-2.5 xl:[&_td]:!px-2.5">
            <thead>
              <tr>
                <th>Pax / Name</th>
                <th>Passport &amp; Expiry</th>
                <th>Category</th>
                <th>Original PP</th>
                <th>Client / Agent</th>
                <th>Processing (Click to Update)</th>
                <th className="no-print text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row._id}>
                  <td className="min-w-[140px] max-w-[185px]">
                    <Link href={`/travel/passengers/${row._id}`} className="block font-bold leading-snug text-[#0284C7] hover:underline break-words">
                      {row.fullName}
                    </Link>
                    <p className="max-w-full text-[11px] text-[#64748B]">{row.paxCode} · {row.mobile}</p>
                  </td>
                  <td className="whitespace-nowrap">
                    <span className="font-mono text-xs font-bold text-[#0F172A]">{row.passportNumber}</span>
                    <div className="mt-0.5 flex items-center gap-1 [&>span:last-child]:!px-1.5 [&>span:last-child]:!py-0 [&>span:last-child]:!text-[0.65rem]">
                      <span className="text-[11px] text-[#64748B]">{fmtDate(row.passportExpiryDate)}</span>
                      <TravelStatusBadge
                        status={row.expiryStatus}
                        label={
                          row.expiryStatus === "expired"
                            ? "Expired"
                            : row.expiryStatus === "expiring_soon"
                              ? `${row.daysRemaining}d left`
                              : "Valid"
                        }
                      />
                    </div>
                  </td>
                  <td className="whitespace-nowrap capitalize">
                    <span className="font-semibold">{row.ageCategory}</span>
                    <p className="text-[11px] text-[#64748B]">{row.gender}</p>
                  </td>
                  <td className="whitespace-nowrap [&>span]:!px-2 [&>span]:!py-0.5 [&>span]:!text-[0.65rem]">
                    <TravelStatusBadge status={row.originalPassportStatus} />
                  </td>
                  <td className="min-w-[95px] max-w-[130px]">
                    {row.clientType === "agent" && row.agentId ? (
                      <Link href={`/travel/agents/${row.agentId._id}`} className="block text-xs font-bold leading-snug text-[#0284C7] hover:underline break-words">
                        {row.agentId.name}
                      </Link>
                    ) : (
                      <span className="text-xs font-semibold text-[#475569] capitalize">
                        {row.clientType.replace("_", "-")}
                      </span>
                    )}
                  </td>
                  <td className="min-w-[260px]">
                    <div className="flex items-center gap-1" style={{ flexWrap: "wrap" }}>
                      {TASK_KEYS.map((key) => {
                        const t = row.tasks?.[key] || { status: "pending" };
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => {
                              if (key === "ticket") {
                                setTicketModalData({
                                  paxId: row._id,
                                  paxName: row.fullName,
                                  paxCode: row.paxCode,
                                  status: t.status || "pending",
                                  pnrNumber: t.pnrNumber || "",
                                  ticketNumber: t.ticketNumber || "",
                                  flightDate: t.flightDate ? String(t.flightDate).slice(0, 10) : "",
                                  ticketDeliveredAt: t.ticketDeliveredAt ? String(t.ticketDeliveredAt).slice(0, 10) : "",
                                  ticketMode: t.ticketMode || null,
                                  ticketInvoiceId: t.ticketInvoiceId || null,
                                  ticketVendorBillId: t.ticketVendorBillId || null,
                                  notes: t.notes || "",
                                  ticketDocumentId: t.ticketDocumentId || null,
                                  ticketDocumentMeta: t.ticketDocumentMeta || null,
                                });
                                return;
                              }
                              if (key === "medical") {
                                void loadMedicalCenters();
                              }
                              void loadVendors();
                              setTaskBilling(emptyServiceBillingState(t.processingDate ? String(t.processingDate).slice(0, 10) : undefined));
                              setTaskDocs({ slip: null, certificate: null, report: null });
                              setTaskModal({
                                pax: row,
                                taskType: key,
                                status: key === "medical" ? t.status || "pending" : t.status || "pending",
                                assignedStaffName: t.assignedStaffName || "",
                                medicalCenterName: key === "medical" ? t.medicalCenterName || "" : "",
                                processingDate: t.processingDate ? String(t.processingDate).slice(0, 10) : "",
                                notes: t.notes || "",
                                medicalVendorId: key === "medical" ? t.medicalVendorId || "" : "",
                                medicalFee:
                                  key === "medical" && Number(t.medicalFee || 0) > 0
                                    ? String(t.medicalFee)
                                    : "",
                                medicalExpiryDate:
                                  key === "medical" && t.medicalExpiryDate
                                    ? String(t.medicalExpiryDate).slice(0, 10)
                                    : "",
                                medicalIncompleteReason:
                                  key === "medical" ? t.medicalIncompleteReason || "" : "",
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[0.66rem] font-bold hover:border-[#0EA5E9] cursor-pointer whitespace-nowrap [&>span:nth-child(2)]:!px-1.5 [&>span:nth-child(2)]:!py-0 [&>span:nth-child(2)]:!text-[0.63rem]"
                            title={`Update ${TASK_LABELS[key].en}`}
                          >
                            <span>{TASK_LABELS[key].en}:</span>
                            {key === "medical" ? (
                              <TravelStatusBadge
                                status={t.status || "pending"}
                                label={
                                  MEDICAL_STAGE_LABEL[
                                    (["pending", "in_progress", "completed", "rejected"].includes(
                                      String(t.status),
                                    )
                                      ? String(t.status)
                                      : "pending") as MedicalStage
                                  ]
                                }
                              />
                            ) : (
                              <TravelStatusBadge status={t.status || "pending"} />
                            )}
                            {key === "medical" && t.medicalExpiryDate ? (
                              <span
                                className={`text-[0.62rem] font-bold ${
                                  medicalExpiryTone(String(t.medicalExpiryDate)).tone === "expired"
                                    ? "text-rose-700"
                                    : medicalExpiryTone(String(t.medicalExpiryDate)).tone === "soon"
                                      ? "text-amber-700"
                                      : "text-emerald-700"
                                }`}
                              >
                                {medicalExpiryTone(String(t.medicalExpiryDate)).label}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </td>
                  <td className="no-print whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1">
                      <Link href={`/travel/passengers/${row._id}`} className="gp-btn gp-btn-ghost" title="View 360">
                        <Eye className="h-3.5 w-3.5" />
                      </Link>
                      <button type="button" className="gp-btn gp-btn-ghost" onClick={() => openEdit(row)} title="Edit">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 ? (
        <div className="flex items-center justify-between text-xs font-semibold text-[#475569] no-print">
          <span>Page {page} of {totalPages} ({total} total)</span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} className="gp-btn gp-btn-ghost" onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>
            <button type="button" disabled={page >= totalPages} className="gp-btn gp-btn-ghost" onClick={() => setPage((p) => p + 1)}>
              Next
            </button>
          </div>
        </div>
      ) : null}

      {/* Add / Edit Passenger Modal */}
      <Modal
        open={formOpen}
        title={form._id ? (bn ? "যাত্রী সম্পাদনা" : "Edit Passenger") : (bn ? "নতুন যাত্রী নিবন্ধন" : "Register New Passenger")}
        onClose={() => setFormOpen(false)}
        wide
        scrollBody
      >
        <form onSubmit={savePassenger} className="gp-form-grid">
          <PassportScannerSection
            key={scannerResetKey}
            hasExistingManualInputs={hasManualScannerOverlap}
            onApplyScan={applyScannedCandidate}
            onApplyPortrait={(dataUrl, mime, name) =>
              setForm((prev) => ({
                ...prev,
                photoDataUrl: dataUrl,
                photoMime: mime,
                photoName: name,
              }))
            }
            onApplyEmergencyPhone={(phone) =>
              setForm((prev) => ({
                ...prev,
                mobile: phone,
              }))
            }
            onClearScan={clearScanFields}
            externalFileTrigger={externalScanTrigger}
            currentPassportCopyName={form.passportCopyName}
          />
          {formError ? (
            <div className="sm:col-span-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
              {formError}
            </div>
          ) : null}
          <Field
            label={
              <span className="inline-flex items-center">
                {bn ? "পূর্ণ নাম *" : "Full Name *"}
                {renderReviewBadge("fullName")}
              </span>
            }
          >
            <input className="gp-input" required value={form.fullName} onChange={(e) => updateField("fullName", e.target.value)} />
          </Field>
          <Field
            label={
              <span className="inline-flex items-center">
                {bn ? "পাসপোর্ট নম্বর *" : "Passport Number *"}
                {renderReviewBadge("passportNumber")}
              </span>
            }
          >
            <input
              className="gp-input font-mono uppercase"
              required
              value={form.passportNumber}
              onChange={(e) => updateField("passportNumber", e.target.value.toUpperCase())}
              placeholder="e.g. A12345678"
            />
          </Field>
          <Field
            label={
              <span className="inline-flex items-center">
                {bn ? "জন্ম তারিখ *" : "Date of Birth *"}
                {renderReviewBadge("dateOfBirth")}
              </span>
            }
          >
            <input type="date" className="gp-input" required value={form.dateOfBirth} onChange={(e) => updateField("dateOfBirth", e.target.value)} />
          </Field>
          <Field
            label={
              <span className="inline-flex items-center">
                {bn ? "পাসপোর্ট মেয়াদ *" : "Passport Expiry Date *"}
                {renderReviewBadge("passportExpiryDate")}
              </span>
            }
          >
            <input type="date" className="gp-input" required value={form.passportExpiryDate} onChange={(e) => updateField("passportExpiryDate", e.target.value)} />
          </Field>
          <Field
            label={
              <span className="inline-flex items-center">
                {bn ? "পাসপোর্ট ইস্যু তারিখ" : "Passport Issue Date"}
                {renderReviewBadge("passportIssueDate")}
              </span>
            }
          >
            <input type="date" className="gp-input" value={form.passportIssueDate} onChange={(e) => updateField("passportIssueDate", e.target.value)} />
          </Field>
          <Field
            label={
              <span className="inline-flex items-center">
                {bn ? "লিঙ্গ" : "Gender"}
                {renderReviewBadge("gender")}
              </span>
            }
          >
            <select className="gp-input" value={form.gender} onChange={(e) => updateField("gender", e.target.value)}>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field
            label={
              <span className="inline-flex items-center">
                {bn ? "জাতীয়তা" : "Nationality"}
                {renderReviewBadge("nationality")}
              </span>
            }
          >
            <input className="gp-input" value={form.nationality} onChange={(e) => updateField("nationality", e.target.value)} />
          </Field>
          <Field label={bn ? "গন্তব্য দেশ" : "Destination Country"}>
            <DestinationCountryCombobox
              value={form.destinationCountry}
              onChange={(countryKey) => updateField("destinationCountry", countryKey)}
            />
          </Field>
          <Field label={bn ? "মোবাইল নম্বর *" : "Mobile Number *"}>
            <input className="gp-input" required value={form.mobile} onChange={(e) => updateField("mobile", e.target.value)} />
          </Field>
          <Field label={bn ? "অরিজিনাল পাসপোর্ট স্ট্যাটাস" : "Original Passport Status"}>
            <select className="gp-input" value={form.originalPassportStatus} onChange={(e) => updateField("originalPassportStatus", e.target.value)}>
              <option value="pending">Pending</option>
              <option value="received">Received</option>
              <option value="not_received">Not Received</option>
              <option value="returned">Returned</option>
            </select>
          </Field>
          <Field label={bn ? "ক্লায়েন্ট ধরন" : "Client / Agent Source"}>
            <select
              className="gp-input"
              value={form.clientType}
              onChange={(e) => setForm({ ...form, clientType: e.target.value, agentId: e.target.value === "agent" ? form.agentId : "" })}
            >
              <option value="direct">Direct Client</option>
              <option value="walk_in">Walk-in Client</option>
              <option value="agent">Local / Foreign Agent</option>
            </select>
          </Field>
          {form.clientType === "agent" ? (
            <Field label={bn ? "এজেন্ট নির্বাচন *" : "Select Agent *"} className="sm:col-span-2">
              <select className="gp-input" required value={form.agentId} onChange={(e) => setForm({ ...form, agentId: e.target.value })}>
                <option value="">-- Select Agent --</option>
                {agents.map((a) => (
                  <option key={a._id} value={a._id}>
                    {a.name} ({a.agentCode} · {a.agentType})
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          <Field
            label={
              <span className="inline-flex items-center">
                {bn ? "ঠিকানা" : "Address"}
                {renderReviewBadge("address")}
              </span>
            }
            className="sm:col-span-2"
          >
            <input className="gp-input" value={form.address} onChange={(e) => updateField("address", e.target.value)} />
          </Field>
          <Field label={bn ? "যাত্রীর ছবি (Photo < 1.5MB)" : "Passenger Photo (Image < 1.5MB)"}>
            <label className="flex items-center gap-2 rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold cursor-pointer hover:border-[#0EA5E9]">
              <FileUp className="h-4 w-4 text-[#0EA5E9] shrink-0" />
              <span className="truncate">{form.photoName || "Choose image..."}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    const out = await fileToDataUrl(f);
                    setForm((prev) => ({ ...prev, photoDataUrl: out.dataUrl, photoMime: out.mime, photoName: out.name }));
                  } catch (err) {
                    setFormError(err instanceof Error ? err.message : "Invalid file");
                  }
                }}
              />
            </label>
            {form.photoDataUrl ? (
              <div className="mt-1.5 flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={form.photoDataUrl} alt="Passenger photo" className="h-10 w-10 rounded border border-[#E2E8F0] object-cover" />
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, photoDataUrl: "", photoMime: "", photoName: "" }))}
                  className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                >
                  Remove photo
                </button>
              </div>
            ) : null}
          </Field>
          <Field label={bn ? "পাসপোর্ট কপি (স্ক্যান ও সংরক্ষণ · ≤10MB)" : "Passport Document Copy (Scan & Attach · ≤10MB)"}>
            <label className="flex items-center gap-2 rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold cursor-pointer hover:border-[#0EA5E9]">
              <FileUp className="h-4 w-4 text-[#0EA5E9] shrink-0" />
              <span className="truncate">{form.passportCopyName || "Choose file..."}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  if (f.size > 10 * 1024 * 1024) {
                    setFormError(tScanner("errorTooLarge"));
                    return;
                  }
                  setExternalScanTrigger({ file: f, seq: Date.now() });
                }}
              />
            </label>
          </Field>

          {/* Additional Passport Information Section */}
          <div className="sm:col-span-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
            <button
              type="button"
              onClick={() => setAdditionalOpen((v) => !v)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left cursor-pointer"
            >
              <div>
                <p className="text-xs font-bold text-[#0F172A]">{tScanner("additionalSection")}</p>
                <p className="text-[11px] text-[#64748B]">{tScanner("additionalHint")}</p>
              </div>
              {additionalOpen ? <ChevronUp className="h-4 w-4 text-[#0284C7]" /> : <ChevronDown className="h-4 w-4 text-[#64748B]" />}
            </button>
            {additionalOpen ? (
              <div className="border-t border-[#E2E8F0] bg-white p-3.5 grid gap-2.5 sm:grid-cols-2 rounded-b-xl">
                <Field label={<span className="inline-flex items-center">Given Name {renderReviewBadge("givenName")}</span>}>
                  <input className="gp-input" value={form.givenName} onChange={(e) => updateField("givenName", e.target.value)} />
                </Field>
                <Field label={<span className="inline-flex items-center">Surname {renderReviewBadge("surname")}</span>}>
                  <input className="gp-input" value={form.surname} onChange={(e) => updateField("surname", e.target.value)} />
                </Field>
                <Field label={<span className="inline-flex items-center">Place of Birth {renderReviewBadge("placeOfBirth")}</span>}>
                  <input className="gp-input" value={form.placeOfBirth} onChange={(e) => updateField("placeOfBirth", e.target.value)} />
                </Field>
                <Field label={<span className="inline-flex items-center">Personal No {renderReviewBadge("personalNumber")}</span>}>
                  <input className="gp-input font-mono" value={form.personalNumber} onChange={(e) => updateField("personalNumber", e.target.value)} />
                </Field>
                <Field label={<span className="inline-flex items-center">National ID / NID {renderReviewBadge("nationalId")}</span>}>
                  <input className="gp-input font-mono" value={form.nationalId} onChange={(e) => updateField("nationalId", e.target.value)} />
                </Field>
                <Field label="Passport Type / Category">
                  <input className="gp-input" value={form.passportType} onChange={(e) => updateField("passportType", e.target.value)} placeholder="e.g. P (Ordinary)" />
                </Field>
                <Field label={<span className="inline-flex items-center">Father&apos;s Name {renderReviewBadge("fatherName")}</span>}>
                  <input className="gp-input" value={form.fatherName} onChange={(e) => updateField("fatherName", e.target.value)} />
                </Field>
                <Field label={<span className="inline-flex items-center">Mother&apos;s Name {renderReviewBadge("motherName")}</span>}>
                  <input className="gp-input" value={form.motherName} onChange={(e) => updateField("motherName", e.target.value)} />
                </Field>
                <Field label={<span className="inline-flex items-center">Spouse Name {renderReviewBadge("spouseName")}</span>}>
                  <input className="gp-input" value={form.spouseName} onChange={(e) => updateField("spouseName", e.target.value)} />
                </Field>
                <Field label="Issuing Country & Code">
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      className="gp-input col-span-2"
                      value={form.issuingCountry}
                      onChange={(e) => updateField("issuingCountry", e.target.value)}
                      placeholder="Country"
                    />
                    <input
                      className="gp-input font-mono uppercase"
                      maxLength={3}
                      value={form.issuingCountryCode}
                      onChange={(e) => updateField("issuingCountryCode", e.target.value.toUpperCase())}
                      placeholder="BGD"
                    />
                  </div>
                </Field>
                <Field label={<span className="inline-flex items-center">Issuing Authority {renderReviewBadge("issuingAuthority")}</span>}>
                  <input className="gp-input" value={form.issuingAuthority} onChange={(e) => updateField("issuingAuthority", e.target.value)} />
                </Field>
                <Field label={<span className="inline-flex items-center">Previous Passport No {renderReviewBadge("previousPassportNumber")}</span>}>
                  <input className="gp-input font-mono uppercase" value={form.previousPassportNumber} onChange={(e) => updateField("previousPassportNumber", e.target.value.toUpperCase())} />
                </Field>
                <Field label="Passenger Email (Optional)" className="sm:col-span-2">
                  <input type="email" className="gp-input" value={form.email} onChange={(e) => updateField("email", e.target.value)} />
                </Field>

                {/* Dynamic additional key-value rows */}
                <div className="sm:col-span-2 border-t border-[#E2E8F0] pt-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-[#475569]">
                      Structured Secondary / Custom Fields ({form.additionalPassportData.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          additionalPassportData: [
                            ...prev.additionalPassportData,
                            { key: `custom_${prev.additionalPassportData.length + 1}`, label: "", value: "", status: "extracted" },
                          ],
                        }))
                      }
                      className="inline-flex items-center gap-1 rounded border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-1 text-[11px] font-bold text-[#0284C7] hover:bg-[#E0F2FE] cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      {tScanner("addCustomRow")}
                    </button>
                  </div>
                  {form.additionalPassportData.map((row, idx) => (
                    <div key={`${row.key}-${idx}`} className="grid grid-cols-12 gap-1.5 items-center">
                      <input
                        className="gp-input col-span-4 text-xs"
                        placeholder="Field label"
                        value={row.label}
                        onChange={(e) => {
                          const label = e.target.value;
                          setForm((prev) => ({
                            ...prev,
                            additionalPassportData: prev.additionalPassportData.map((item, i) =>
                              i === idx ? { ...item, label, key: item.key || label.toLowerCase().replace(/[^a-z0-9]+/g, "_") } : item,
                            ),
                          }));
                        }}
                      />
                      <input
                        className="gp-input col-span-7 text-xs"
                        placeholder="Value"
                        value={row.value}
                        onChange={(e) => {
                          const value = e.target.value;
                          setForm((prev) => ({
                            ...prev,
                            additionalPassportData: prev.additionalPassportData.map((item, i) =>
                              i === idx ? { ...item, value, status: "manual_edited" } : item,
                            ),
                          }));
                        }}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            additionalPassportData: prev.additionalPassportData.filter((_, i) => i !== idx),
                          }))
                        }
                        className="col-span-1 flex items-center justify-center rounded border border-[#E2E8F0] p-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Remove row"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <Field label={bn ? "নোট" : "Notes"} className="sm:col-span-2">
            <textarea rows={2} className="gp-input" value={form.notes} onChange={(e) => updateField("notes", e.target.value)} />
          </Field>
          <div className="sm:col-span-2 sticky bottom-0 bg-white border-t border-[#E2E8F0] -mx-1 px-1 py-2.5 flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" disabled={saving} className="gp-btn gp-btn-primary">
              {saving ? "Saving..." : "Save Passenger"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Independent Task Update Modal */}
      <Modal
        open={Boolean(taskModal)}
        title={taskModal ? `${TASK_LABELS[taskModal.taskType].en} Processing — ${taskModal.pax.fullName}` : ""}
        onClose={() => setTaskModal(null)}
        scrollBody
        wide
      >
        {taskModal ? (
          <form onSubmit={saveTaskUpdate} className="space-y-3">
            <p className="text-xs text-[#64748B]">
              Updating <b>{TASK_LABELS[taskModal.taskType].en}</b> status independently. Other stages remain untouched.
            </p>
            {taskModal.taskType === "medical" ? (
              <MedicalProcessingFields
                value={{
                  status: (["pending", "in_progress", "completed", "rejected"].includes(
                    taskModal.status,
                  )
                    ? taskModal.status
                    : "pending") as MedicalStage,
                  medicalCenterName: taskModal.medicalCenterName,
                  medicalVendorId: taskModal.medicalVendorId,
                  processingDate: taskModal.processingDate,
                  medicalFee: taskModal.medicalFee,
                  medicalExpiryDate: taskModal.medicalExpiryDate,
                  medicalIncompleteReason: taskModal.medicalIncompleteReason,
                }}
                onChange={(patch) => setTaskModal((prev) => (prev ? { ...prev, ...patch } : prev))}
                docs={taskDocs}
                onDocPick={handleMedicalDocPick}
                onDocClear={(kind) => setTaskDocs((prev) => ({ ...prev, [kind]: null }))}
                centers={medicalCenters}
                centersLoading={medicalCentersLoading}
                vendors={vendors}
              />
            ) : (
              <>
                <Field label="Status">
                  <select
                    className="gp-input"
                    value={taskModal.status}
                    onChange={(e) => setTaskModal({ ...taskModal, status: e.target.value })}
                  >
                    <option value="pending">Pending</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                    <option value="rejected">Rejected / Failed</option>
                  </select>
                </Field>
                <Field label="Assigned Staff">
                  <input
                    className="gp-input"
                    value={taskModal.assignedStaffName}
                    onChange={(e) => setTaskModal({ ...taskModal, assignedStaffName: e.target.value })}
                    placeholder="Staff name"
                  />
                </Field>
                <Field label="Processing Date">
                  <input
                    type="date"
                    className="gp-input"
                    value={taskModal.processingDate}
                    onChange={(e) => setTaskModal({ ...taskModal, processingDate: e.target.value })}
                  />
                </Field>
              </>
            )}
            <ServiceBillingSection
              passengerId={taskModal.pax._id}
              taskType={taskModal.taskType}
              clientLabel={
                taskModal.pax.clientType === "agent" && taskModal.pax.agentId
                  ? `Agent: ${taskModal.pax.agentId.name}`
                  : `${taskModal.pax.clientType} client`
              }
              vendors={vendors}
              value={taskBilling}
              onChange={setTaskBilling}
            />
            <Field label="Notes">
              <textarea
                rows={2}
                className="gp-input"
                value={taskModal.notes}
                onChange={(e) => setTaskModal({ ...taskModal, notes: e.target.value })}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setTaskModal(null)}>Cancel</button>
              <button type="submit" disabled={taskBusy} className="gp-btn gp-btn-primary">
                {taskBusy ? "Saving..." : "Save Status"}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Enlarged Workspace Modal Exclusively for Ticket Processing */}
      <TicketProcessingModal
        open={Boolean(ticketModalData)}
        initial={ticketModalData}
        onClose={() => setTicketModalData(null)}
        onSaved={async (msg) => {
          setTicketModalData(null);
          setBanner({ tone: "success", message: msg });
          await load();
        }}
      />
    </div>
  );
}
