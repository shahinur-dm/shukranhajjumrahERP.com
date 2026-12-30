"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  Clock3,
  FileText,
  Landmark,
  RefreshCw,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import { AlertBanner, PageHeader } from "@/components/ui";
import { fmtDate, moneyTk } from "@/components/travel/TravelUI";

type Tone = "slate" | "emerald" | "amber" | "rose" | "sky";

type ProposedEntry = {
  accountCode?: string;
  accountName?: string;
  debit?: number;
  credit?: number;
  memo?: string;
};

type ReadinessItem = {
  key: string;
  title: string;
  category: string;
  currentStatus: string;
  expectedResult: string;
  actualResult: string;
  difference: number;
  rootCause: string;
  affectedRecords: unknown;
  affectedCount: number;
  affectedSummary: string;
  proposedResolution: string;
  proposedEntries: ProposedEntry[];
  evidence: string[];
  approvalRequirement: string;
  severity: string;
  blocking: boolean;
  sortOrder?: number;
};

type ReadinessSummary = {
  coa: { missingCount: number; conflictsCount: number; systemFlaggedCount: number };
  mapping: {
    enabled: boolean;
    rolesValid: number;
    rolesTotal: number;
    walletsValid: number;
    walletsTotal: number;
    status: string;
  };
  opening: { difference: number; debit: number; credit: number; balanced: boolean };
  journal: { unbalanced: number; posted: number; total: number };
  walletGl: {
    mappingEnabled: boolean;
    balanced: boolean;
    difference: number;
    walletTotal: number;
    glTotal: number;
  };
  balanceSheet: { balanced: boolean; difference: number };
  legacy: { openCount: number; openRecordCount: number; openAmount: number };
  policy: {
    unimplementedCount: number;
    policyGapCount: number;
    recognitionMode: string;
    recognitionApproved: boolean;
    recognitionApprovalReference: string;
    configuredCompletionServices: string[];
    completionServices: string[];
  };
};

type ReadinessData = {
  generatedAt: string;
  range: { from: string; to: string; timezone: string };
  summary: ReadinessSummary;
  items: ReadinessItem[];
  activation: {
    ready: boolean;
    status: string;
    blockerCount: number;
    blockers: Array<{ key: string; title: string }>;
    policyGaps: Array<{ key: string; title: string }>;
    note: string;
  };
};

type PackageItem = {
  key: string;
  currentStatus?: string;
  actualResult?: string;
  difference?: number;
  decision?: string;
  decidedBy?: string | null;
  decidedByName?: string;
  decidedAt?: string | null;
  decisionNote?: string;
  decisionStale?: boolean;
};

type PackageData = {
  key?: string;
  title?: string;
  status?: string;
  generatedBy?: string | null;
  generatedByName?: string;
  generatedAt?: string | null;
  items?: PackageItem[];
  blockerCount?: number;
  policyGapCount?: number;
  activationReady?: boolean;
};

type MergedItem = ReadinessItem & {
  decision: "pending" | "approved" | "rejected";
  decidedBy: string | null;
  decidedByName: string;
  decidedAt: string | null;
  decisionNote: string;
  decisionStale: boolean;
  packageStale: boolean;
  inPackage: boolean;
};

type OverallStatus = {
  label: string;
  detail: string;
  tone: Tone;
};

const MONEY_DIFFERENCE_KEYS = new Set(["opening-trial-balance", "wallet-gl-reconciliation", "balance-sheet"]);

const CARD_TONES: Record<Tone, string> = {
  slate: "border-slate-200 bg-white text-slate-700",
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-800",
  amber: "border-amber-200 bg-amber-50 text-amber-800",
  rose: "border-rose-200 bg-rose-50 text-rose-800",
  sky: "border-sky-200 bg-sky-50 text-sky-800",
};

const OVERALL_PANEL_TONES: Record<Tone, string> = {
  slate: "border-l-slate-400",
  emerald: "border-l-emerald-500",
  amber: "border-l-amber-500",
  rose: "border-l-rose-500",
  sky: "border-l-sky-500",
};

const OVERALL_BADGE_TONES: Record<Tone, string> = {
  slate: "border-slate-300 bg-white text-slate-700",
  emerald: "border-emerald-300 bg-white text-emerald-800",
  amber: "border-amber-300 bg-white text-amber-800",
  rose: "border-rose-300 bg-white text-rose-800",
  sky: "border-sky-300 bg-white text-sky-800",
};

const PACKAGE_STATUS_TONES: Record<string, string> = {
  draft: "border-slate-200 bg-slate-50 text-slate-700",
  pending: "border-amber-200 bg-amber-50 text-amber-800",
  partially_approved: "border-sky-200 bg-sky-50 text-sky-800",
  approved: "border-emerald-200 bg-emerald-50 text-emerald-800",
  rejected: "border-rose-200 bg-rose-50 text-rose-800",
};

function labelize(value: string) {
  return value.replace(/_/g, " ");
}

function statusTone(status: string) {
  const normalized = status.toLowerCase();
  if (["ready", "approved", "resolved"].includes(normalized)) return "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (["blocked", "rejected", "error"].includes(normalized)) return "border-rose-200 bg-rose-50 text-rose-800";
  if (
    [
      "unimplemented",
      "not_implemented",
      "pending_policy_decision",
      "warning",
      "pending",
      "pending_approval",
      "open",
    ].includes(normalized)
  ) {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  return "border-slate-200 bg-slate-50 text-slate-700";
}

function differenceLabel(item: Pick<ReadinessItem, "key" | "category" | "difference">) {
  return MONEY_DIFFERENCE_KEYS.has(item.key) || item.category === "legacy" ? moneyTk(item.difference) : String(item.difference);
}

function recordLabel(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value !== "object") return String(value);
  const record = value as Record<string, unknown>;
  if (record.kind === "missing_template_account") {
    return `${String(record.code || "")} ${String(record.name || "")}`.trim();
  }
  if (record.kind === "template_code_conflict") {
    return `${String(record.code || "")} ${String(record.name || "")} — existing ${String(record.existingCode || "")} is ${String(record.existingType || "")}`;
  }
  if (record.kind === "ledger_group_difference") {
    return `Ledger ${String(record.ledgerCode || record.ledgerAccountId || "")} ${String(record.ledgerName || "")} — difference ${moneyTk(record.difference)}`;
  }
  if (record.kind === "wallet_unmapped") {
    return `Wallet ${String(record.name || record.walletAccountId || "")} — closing ${moneyTk(record.closing)}`;
  }
  if (record.kind === "unmatched_wallet_entry") {
    return `Wallet entry ${String(record.entryId || "")} ${String(record.direction || "")} ${moneyTk(record.amount)} (${String(record.sourceType || "")} ${String(record.sourceNo || "")})`;
  }
  if (record.kind === "gl_line_without_wallet") {
    return `GL line ${String(record.entryNo || "")} ${String(record.accountName || "")} — Dr ${moneyTk(record.debit)} / Cr ${moneyTk(record.credit)}`;
  }
  if (record.role) {
    return `${String(record.role)}${record.reason ? ` — ${labelize(String(record.reason))}` : ""}`;
  }
  if (record.walletId) {
    return `${String(record.name || record.walletId)} — ${labelize(String(record.reason || ""))}`;
  }
  if (record.agentCode) {
    return `Agent ${String(record.agentCode)} ${String(record.name || "")} — opening ${moneyTk(record.openingBalance)}`;
  }
  if (record.side && record.openingBalance !== undefined) {
    return `${String(record.code || "")} ${String(record.name || "")} — opening ${moneyTk(record.openingBalance)} (${String(record.side)})`;
  }
  if (record.service && record.configuredMode !== undefined) {
    return `${String(record.label || record.service)} — configured ${labelize(
      String(record.configuredMode),
    )}, effective ${labelize(String(record.effectiveMode))}`;
  }
  if (record.invoiceNo && record.discount !== undefined) {
    return `${String(record.invoiceNo)} — subtotal ${moneyTk(record.subtotal)}, discount ${moneyTk(record.discount)}, total ${moneyTk(record.totalAmount)}`;
  }
  if (record.taskId) {
    return `Task ${String(record.taskId)} — fee ${moneyTk(record.medicalFee)}${record.medicalVendorName ? `, vendor ${String(record.medicalVendorName)}` : ""}`;
  }
  if (record.entryId) {
    return `Entry ${String(record.entryId)}${record.referenceNo ? ` ref ${String(record.referenceNo)}` : ""} — Dr ${moneyTk(record.debit)} / Cr ${moneyTk(record.credit)}`;
  }
  if (record.sourceType && record.postedJournalCount !== undefined) {
    return `${String(record.sourceType)} ${String(record.sourceId || "")} (${String(record.action || "")}) × ${String(record.postedJournalCount)}`;
  }
  if (record.entryNo && record.debit !== undefined) {
    return `Journal ${String(record.entryNo)} — Dr ${moneyTk(record.debit)} / Cr ${moneyTk(record.credit)}`;
  }
  if (record.label && record.total !== undefined) {
    return `${String(record.label)}: ${String(record.uncovered)}/${String(record.total)} uncovered`;
  }
  if (record.title) return String(record.title);
  if (record.code) return `${String(record.code)} ${String(record.name || "")}`.trim();
  if (record.sourceType) return `${String(record.sourceType)} ${String(record.sourceId || "")}`.trim();
  return JSON.stringify(record).slice(0, 160);
}

function SummaryCard({ label, value, sub, icon, tone }: { label: string; value: string; sub?: string; icon: ReactNode; tone: Tone }) {
  return (
    <div className={`rounded-2xl border p-4 shadow-sm ${CARD_TONES[tone]}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase tracking-wider opacity-80">{label}</span>
        {icon}
      </div>
      <div className="mt-2 text-lg font-extrabold">{value}</div>
      {sub ? <div className="mt-1 text-[10px] opacity-75">{sub}</div> : null}
    </div>
  );
}

export default function AccountingReadinessPage() {
  const [readiness, setReadiness] = useState<ReadinessData | null>(null);
  const [pkg, setPkg] = useState<PackageData | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [decidingKey, setDecidingKey] = useState("");
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/travel/accounting/readiness", { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        data?: { readiness?: ReadinessData; package?: PackageData | null; canManage?: boolean };
      };
      if (res.status === 403) throw new Error("Your role does not have travel finance view permission.");
      if (!res.ok) throw new Error(json.message || json.error || "Could not load accounting readiness.");
      setReadiness(json.data?.readiness || null);
      setPkg(json.data?.package || null);
      setCanManage(Boolean(json.data?.canManage));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load accounting readiness.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const refreshPackage = useCallback(async () => {
    setRefreshing(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/travel/accounting/readiness", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refresh" }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        data?: {
          package?: PackageData | null;
          readiness?: ReadinessData;
          preservedDecisions?: number;
          staleDecisions?: number;
        };
      };
      if (res.status === 403) throw new Error("Finance manage permission is required to generate or refresh the package.");
      if (!res.ok) throw new Error(json.message || json.error || "Could not refresh the approval package.");
      setPkg(json.data?.package || null);
      if (json.data?.readiness) setReadiness(json.data.readiness);
      const preserved = Number(json.data?.preservedDecisions || 0);
      const stale = Number(json.data?.staleDecisions || 0);
      setMessage(
        `Approval package refreshed. ${preserved} prior decision(s) preserved${
          stale ? `; ${stale} marked stale because the figures changed or the approver became the package generator` : ""
        }. No financial records were posted or changed.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not refresh the approval package.");
    } finally {
      setRefreshing(false);
    }
  }, []);

  const decide = useCallback(
    async (itemKey: string, decision: "approved" | "rejected") => {
      setDecidingKey(itemKey);
      setError("");
      setMessage("");
      try {
        const res = await fetch("/api/travel/accounting/readiness", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ itemKey, decision, note: (decisionNotes[itemKey] || "").trim() }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
          data?: PackageData | null;
        };
        if (res.status === 403) {
          throw new Error(json.message || "A different authorized user from the package generator must decide this item.");
        }
        if (!res.ok) throw new Error(json.message || json.error || "Could not record the decision.");
        setPkg(json.data || null);
        setDecisionNotes((prev) => {
          const next = { ...prev };
          delete next[itemKey];
          return next;
        });
        setMessage(`Recorded ${decision} decision for ${itemKey}. Approval does not post journals or activate accounting.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not record the decision.");
      } finally {
        setDecidingKey("");
      }
    },
    [decisionNotes],
  );

  const mergedItems = useMemo<MergedItem[]>(() => {
    if (!readiness) return [];
    const packageByKey = new Map((pkg?.items || []).map((item) => [item.key, item]));
    return [...readiness.items]
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
      .map((item) => {
        const packageItem = packageByKey.get(item.key);
        const packageSnapshotStale = Boolean(
          packageItem &&
            (String(packageItem.currentStatus || "") !== item.currentStatus ||
              Number(packageItem.difference || 0) !== Number(item.difference) ||
              String(packageItem.actualResult || "") !== item.actualResult),
        );
        return {
          ...item,
          decision: (packageItem?.decision || "pending") as "pending" | "approved" | "rejected",
          decidedBy: packageItem?.decidedBy || null,
          decidedByName: packageItem?.decidedByName || "",
          decidedAt: packageItem?.decidedAt || null,
          decisionNote: packageItem?.decisionNote || "",
          decisionStale:
            Boolean(packageItem?.decisionStale) ||
            (packageSnapshotStale && Boolean(packageItem?.decision) && packageItem?.decision !== "pending"),
          packageStale: packageSnapshotStale,
          inPackage: Boolean(packageItem),
        };
      });
  }, [readiness, pkg]);

  const approvers = useMemo(() => {
    const names = new Set<string>();
    for (const item of pkg?.items || []) {
      if (item.decision && item.decision !== "pending") {
        names.add(`${item.decidedByName || "Unknown"} (${item.decision})`);
      }
    }
    return Array.from(names);
  }, [pkg]);

  const overall = useMemo<OverallStatus>(() => {
    if (!readiness) return { label: "Loading", detail: "", tone: "slate" };
    const blockers = readiness.activation.blockerCount;
    const policyGaps = readiness.activation.policyGaps.length;
    const staleCount = mergedItems.filter((item) => item.decisionStale).length;
    const packageSnapshotOutOfDate = mergedItems.some((item) => item.packageStale);
    const packageStatus = String(pkg?.status || "none");
    if (blockers > 0) {
      return {
        label: "Blocked",
        detail: `${blockers} mandatory readiness blocker(s) remain. Package approval cannot override these blockers; resolve them through their controlled workflows.${
          policyGaps ? ` ${policyGaps} unimplemented policy item(s) also require acknowledgement.` : ""
        }`,
        tone: "rose",
      };
    }
    if (!pkg) {
      return {
        label: "No approval package",
        detail:
          "No mandatory data blocker remains, but the consolidated approval package has not been generated. Generate it and obtain independent approval before any activation decision.",
        tone: "amber",
      };
    }
    if (staleCount > 0) {
      return {
        label: "Re-approval required",
        detail: `${staleCount} preserved decision(s) are stale because the figures changed or the approver became the package generator. A different authorized user must re-decide those items with a note.`,
        tone: "amber",
      };
    }
    if (packageSnapshotOutOfDate) {
      return {
        label: "Package snapshot out of date",
        detail:
          "Live readiness figures differ from the saved package snapshot. Refresh the package before recording further decisions so the approver reviews the current figures.",
        tone: "amber",
      };
    }
    if (packageStatus === "approved") {
      return {
        label: "Approved for controlled activation",
        detail:
          "No mandatory data blocker remains and every package item has an independent approval. Approval in this center does not post journals, migrate data or activate production; production activation remains a separate controlled step.",
        tone: "emerald",
      };
    }
    if (packageStatus === "rejected") {
      return {
        label: "Rejected",
        detail:
          "Every package item has been rejected. Review the rejected items, resolve the underlying issues through their controlled workflows and refresh the package.",
        tone: "rose",
      };
    }
    if (packageStatus === "partially_approved") {
      return {
        label: "Partially approved",
        detail:
          "Some package items are approved while others are rejected or still pending. Every item must be independently approved before the package is complete.",
        tone: "amber",
      };
    }
    return {
      label: "Awaiting independent approval",
      detail:
        "No mandatory data blocker remains. The package has no decisions yet; a different authorized user from the package generator must approve or reject every item.",
      tone: "amber",
    };
  }, [readiness, pkg, mergedItems]);

  const summary = readiness?.summary;

  return (
    <div className="gp-desk">
      <PageHeader
        kicker="Shukran Air International · Accounting"
        title="Accounting Readiness Center"
        subtitle="Live, read-only readiness checks and one consolidated Financial Approval Package. Approval records acknowledgement only; it never posts journals, migrates data or activates production accounting."
        actions={
          <>
            <Link href="/travel/finance" className="gp-btn gp-btn-ghost text-xs">
              <ArrowLeft className="h-3.5 w-3.5" /> Finance
            </Link>
            <Link href="/travel/accounting-controls" className="gp-btn gp-btn-ghost text-xs">
              Accounting Controls
            </Link>
            <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => void load()} disabled={loading}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh live data
            </button>
            {canManage ? (
              <button
                type="button"
                className="gp-btn gp-btn-primary text-xs"
                onClick={() => void refreshPackage()}
                disabled={refreshing || loading}
              >
                <RefreshCw className="h-3.5 w-3.5" /> {refreshing ? "Building package..." : "Generate / Refresh Approval Package"}
              </button>
            ) : null}
          </>
        }
      />

      {error ? <AlertBanner tone="error" message={error} onClose={() => setError("")} /> : null}
      {message ? <AlertBanner tone="success" message={message} onClose={() => setMessage("")} /> : null}

      <div className="flex items-start gap-2 rounded-xl border border-[#E2E8F0] bg-slate-50 p-3 text-xs text-slate-700">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <b>Read-only approval package.</b> Approving or rejecting an item records an independent decision against the live
          readiness figures. This center never posts journals, changes accounting mapping, alters openings, runs migrations or
          activates production. Production activation remains a separate controlled step after this package is approved.
        </div>
      </div>

      {loading && !readiness ? (
        <div className="dash-panel mt-4 p-6 text-sm text-[#64748B]">Loading accounting readiness from the current database...</div>
      ) : null}

      {readiness && summary ? (
        <>
          <section className={`dash-panel mt-4 border-l-4 p-4 ${OVERALL_PANEL_TONES[overall.tone]}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="max-w-4xl">
                <h2 className="text-sm font-extrabold text-[#0F172A]">Overall activation status</h2>
                <p className="mt-1 text-xs leading-relaxed text-[#64748B]">{overall.detail}</p>
                <p className="mt-1 text-[10px] text-slate-400">
                  Live readiness computed {fmtDate(readiness.generatedAt)} · wallet/GL range {readiness.range.from} to {readiness.range.to} (
                  {readiness.range.timezone})
                </p>
              </div>
              <span className={`rounded-full border px-3 py-1 text-xs font-bold ${OVERALL_BADGE_TONES[overall.tone]}`}>
                {overall.label}
              </span>
            </div>

            {readiness.activation.blockers.length > 0 ? (
              <div className="mt-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Mandatory blockers</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {readiness.activation.blockers.map((blocker) => (
                    <span
                      key={blocker.key}
                      className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-[10px] font-semibold text-rose-800"
                    >
                      {blocker.title}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            {readiness.activation.policyGaps.length > 0 ? (
              <div className="mt-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Policy gaps (require policy-owner acknowledgement; not automated by this package)
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {readiness.activation.policyGaps.map((gap) => (
                    <span
                      key={gap.key}
                      className="rounded-lg border border-amber-200 bg-white px-2 py-1 text-[10px] font-semibold text-amber-800"
                    >
                      {gap.title}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </section>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryCard
              label="COA missing"
              value={String(summary.coa.missingCount)}
              sub={`${summary.coa.conflictsCount} code conflict(s) · ${summary.coa.systemFlaggedCount} system-flagged`}
              icon={<FileText className="h-4 w-4" />}
              tone={summary.coa.missingCount + summary.coa.conflictsCount > 0 ? "rose" : "emerald"}
            />
            <SummaryCard
              label="Accounting mapping"
              value={summary.mapping.enabled ? "Enabled" : "Disabled"}
              sub={`${summary.mapping.rolesValid}/${summary.mapping.rolesTotal} roles · ${summary.mapping.walletsValid}/${summary.mapping.walletsTotal} wallets valid`}
              icon={<Landmark className="h-4 w-4" />}
              tone={summary.mapping.status === "ready" ? "emerald" : "rose"}
            />
            <SummaryCard
              label="Opening difference"
              value={moneyTk(summary.opening.difference)}
              sub={`Dr ${moneyTk(summary.opening.debit)} · Cr ${moneyTk(summary.opening.credit)}`}
              icon={<Banknote className="h-4 w-4" />}
              tone={summary.opening.balanced ? "emerald" : "rose"}
            />
            <SummaryCard
              label="Wallet vs GL difference"
              value={moneyTk(summary.walletGl.difference)}
              sub={
                summary.walletGl.mappingEnabled
                  ? `Wallet ${moneyTk(summary.walletGl.walletTotal)} · GL ${moneyTk(summary.walletGl.glTotal)}`
                  : "Mapping disabled — comparison not valid"
              }
              icon={<Wallet className="h-4 w-4" />}
              tone={summary.walletGl.balanced ? "emerald" : "rose"}
            />
            <SummaryCard
              label="Balance sheet"
              value={summary.balanceSheet.balanced ? "Balanced" : "Unbalanced"}
              sub={`Imbalance ${moneyTk(summary.balanceSheet.difference)}`}
              icon={<Activity className="h-4 w-4" />}
              tone={summary.balanceSheet.balanced ? "emerald" : "rose"}
            />
            <SummaryCard
              label="Unbalanced journals"
              value={String(summary.journal.unbalanced)}
              sub={`${summary.journal.posted} posted · ${summary.journal.total} journal documents`}
              icon={<AlertTriangle className="h-4 w-4" />}
              tone={summary.journal.unbalanced === 0 ? "emerald" : "rose"}
            />
            <SummaryCard
              label="Legacy open items"
              value={String(summary.legacy.openCount)}
              sub={`${summary.legacy.openRecordCount} record(s) · ${moneyTk(summary.legacy.openAmount)}`}
              icon={<Clock3 className="h-4 w-4" />}
              tone={summary.legacy.openCount === 0 ? "emerald" : "amber"}
            />
            <SummaryCard
              label="Policy status"
              value={`${summary.policy.unimplementedCount} unimplemented`}
              sub={`Per-service recognition implemented · ${
                summary.policy.completionServices.length > 0
                  ? `completion: ${summary.policy.completionServices.join(", ")}`
                  : summary.policy.configuredCompletionServices.length > 0
                    ? "completion configured but not approved — effective invoice issue"
                    : "all services invoice issue"
              }${summary.policy.policyGapCount > summary.policy.unimplementedCount ? ` · ${summary.policy.policyGapCount - summary.policy.unimplementedCount} policy warning(s)` : ""}`}
              icon={<AlertTriangle className="h-4 w-4" />}
              tone={summary.policy.policyGapCount === 0 ? "emerald" : "amber"}
            />
          </div>

          <section className="dash-panel mt-4 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-[#0F172A]">Financial Approval Package</h2>
                {pkg ? (
                  <div className="mt-1 space-y-0.5 text-xs text-slate-600">
                    <p className="font-semibold text-slate-800">{pkg.title || "Travel Accounting Financial Approval Package"}</p>
                    <p>
                      Generated by <b>{pkg.generatedByName || "Unknown"}</b>
                      {pkg.generatedAt ? ` · ${fmtDate(pkg.generatedAt)}` : ""} · {pkg.items?.length || 0} package item(s)
                    </p>
                    <p>
                      Approver / decision info:{" "}
                      {approvers.length ? approvers.join(", ") : "No item decisions recorded yet."}
                    </p>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-slate-600">
                    No approval package has been generated yet. A finance manager can use{" "}
                    <b>Generate / Refresh Approval Package</b> to compute the live readiness and snapshot every check for
                    independent approval.
                  </p>
                )}
              </div>
              <div className="flex flex-col items-end gap-1">
                <span
                  className={`rounded-full border px-3 py-1 text-xs font-bold ${
                    PACKAGE_STATUS_TONES[String(pkg?.status || "none")] || "border-slate-200 bg-slate-50 text-slate-700"
                  }`}
                >
                  {pkg ? labelize(String(pkg.status || "pending")) : "not generated"}
                </span>
                {pkg?.items?.some((item) => item.decisionStale) ? (
                  <span className="text-[10px] font-semibold text-amber-700">
                    Some decisions are stale and need independent re-decision.
                  </span>
                ) : null}
                {mergedItems.some((item) => item.packageStale) ? (
                  <span className="max-w-[280px] text-right text-[10px] font-semibold text-amber-700">
                    Live readiness has changed since this package was generated. Refresh the package before recording further decisions.
                  </span>
                ) : null}
              </div>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
              Refreshing recomputes live figures and preserves prior decisions by item key. If the computed figures change
              after a decision, or the prior approver becomes the package generator, that decision is marked stale and must be
              re-decided by a different authorized user with a note. Approving the package never posts anything.
            </p>
            {!canManage ? (
              <p className="mt-1 text-[11px] font-semibold text-slate-500">
                Finance manage permission is required to generate the package or approve/reject items.
              </p>
            ) : null}
          </section>

          <section className="dash-panel mt-4 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-[#0F172A]">Readiness checks and approval items</h2>
                <p className="mt-1 text-[11px] text-slate-500">
                  Live values come from the current database. Decisions are merged from the saved package by item key;
                  expected/actual figures are never hard-coded. Expand a row for affected-record references and evidence.
                </p>
              </div>
              <span className="text-[10px] text-slate-400">
                {mergedItems.length} checks · data as of {fmtDate(readiness.generatedAt)}
              </span>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="gp-table min-w-[1750px] align-top">
                <thead>
                  <tr>
                    <th>Item / affected records</th>
                    <th>Current status</th>
                    <th>Expected</th>
                    <th>Actual</th>
                    <th className="text-right">Difference</th>
                    <th>Root cause</th>
                    <th>Proposed resolution</th>
                    <th>Approval requirement</th>
                    <th>Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {mergedItems.map((item) => {
                    const affected = Array.isArray(item.affectedRecords) ? item.affectedRecords : [];
                    const noteValue = decisionNotes[item.key] || "";
                    const reDecisionNeedsNote = item.decision !== "pending" && !noteValue.trim();
                    const packageStale = item.packageStale;
                    const proposedEntries = Array.isArray(item.proposedEntries) ? item.proposedEntries : [];
                    const evidence = Array.isArray(item.evidence) ? item.evidence : [];
                    return (
                      <tr key={item.key} className={item.blocking ? "bg-rose-50/30" : undefined}>
                        <td className="max-w-[330px] align-top">
                          <div className="font-bold text-[#0F172A]">{item.title}</div>
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-slate-500">
                              {item.category}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                                item.severity === "blocker"
                                  ? "border-rose-200 bg-rose-50 text-rose-800"
                                  : item.severity === "warning"
                                    ? "border-amber-200 bg-amber-50 text-amber-800"
                                    : "border-slate-200 bg-slate-50 text-slate-500"
                              }`}
                            >
                              {item.severity}
                            </span>
                            <span className="font-mono text-[9px] text-slate-400">{item.key}</span>
                          </div>
                          {item.affectedSummary ? (
                            <div className="mt-1 text-[10px] leading-snug text-slate-600">{item.affectedSummary}</div>
                          ) : null}
                          <details className="mt-1">
                            <summary className="cursor-pointer text-[10px] font-semibold text-sky-700">
                              Affected records ({item.affectedCount}) and evidence
                            </summary>
                            <div className="mt-1 space-y-1 text-[10px] leading-snug text-slate-600">
                              {affected.length > 0 ? (
                                <ul className="list-disc space-y-0.5 pl-4">
                                  {affected.slice(0, 6).map((record, index) => (
                                    <li key={index}>{recordLabel(record)}</li>
                                  ))}
                                  {affected.length > 6 ? <li>…and {affected.length - 6} more reference(s)</li> : null}
                                </ul>
                              ) : (
                                <p>No individual record references supplied for this check.</p>
                              )}
                              {item.affectedCount > affected.length && affected.length > 0 ? (
                                <p>
                                  Showing {affected.length} of {item.affectedCount} affected record(s).
                                </p>
                              ) : null}
                              {evidence.length > 0 ? (
                                <ul className="list-disc space-y-0.5 pl-4 text-slate-500">
                                  {evidence.map((entry, index) => (
                                    <li key={index}>{entry}</li>
                                  ))}
                                </ul>
                              ) : null}
                            </div>
                          </details>
                        </td>
                        <td className="align-top">
                          <span
                            className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusTone(
                              item.currentStatus,
                            )}`}
                          >
                            {labelize(item.currentStatus)}
                          </span>
                        </td>
                        <td className="max-w-[230px] whitespace-pre-wrap align-top text-[11px] leading-snug text-slate-600">
                          {item.expectedResult}
                        </td>
                        <td className="max-w-[300px] whitespace-pre-wrap align-top text-[11px] leading-snug text-slate-700">
                          {item.actualResult}
                        </td>
                        <td className="whitespace-nowrap text-right align-top font-mono text-[11px] font-bold">
                          {differenceLabel(item)}
                        </td>
                        <td className="max-w-[220px] whitespace-pre-wrap align-top text-[11px] leading-snug text-slate-600">
                          {item.rootCause || "—"}
                        </td>
                        <td className="max-w-[260px] whitespace-pre-wrap align-top text-[11px] leading-snug text-slate-600">
                          {item.proposedResolution || "—"}
                          {proposedEntries.length > 0 ? (
                            <div className="mt-1 rounded border border-slate-200 bg-slate-50 p-1 font-mono text-[10px] text-slate-600">
                              {proposedEntries.map((entry, index) => (
                                <div key={index}>
                                  {entry.accountCode} {entry.accountName} — Dr {moneyTk(entry.debit)} / Cr {moneyTk(entry.credit)}
                                  {entry.memo ? ` · ${entry.memo}` : ""}
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </td>
                        <td className="max-w-[220px] whitespace-pre-wrap align-top text-[11px] leading-snug text-slate-600">
                          {item.approvalRequirement || "—"}
                        </td>
                        <td className="max-w-[260px] align-top">
                          <span
                            className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusTone(
                              item.decision,
                            )}`}
                          >
                            {labelize(item.decision)}
                          </span>
                          {item.decision !== "pending" ? (
                            <div className="mt-1 space-y-0.5 text-[10px] text-slate-600">
                              <div>
                                By <b>{item.decidedByName || "Unknown"}</b>
                                {item.decidedAt ? ` · ${fmtDate(item.decidedAt)}` : ""}
                              </div>
                              {item.decisionNote ? <div>Note: {item.decisionNote}</div> : null}
                              {item.decisionStale ? (
                                <div className="font-semibold text-amber-700">
                                  Stale — figures changed or approver is now the generator; re-decision required.
                                </div>
                              ) : null}
                            </div>
                          ) : null}

                          {canManage && pkg && item.inPackage ? (
                            <div className="mt-2 space-y-1">
                              <input
                                type="text"
                                value={noteValue}
                                maxLength={1000}
                                onChange={(event) =>
                                  setDecisionNotes((prev) => ({ ...prev, [item.key]: event.target.value }))
                                }
                                placeholder={
                                  item.decision === "pending"
                                    ? "Decision note (optional)"
                                    : item.decisionStale
                                      ? "Re-approval / re-decision note (required)"
                                      : "Re-decision note (required)"
                                }
                                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] outline-none focus:border-sky-400"
                              />
                              {packageStale ? (
                                <div className="text-[10px] leading-snug font-semibold text-amber-700">
                                  Live figures differ from the saved package snapshot. Refresh the package before deciding.
                                </div>
                              ) : null}
                              <div className="flex flex-wrap gap-1">
                                <button
                                  type="button"
                                  className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-800 disabled:cursor-not-allowed disabled:opacity-40"
                                  disabled={
                                    decidingKey === item.key ||
                                    packageStale ||
                                    (item.decision === "approved" && !item.decisionStale) ||
                                    reDecisionNeedsNote
                                  }
                                  onClick={() => void decide(item.key, "approved")}
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  className="rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-800 disabled:cursor-not-allowed disabled:opacity-40"
                                  disabled={
                                    decidingKey === item.key ||
                                    packageStale ||
                                    (item.decision === "rejected" && !item.decisionStale) ||
                                    reDecisionNeedsNote
                                  }
                                  onClick={() => void decide(item.key, "rejected")}
                                >
                                  Reject
                                </button>
                              </div>
                              {decidingKey === item.key ? (
                                <div className="text-[10px] text-slate-500">Recording decision...</div>
                              ) : null}
                            </div>
                          ) : null}
                          {canManage && pkg && !item.inPackage ? (
                            <div className="mt-2 text-[10px] leading-snug text-amber-700">
                              This live check is not in the current package. Refresh the package before deciding it.
                            </div>
                          ) : null}
                          {canManage && !pkg ? (
                            <div className="mt-2 text-[10px] leading-snug text-slate-500">
                              Generate the approval package to enable decisions.
                            </div>
                          ) : null}
                          {!canManage ? (
                            <div className="mt-2 text-[10px] leading-snug text-slate-400">
                              Finance manage permission is required to decide package items.
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="dash-panel mt-4 p-4">
            <h2 className="text-sm font-extrabold text-[#0F172A]">Related workflows</h2>
            <p className="mt-1 text-[11px] text-slate-500">
              Remediation happens only in the controlled workflows below. This readiness center never performs their actions.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              <Link
                href="/travel/opening-balances"
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300"
              >
                Opening Balances <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/travel/reconciliation"
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300"
              >
                Reconciliation <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/travel/legacy-reconciliation"
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300"
              >
                Legacy Reconciliation <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/travel/chart-of-accounts"
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300"
              >
                Chart of Accounts <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/travel/accounting-settings"
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300"
              >
                Accounting Settings &amp; Policies <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/travel/finance"
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300"
              >
                Finance <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/travel/accounting-controls"
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300"
              >
                Accounting Controls <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
