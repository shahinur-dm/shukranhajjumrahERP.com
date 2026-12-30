import { JournalEntry } from "@/models";
import {
  AgentLedgerEntry,
  PassengerTask,
  TravelAgent,
  TravelInvoice,
  TravelPayment,
  VendorBill,
} from "@/models/travel";
import { TravelLegacyReconciliation } from "@/models/accounting";
import { roundMoney } from "@/lib/travel/money";

type AgentRow = {
  _id: unknown;
  agentCode: string;
  name: string;
  openingBalance: number;
  openingBalanceType?: string | null;
  openingBalanceDate?: Date | null;
  openingBalanceRef?: string;
};
type InvoiceRow = {
  _id: unknown;
  invoiceNo: string;
  subtotal: number;
  discount: number;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  paymentStatus: string;
  discountHistory?: unknown[];
  notes?: string;
  agentId?: unknown;
  passengerId?: unknown;
};
type EntryRow = {
  _id: unknown;
  invoiceId?: unknown;
  referenceNo?: string;
  entryType?: string;
  debit?: number;
  credit?: number;
  note?: string;
  entryDate?: Date | string;
};
type PaymentRow = {
  _id: unknown;
  receiptNo?: string;
  amount?: number;
  method?: string;
  allocations?: Array<{ method?: string; amount?: number; bankAccountId?: unknown }>;
  paymentDate?: Date | string;
};
type TaskRow = {
  _id: unknown;
  passengerId?: unknown;
  taskType?: string;
  status?: string;
  medicalFee?: number;
  medicalVendorId?: unknown;
  medicalCenterName?: string;
  medicalVendorName?: string;
  serviceInvoiceId?: unknown;
  medicalVendorBillId?: unknown;
  notes?: string;
};
type StoredRow = {
  issueKey: string;
  status?: string;
  selectedTreatment?: string;
  approvalReference?: string;
  notes?: string;
  evidenceReference?: string;
  submittedBy?: unknown;
  submittedAt?: Date | string | null;
  approvedBy?: unknown;
  approvedAt?: Date | string | null;
  rejectedBy?: unknown;
  rejectedAt?: Date | string | null;
  rejectionReason?: string;
  actionJournalKeys?: string[];
  actionSummary?: Record<string, unknown>;
  approvalHistory?: unknown[];
};

export async function computeLegacyIssues() {
  const [agents, discountInvoice, missingInvoiceEntries, invoiceIds, tasks, stored] = await Promise.all([
    TravelAgent.find({ isDeleted: { $ne: true }, openingBalance: { $ne: 0 }, $or: [{ openingBalanceType: { $exists: false } }, { openingBalanceType: null }] })
      .sort({ agentCode: 1 }).lean() as Promise<AgentRow[]>,
    TravelInvoice.findOne({ invoiceNo: "SHU-INV-1008" }).lean() as Promise<InvoiceRow | null>,
    AgentLedgerEntry.find({ entryType: "bill" }).sort({ entryDate: 1, createdAt: 1 }).lean() as Promise<EntryRow[]>,
    TravelInvoice.find({}).select("_id").lean() as Promise<Array<{ _id: unknown }>>,
    PassengerTask.find({
      taskType: "medical",
      medicalFee: { $gt: 0 },
    }).sort({ createdAt: 1 }).lean() as Promise<TaskRow[]>,
    TravelLegacyReconciliation.find({}).lean() as Promise<StoredRow[]>,
  ]);

  const invoiceIdSet = new Set(invoiceIds.map((row) => String(row._id)));
  const orphanEntries = missingInvoiceEntries.filter((entry) => Boolean(entry.invoiceId) && !invoiceIdSet.has(String(entry.invoiceId)));
  const candidateMedicalBills = await VendorBill.find({
    isVoided: { $ne: true },
    passengerId: { $in: tasks.map((task) => task.passengerId).filter(Boolean) },
    serviceType: { $regex: /^medical$/i },
  }).select("_id passengerId totalCost").lean() as Array<{ _id?: unknown; passengerId?: unknown; totalCost?: number }>;
  const postedMedicalBillIds = new Set(
    candidateMedicalBills.length
      ? await JournalEntry.distinct("sourceId", {
          status: "posted",
          sourceType: "VendorBill",
          sourceId: { $in: candidateMedicalBills.map((bill) => String(bill._id)) },
        })
      : [],
  );
  const medicalBills = candidateMedicalBills.filter((bill) => postedMedicalBillIds.has(String(bill._id)));
  const openMedicalTasks = tasks.filter((task) => {
    if (task.serviceInvoiceId || task.medicalVendorBillId) return false;
    const fee = roundMoney(Number(task.medicalFee || 0));
    return !medicalBills.some((bill) => String(bill.passengerId || "") === String(task.passengerId || "") && Math.abs(roundMoney(Number(bill.totalCost || 0)) - fee) <= 0.01);
  });
  let discountPayments: PaymentRow[] = [];
  let discountAdjustments: EntryRow[] = [];
  let discountJournalCount = 0;
  if (discountInvoice) {
    [discountPayments, discountAdjustments, discountJournalCount] = await Promise.all([
      TravelPayment.find({ invoiceId: discountInvoice._id, isReversed: { $ne: true } }).sort({ paymentDate: 1 }).lean() as Promise<PaymentRow[]>,
      AgentLedgerEntry.find({ invoiceId: discountInvoice._id, entryType: "adjustment", isReversed: { $ne: true } }).lean() as Promise<EntryRow[]>,
      JournalEntry.countDocuments({ sourceType: "TravelInvoice", sourceId: String(discountInvoice._id) }),
    ]);
  }

  const storedByKey = new Map(stored.map((row) => [row.issueKey, row]));
  const issues = [
    {
      issueKey: "agent-openings",
      issueType: "agent_openings",
      title: `Legacy agent opening balances — BDT ${roundMoney(agents.reduce((sum, agent) => sum + Number(agent.openingBalance || 0), 0)).toFixed(2)}`,
      amount: roundMoney(agents.reduce((sum, agent) => sum + Number(agent.openingBalance || 0), 0)),
      recordCount: agents.length,
      discrepancy: `${agents.length} active legacy agents carry opening balances without an approved agent-owes / advance-held classification. The balances are not linked to the proposed GL opening treatment.`,
      originalRecords: agents.map((agent) => ({
        agentId: String(agent._id),
        agentCode: agent.agentCode,
        name: agent.name,
        openingBalance: Number(agent.openingBalance || 0),
        openingBalanceType: agent.openingBalanceType || null,
        openingBalanceDate: agent.openingBalanceDate || null,
        openingBalanceRef: agent.openingBalanceRef || "",
      })),
      proposedTreatments: [
        { code: "agent_owes", label: "Agent owes — receivable", description: "Dr Accounts Receivable / Cr Opening Balance Equity, and add a subledger opening debit.", requires: ["Per-agent approved classification", "Supporting agent statement"] },
        { code: "advance_held", label: "Advance held — liability", description: "Dr Opening Balance Equity / Cr Customer & Agent Advances, and add a subledger opening credit.", requires: ["Per-agent approved classification", "Supporting advance evidence"] },
      ],
    },
    ...(discountInvoice ? [{
      issueKey: "invoice-discount",
      issueType: "invoice_discount",
      title: `Legacy discount — ${discountInvoice.invoiceNo}`,
      amount: roundMoney(discountInvoice.discount || 0),
      recordCount: 1,
      discrepancy: `Invoice ${discountInvoice.invoiceNo} carries a legacy discount with reason recorded in discountHistory and no matching general-ledger journal. Intent and treatment require approval.`,
      originalRecords: [{
        invoiceId: String(discountInvoice._id),
        invoiceNo: discountInvoice.invoiceNo,
        subtotal: Number(discountInvoice.subtotal || 0),
        discount: Number(discountInvoice.discount || 0),
        totalAmount: Number(discountInvoice.totalAmount || 0),
        paidAmount: Number(discountInvoice.paidAmount || 0),
        outstandingAmount: Number(discountInvoice.outstandingAmount || 0),
        paymentStatus: discountInvoice.paymentStatus,
        discountHistory: discountInvoice.discountHistory || [],
        notes: discountInvoice.notes || "",
        payments: discountPayments.map((payment) => ({ paymentId: String(payment._id), receiptNo: payment.receiptNo, amount: Number(payment.amount || 0), method: payment.method, paymentDate: payment.paymentDate })),
        adjustments: discountAdjustments.map((entry) => ({ entryId: String(entry._id), referenceNo: entry.referenceNo, debit: Number(entry.debit || 0), credit: Number(entry.credit || 0), note: entry.note || "" })),
        journalCount: discountJournalCount,
      }],
      proposedTreatments: [
        { code: "backfill", label: "Authorize discount and backfill", description: "Approve the legacy discount, then post the missing invoice and receipt journals using the existing wallet movements (no new cash receipt).", requires: ["Written management confirmation of the discount", "Evidence supporting the original discount"] },
        { code: "reverse", label: "Reverse unauthorized discount and backfill", description: "Reverse the discount in the AgentLedger, restore the invoice due, then post the full invoice/receipt journals with no discount; collect the restored due.", requires: ["Management confirmation that the discount was unauthorized", "Collection/recovery authorization"] },
      ],
    }] : []),
    {
      issueKey: "orphan-direct-entries",
      issueType: "orphan_direct_entries",
      title: `Orphan direct entries — BDT ${roundMoney(orphanEntries.reduce((sum, entry) => sum + Number(entry.debit || 0) - Number(entry.credit || 0), 0)).toFixed(2)}`,
      amount: roundMoney(orphanEntries.reduce((sum, entry) => sum + Number(entry.debit || 0) - Number(entry.credit || 0), 0)),
      recordCount: orphanEntries.length,
      discrepancy: `${orphanEntries.length} AgentLedger direct bill entries reference Travel Invoices that no longer exist. They have no verified invoice source and require validation or authorized reversal.`,
      originalRecords: orphanEntries.map((entry) => ({
        entryId: String(entry._id), invoiceId: entry.invoiceId ? String(entry.invoiceId) : null, referenceNo: entry.referenceNo || "", entryType: entry.entryType || "",
        debit: Number(entry.debit || 0), credit: Number(entry.credit || 0), note: entry.note || "", entryDate: entry.entryDate || null,
      })),
      proposedTreatments: [
        { code: "reverse_entries", label: "Reconstruct or verify, otherwise reverse", description: "For each missing reference, reconstruct only with supporting source evidence; otherwise mark the orphan subledger entries reversed. No GL write-off is posted without evidence.", requires: ["Per-entry evidence review", "Finance approval for reversal"] },
      ],
    },
    {
      issueKey: "medical-fees",
      issueType: "legacy_medical_fees",
      title: `Legacy medical fees — BDT ${roundMoney(openMedicalTasks.reduce((sum, task) => sum + Number(task.medicalFee || 0), 0)).toFixed(2)}`,
      amount: roundMoney(openMedicalTasks.reduce((sum, task) => sum + Number(task.medicalFee || 0), 0)),
      recordCount: openMedicalTasks.length,
      discrepancy: `${openMedicalTasks.length} completed/in-progress medical tasks carry medical fees but are not linked to a customer service invoice or a vendor direct-cost bill.`,
      originalRecords: openMedicalTasks.map((task) => ({
        taskId: String(task._id), passengerId: task.passengerId ? String(task.passengerId) : null, taskType: task.taskType, status: task.status,
        medicalFee: Number(task.medicalFee || 0), medicalVendorId: task.medicalVendorId ? String(task.medicalVendorId) : null,
        medicalVendorName: task.medicalVendorName || "", medicalCenterName: task.medicalCenterName || "", notes: task.notes || "",
      })),
      proposedTreatments: [
        { code: "customer_revenue", label: "Customer service revenue", description: "Create a Medical service invoice for each unlinked task and recognize the service revenue/receivable.", requires: ["Approved medical fee", "Medical purpose configuration"] },
        { code: "vendor_direct_cost", label: "Vendor direct cost", description: "Create a Medical vendor bill for each task that has an identified vendor and recognize direct cost/payable.", requires: ["Identified medical vendor", "Vendor approval"] },
        { code: "pass_through", label: "Pass-through (customer invoice + vendor cost)", description: "Create both the customer Medical invoice and the linked vendor direct-cost bill for each task with a vendor.", requires: ["Identified medical vendor", "Customer and vendor approval"] },
      ],
    },
  ];

  return issues
    .filter((issue) => issue.recordCount > 0 || storedByKey.has(issue.issueKey))
    .map((issue) => {
    const row = storedByKey.get(issue.issueKey);
    return {
      ...issue,
      status: row?.status || "open",
      selectedTreatment: row?.selectedTreatment || "",
      approvalReference: row?.approvalReference || "",
      notes: row?.notes || "",
      evidenceReference: row?.evidenceReference || "",
      submittedBy: row?.submittedBy ? String(row.submittedBy) : null,
      submittedAt: row?.submittedAt || null,
      approvedBy: row?.approvedBy ? String(row.approvedBy) : null,
      approvedAt: row?.approvedAt || null,
      rejectedBy: row?.rejectedBy ? String(row.rejectedBy) : null,
      rejectedAt: row?.rejectedAt || null,
      rejectionReason: row?.rejectionReason || "",
      actionJournalKeys: row?.actionJournalKeys || [],
      actionSummary: row?.actionSummary || {},
      approvalHistory: row?.approvalHistory || [],
    };
  });
}
