"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, FileText, Printer, Send, XCircle } from "lucide-react";
import { AlertBanner, Field, Modal } from "@/components/ui";
import { fmtDate, moneyTk, TravelPrintLetterhead } from "@/components/travel/TravelUI";

export type SelectableSettlementItem = {
  id: string;
  refNo: string;
  date: string;
  passengerId?: string;
  passengerName?: string;
  serviceType?: string;
  description?: string;
  grossAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  status?: string;
};

type SettlementItemRow = {
  refNo: string;
  passengerName?: string;
  serviceType?: string;
  description?: string;
  date?: string;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  commissionAmount?: number;
};

type SettlementDoc = {
  _id: string;
  settlementNo: string;
  settlementType: "agent" | "vendor";
  partyName: string;
  partyCode?: string;
  periodType: string;
  startDate?: string | null;
  endDate?: string | null;
  openingBalance?: number;
  totalBilled: number;
  totalPaid: number;
  outstandingBalance: number;
  commissionTotal?: number;
  adjustments?: number;
  closingBalance: number;
  approvalStatus: "draft" | "pending_approval" | "approved" | "rejected";
  approvedByName?: string;
  approvedAt?: string | null;
  rejectedReason?: string;
  notes?: string;
  createdAt?: string;
  lineItems?: SettlementItemRow[];
};

function todayYmd() {
  return new Date().toISOString().slice(0, 10);
}

function addDaysYmd(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function monthStartYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

function ApprovalPill({ status }: { status: string }) {
  const map: Record<string, string> = {
    draft: "bg-slate-100 text-slate-700 border-slate-300",
    pending_approval: "bg-amber-50 text-amber-800 border-amber-300",
    approved: "bg-emerald-50 text-emerald-800 border-emerald-300",
    rejected: "bg-rose-50 text-rose-700 border-rose-300",
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${map[status] || map.draft}`}>
      {status.replace(/_/g, " ")}
    </span>
  );
}

export function SettlementManagerSection({
  settlementType,
  partyId,
  partyName,
  items,
  onRefreshParent,
}: {
  settlementType: "agent" | "vendor";
  partyId: string;
  partyName: string;
  items: SelectableSettlementItem[];
  onRefreshParent?: () => void;
}) {
  const [settlements, setSettlements] = useState<SettlementDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<SettlementDoc | null>(null);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  // Builder filters & selection
  const [periodType, setPeriodType] = useState<"individual" | "weekly" | "monthly" | "custom">("individual");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [passengerFilter, setPassengerFilter] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");
  const [onlyOutstanding, setOnlyOutstanding] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [adjustments, setAdjustments] = useState("0");
  const [notes, setNotes] = useState("");

  const loadSettlements = useCallback(async () => {
    if (!partyId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/travel/settlements?type=${settlementType}&partyId=${encodeURIComponent(partyId)}`);
      const json = await res.json();
      if (res.ok) setSettlements(json.data || []);
    } finally {
      setLoading(false);
    }
  }, [partyId, settlementType]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadSettlements();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadSettlements]);

  const passengerOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      if (item.passengerId && item.passengerName) {
        map.set(item.passengerId, item.passengerName);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [items]);

  const serviceOptions = useMemo(() => {
    return Array.from(new Set(items.map((i) => String(i.serviceType || "").trim()).filter(Boolean)));
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (onlyOutstanding && Number(item.outstandingAmount || 0) <= 0.005) return false;
      if (passengerFilter && item.passengerId !== passengerFilter) return false;
      if (serviceFilter && String(item.serviceType || "") !== serviceFilter) return false;
      if (startDate || endDate) {
        const dt = item.date ? item.date.slice(0, 10) : "";
        if (startDate && (!dt || dt < startDate)) return false;
        if (endDate && (!dt || dt > endDate)) return false;
      }
      return true;
    });
  }, [endDate, items, onlyOutstanding, passengerFilter, serviceFilter, startDate]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const selectedTotals = useMemo(() => {
    const chosen = filteredItems.filter((item) => selectedSet.has(item.id));
    const gross = chosen.reduce((s, x) => s + Number(x.grossAmount || 0), 0);
    const paid = chosen.reduce((s, x) => s + Number(x.paidAmount || 0), 0);
    const outstanding = chosen.reduce((s, x) => s + Number(x.outstandingAmount || 0), 0);
    const adj = Number(adjustments || 0) || 0;
    return {
      count: chosen.length,
      gross,
      paid,
      outstanding,
      netPayable: Math.max(0, outstanding + adj),
    };
  }, [adjustments, filteredItems, selectedSet]);

  function handlePeriodChange(next: "individual" | "weekly" | "monthly" | "custom") {
    setPeriodType(next);
    if (next === "weekly") {
      setStartDate(addDaysYmd(-6));
      setEndDate(todayYmd());
    } else if (next === "monthly") {
      setStartDate(monthStartYmd());
      setEndDate(todayYmd());
    } else if (next === "individual") {
      setStartDate("");
      setEndDate("");
    }
  }

  function toggleRow(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelectAllFiltered() {
    const allFilteredIds = filteredItems.map((i) => i.id);
    const allSelected = allFilteredIds.length > 0 && allFilteredIds.every((id) => selectedSet.has(id));
    setSelectedIds(allSelected ? [] : allFilteredIds);
  }

  async function createSettlement(approvalStatus: "draft" | "pending_approval") {
    setBusy(true);
    setBanner(null);
    try {
      const activeIds = selectedIds.filter((id) => filteredItems.some((item) => item.id === id));
      const payload = {
        settlementType,
        partyId,
        periodType,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        passengerId: passengerFilter || undefined,
        serviceType: serviceFilter || undefined,
        onlyOutstanding,
        approvalStatus,
        adjustments: Number(adjustments || 0) || 0,
        notes,
        ...(settlementType === "agent"
          ? { invoiceIds: activeIds.length ? activeIds : undefined }
          : { vendorBillIds: activeIds.length ? activeIds : undefined }),
      };

      const res = await fetch("/api/travel/settlements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Failed to generate settlement statement");

      setBanner({
        tone: "success",
        message: `Generated ${json.data?.settlementNo || "statement"} (${approvalStatus.replace(/_/g, " ")})`,
      });
      setBuilderOpen(false);
      setSelectedIds([]);
      await loadSettlements();
      onRefreshParent?.();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Failed to generate statement" });
    } finally {
      setBusy(false);
    }
  }

  async function transition(doc: SettlementDoc, action: "submit" | "approve" | "reject") {
    let reason = "";
    if (action === "reject") {
      reason = window.prompt(`Reason for rejecting ${doc.settlementNo}:`, "Needs billing adjustment") || "";
      if (!reason.trim()) return;
    }
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/travel/settlements/${doc._id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Action failed");
      setBanner({ tone: "success", message: `${doc.settlementNo} updated to ${json.data?.approvalStatus || action}` });
      await loadSettlements();
      onRefreshParent?.();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Action failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dash-panel space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-bold text-[#0F172A]">
            {settlementType === "agent" ? "Agent Settlement Statements" : "Vendor Settlement Statements"} ({settlements.length})
          </h2>
          <p className="text-xs text-[#64748B]">
            Generate individual, weekly, monthly, or custom-range consolidated statements with draft/approval control.
          </p>
        </div>
        <button
          type="button"
          className="gp-btn gp-btn-primary text-xs no-print"
          onClick={() => {
            setSelectedIds(filteredItems.map((i) => i.id));
            setBuilderOpen(true);
          }}
        >
          <FileText className="h-3.5 w-3.5" />
          Generate Invoice / Statement
        </button>
      </div>

      {banner ? <AlertBanner tone={banner.tone} message={banner.message} /> : null}

      <div className="gp-table-wrap">
        <table className="gp-table">
          <thead>
            <tr>
              <th>Statement No</th>
              <th>Period</th>
              <th>Lines</th>
              <th>Gross</th>
              <th>Paid</th>
              <th>Net Payable / Due</th>
              <th>Approval</th>
              <th className="no-print">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} className="p-4 text-center text-xs text-[#64748B]">Loading statements...</td>
              </tr>
            ) : settlements.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-4 text-center text-xs text-[#64748B]">
                  No settlement statements generated yet. Statements auto-create in Draft on Smart Invoice approval or click &ldquo;Generate Invoice / Statement&rdquo;.
                </td>
              </tr>
            ) : (
              settlements.map((doc) => (
                <tr key={doc._id}>
                  <td className="font-mono font-bold text-[#0F172A]">{doc.settlementNo}</td>
                  <td className="text-xs">
                    <span className="font-semibold capitalize">{doc.periodType.replace(/_/g, " ")}</span>
                    {doc.startDate || doc.endDate ? (
                      <div className="text-[11px] text-[#64748B]">
                        {doc.startDate ? fmtDate(doc.startDate) : "Start"} - {doc.endDate ? fmtDate(doc.endDate) : "Now"}
                      </div>
                    ) : null}
                  </td>
                  <td className="text-xs font-semibold">{doc.lineItems?.length || 0}</td>
                  <td className="gp-money">{moneyTk(doc.totalBilled)}</td>
                  <td className="gp-money text-emerald-700">{moneyTk(doc.totalPaid)}</td>
                  <td className="gp-money font-bold text-[#0F172A]">{moneyTk(doc.closingBalance ?? doc.outstandingBalance)}</td>
                  <td>
                    <ApprovalPill status={doc.approvalStatus} />
                    {doc.approvedByName ? (
                      <div className="mt-0.5 text-[10px] text-[#64748B]">by {doc.approvedByName}</div>
                    ) : null}
                  </td>
                  <td className="no-print">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                        onClick={() => setPreviewDoc(doc)}
                      >
                        <Printer className="h-3 w-3" /> Statement
                      </button>
                      {doc.approvalStatus === "draft" ? (
                        <button
                          type="button"
                          disabled={busy}
                          className="gp-btn gp-btn-ghost px-2 py-1 text-[11px] text-amber-700"
                          onClick={() => void transition(doc, "submit")}
                        >
                          <Send className="h-3 w-3" /> Submit
                        </button>
                      ) : null}
                      {doc.approvalStatus === "draft" || doc.approvalStatus === "pending_approval" ? (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            className="gp-btn gp-btn-primary px-2 py-1 text-[11px]"
                            onClick={() => void transition(doc, "approve")}
                          >
                            <CheckCircle2 className="h-3 w-3" /> Approve
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            className="gp-btn gp-btn-ghost px-2 py-1 text-[11px] text-rose-700"
                            onClick={() => void transition(doc, "reject")}
                          >
                            <XCircle className="h-3 w-3" /> Reject
                          </button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Consolidated Settlement Builder Modal */}
      <Modal
        open={builderOpen}
        onClose={() => { if (!busy) setBuilderOpen(false); }}
        title={`Generate ${settlementType === "agent" ? "Agent" : "Vendor"} Statement — ${partyName}`}
        wide
        scrollBody
      >
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {(["individual", "weekly", "monthly", "custom"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => handlePeriodChange(mode)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold capitalize transition ${
                  periodType === mode
                    ? "bg-[#0F172A] text-white"
                    : "border border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="From Date">
              <input
                type="date"
                className="gp-input"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setPeriodType("custom");
                }}
              />
            </Field>
            <Field label="To Date">
              <input
                type="date"
                className="gp-input"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setPeriodType("custom");
                }}
              />
            </Field>
            <Field label="Passenger">
              <select
                className="gp-input"
                value={passengerFilter}
                onChange={(e) => setPassengerFilter(e.target.value)}
              >
                <option value="">All Passengers</option>
                {passengerOptions.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Service Type">
              <select
                className="gp-input"
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
              >
                <option value="">All Services</option>
                {serviceOptions.map((srv) => (
                  <option key={srv} value={srv}>{srv.replace(/_/g, " ")}</option>
                ))}
              </select>
            </Field>
            <Field label="Payment Filter">
              <select
                className="gp-input"
                value={onlyOutstanding ? "outstanding" : "all"}
                onChange={(e) => setOnlyOutstanding(e.target.value === "outstanding")}
              >
                <option value="outstanding">Unpaid / Due Only</option>
                <option value="all">All Matching Items</option>
              </select>
            </Field>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-3 py-2 text-xs">
              <span className="font-bold text-[#0F172A]">
                Select Items ({selectedTotals.count} of {filteredItems.length} shown)
              </span>
              <button
                type="button"
                className="font-bold text-[#0284C7] hover:underline"
                onClick={toggleSelectAllFiltered}
              >
                {filteredItems.length > 0 && filteredItems.every((i) => selectedSet.has(i.id))
                  ? "Unselect All"
                  : "Select All Filtered"}
              </button>
            </div>
            <div className="max-h-60 overflow-auto">
              <table className="gp-table text-xs">
                <thead>
                  <tr>
                    <th className="w-8">Sel</th>
                    <th>Ref No</th>
                    <th>Date</th>
                    <th>Passenger</th>
                    <th>Service</th>
                    <th className="text-right">Gross</th>
                    <th className="text-right">Paid</th>
                    <th className="text-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-4 text-center text-[#64748B]">
                        No items match the current filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map((item) => (
                      <tr key={item.id} className="cursor-pointer hover:bg-white" onClick={() => toggleRow(item.id)}>
                        <td>
                          <input
                            type="checkbox"
                            checked={selectedSet.has(item.id)}
                            onChange={() => toggleRow(item.id)}
                            onClick={(e) => e.stopPropagation()}
                          />
                        </td>
                        <td className="font-mono font-bold">{item.refNo}</td>
                        <td>{fmtDate(item.date)}</td>
                        <td>{item.passengerName || "General"}</td>
                        <td className="capitalize">{(item.serviceType || "service").replace(/_/g, " ")}</td>
                        <td className="gp-money text-right">{moneyTk(item.grossAmount)}</td>
                        <td className="gp-money text-right text-emerald-700">{moneyTk(item.paidAmount)}</td>
                        <td className="gp-money text-right font-bold text-rose-700">{moneyTk(item.outstandingAmount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Statement Adjustment (+/- BDT)">
              <input
                type="number"
                step="0.01"
                className="gp-input"
                value={adjustments}
                onChange={(e) => setAdjustments(e.target.value)}
              />
            </Field>
            <Field label="Statement Notes">
              <input
                className="gp-input"
                placeholder="Optional settlement instructions or remarks"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid gap-2 rounded-xl border border-[#CBD5E1] bg-[#0F172A] p-3 text-white sm:grid-cols-4">
            <div>
              <div className="text-[10px] uppercase text-slate-300">Selected Lines</div>
              <div className="text-base font-extrabold">{selectedTotals.count}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-300">Total Gross</div>
              <div className="gp-money text-base font-extrabold">{moneyTk(selectedTotals.gross)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-300">Already Paid</div>
              <div className="gp-money text-base font-extrabold text-emerald-300">{moneyTk(selectedTotals.paid)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-300">Net Statement Balance</div>
              <div className="gp-money text-base font-extrabold text-sky-300">{moneyTk(selectedTotals.netPayable)}</div>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={busy} onClick={() => setBuilderOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="gp-btn gp-btn-ghost"
              disabled={busy || selectedTotals.count === 0}
              onClick={() => void createSettlement("draft")}
            >
              {busy ? "Saving..." : "Save Draft Statement"}
            </button>
            <button
              type="button"
              className="gp-btn gp-btn-primary"
              disabled={busy || selectedTotals.count === 0}
              onClick={() => void createSettlement("pending_approval")}
            >
              <Send className="h-3.5 w-3.5" />
              {busy ? "Submitting..." : "Generate & Submit for Approval"}
            </button>
          </div>
        </div>
      </Modal>

      {/* Printable A4 Settlement Statement Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={previewDoc ? `${previewDoc.settlementNo} — Statement Preview` : "Statement"}
        wide
        scrollBody
      >
        {previewDoc ? (
          <div className="space-y-4">
            <TravelPrintLetterhead
              title={`${previewDoc.settlementType === "agent" ? "Agent" : "Vendor"} Settlement Statement — ${previewDoc.settlementNo}`}
              subtitle={`${previewDoc.partyName}${previewDoc.partyCode ? ` (${previewDoc.partyCode})` : ""}`}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div>
                <div className="text-xs font-bold uppercase text-[#64748B]">
                  {previewDoc.settlementType === "agent" ? "Agent Settlement Statement" : "Vendor Settlement Statement"}
                </div>
                <div className="text-lg font-extrabold text-[#0F172A]">
                  {previewDoc.settlementNo} · {previewDoc.partyName}
                </div>
                <div className="text-xs text-[#475569]">
                  Period: <span className="font-semibold capitalize">{previewDoc.periodType.replace(/_/g, " ")}</span>
                  {previewDoc.startDate || previewDoc.endDate
                    ? ` (${previewDoc.startDate ? fmtDate(previewDoc.startDate) : "Start"} to ${previewDoc.endDate ? fmtDate(previewDoc.endDate) : "Now"})`
                    : ""}
                </div>
              </div>
              <div className="flex items-center gap-2 no-print">
                <ApprovalPill status={previewDoc.approvalStatus} />
                <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" /> Print A4
                </button>
              </div>
            </div>

            <div className="gp-table-wrap">
              <table className="gp-table text-xs">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Ref No</th>
                    <th>Date</th>
                    <th>Passenger</th>
                    <th>Service</th>
                    <th className="text-right">Gross</th>
                    <th className="text-right">Paid</th>
                    <th className="text-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {(previewDoc.lineItems || []).map((row, idx) => (
                    <tr key={`${row.refNo}-${idx}`}>
                      <td>{idx + 1}</td>
                      <td className="font-mono font-bold">{row.refNo}</td>
                      <td>{row.date ? fmtDate(row.date) : "—"}</td>
                      <td>{row.passengerName || "General"}</td>
                      <td className="capitalize">{(row.serviceType || "service").replace(/_/g, " ")}</td>
                      <td className="gp-money text-right">{moneyTk(row.totalAmount)}</td>
                      <td className="gp-money text-right text-emerald-700">{moneyTk(row.paidAmount)}</td>
                      <td className="gp-money text-right font-bold">{moneyTk(row.outstandingAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 sm:grid-cols-4">
              <div>
                <div className="text-[11px] font-bold uppercase text-[#64748B]">Total Billed</div>
                <div className="gp-money text-base font-extrabold">{moneyTk(previewDoc.totalBilled)}</div>
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase text-[#64748B]">Paid Total</div>
                <div className="gp-money text-base font-extrabold text-emerald-700">{moneyTk(previewDoc.totalPaid)}</div>
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase text-[#64748B]">Adjustments</div>
                <div className="gp-money text-base font-extrabold">{moneyTk(previewDoc.adjustments || 0)}</div>
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase text-[#64748B]">Net Closing Balance</div>
                <div className="gp-money text-base font-extrabold text-rose-700">{moneyTk(previewDoc.closingBalance ?? previewDoc.outstandingBalance)}</div>
              </div>
            </div>

            {previewDoc.notes ? (
              <p className="text-xs text-[#475569]"><strong>Notes:</strong> {previewDoc.notes}</p>
            ) : null}

            <div className="grid grid-cols-2 gap-8 pt-6 text-xs text-[#475569]">
              <div className="border-t border-slate-300 pt-1">
                {previewDoc.settlementType === "agent" ? "Agent Signature" : "Vendor Signature"}
              </div>
              <div className="border-t border-slate-300 pt-1 text-right">
                Authorized Shukran ERP Signature
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
