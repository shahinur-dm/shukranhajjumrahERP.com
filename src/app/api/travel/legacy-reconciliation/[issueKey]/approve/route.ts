import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { getTravelAccountingConfig, postTravelJournal } from "@/lib/travel/accounting";
import { resolvePaymentAccount } from "@/lib/travel/payment-accounts";
import { calcBillStatus, roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { computeLegacyIssues } from "@/lib/travel/legacy-reconciliation";
import { createTravelInvoiceAtomic } from "@/lib/travel/invoice-service";
import { JournalEntry } from "@/models";
import {
  AgentLedgerEntry,
  Passenger,
  PassengerTask,
  TravelAgent,
  TravelInvoice,
  TravelPayment,
  VendorBill,
  WorkPurpose,
} from "@/models/travel";
import { TravelLegacyReconciliation as LegacyIssueModel } from "@/models/accounting";

type Ctx = { params: Promise<{ issueKey: string }> };
type Submission = {
  treatment?: string;
  agentClassifications?: Array<{ agentId?: string; type?: string }>;
  effectiveDate?: string;
  note?: string;
};

function parseEffectiveDate(value: unknown) {
  if (!value) return new Date();
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new Error("invalid_effective_date");
  return date;
}

async function createLegacyMedicalVendorBill(input: {
  taskId: string;
  passengerId: string;
  vendorId: string;
  amount: number;
  actorId: string;
  actorName: string;
}) {
  const idempotencyKey = `legacy-medical-vendor-bill:${input.taskId}`;
  const existing = await VendorBill.findOne({ idempotencyKey }).lean();
  if (existing) return existing as Record<string, unknown>;
  return runInTransaction(async (session) => {
    const billNo = await nextTravelCode("travel_vendor_bill_no", "SHU-VB", session);
    const calc = calcBillStatus(input.amount, 0);
    const [bill] = await VendorBill.create([
      {
        billNo,
        vendorId: input.vendorId,
        passengerId: input.passengerId,
        serviceType: "medical",
        description: `Legacy medical fee reconciliation (task ${input.taskId})`,
        totalCost: calc.totalCost,
        paidAmount: 0,
        outstandingAmount: calc.outstandingAmount,
        status: "unpaid",
        billDate: new Date(),
        idempotencyKey,
        createdBy: input.actorId,
      },
    ], session ? { session } : undefined);
    await postTravelJournal({
      postingKey: `vendor_bill:${String(bill._id)}:issue`,
      action: "issue",
      sourceType: "VendorBill",
      sourceId: String(bill._id),
      sourceNo: billNo,
      entryDate: new Date(),
      memo: `Legacy medical vendor bill ${billNo}`,
      lines: [
        { role: "directCost", debit: calc.totalCost, memo: `Legacy medical vendor cost ${billNo}` },
        { role: "payable", credit: calc.totalCost, memo: `Legacy medical vendor payable ${billNo}` },
      ],
      meta: { legacyMedicalTaskId: input.taskId, passengerId: input.passengerId, serviceType: "medical" },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
      optional: false,
    });
    await recordTravelAudit({
      module: "legacy_reconciliation",
      entityType: "VendorBill",
      entityId: String(bill._id),
      action: "legacy_medical_vendor_bill",
      summary: `Created legacy medical vendor bill ${billNo} for ${calc.totalCost} BDT`,
      meta: { taskId: input.taskId, billId: String(bill._id), amount: calc.totalCost },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });
    return bill.toObject() as Record<string, unknown>;
  });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const { issueKey: rawIssueKey } = await ctx.params;
  const issueKey = decodeURIComponent(rawIssueKey || "");
  const body = await req.json().catch(() => ({}));
  const approvalReference = String(body.approvalReference || "").trim();
  if (!approvalReference) return NextResponse.json({ error: "approval_reference_required" }, { status: 400 });
  const config = await getTravelAccountingConfig();
  if (!config) return NextResponse.json({ error: "accounting_not_configured", message: "Approve the travel accounting mapping before applying legacy financial corrections." }, { status: 503 });
  const doc = await LegacyIssueModel.findOne({ issueKey });
  if (!doc) return NextResponse.json({ error: "legacy_issue_not_found" }, { status: 404 });
  if (["approved", "resolved"].includes(String(doc.status))) {
    return NextResponse.json({ data: doc.toObject(), deduplicated: true });
  }
  if (doc.status !== "pending_approval") {
    return NextResponse.json({ error: "legacy_issue_not_pending", message: "Submit the legacy issue before approval." }, { status: 409 });
  }
  if (doc.submittedBy && String(doc.submittedBy) === String(session.id)) {
    return NextResponse.json({ error: "maker_checker_required", message: "A different authorized user must approve the legacy correction." }, { status: 403 });
  }
  const issues = await computeLegacyIssues();
  const issue = issues.find((row) => row.issueKey === issueKey);
  if (!issue) return NextResponse.json({ error: "legacy_issue_not_found" }, { status: 404 });
  const submission = ((doc.actionSummary as Record<string, unknown> | undefined)?.submission || {}) as Submission;
  const treatment = String(doc.selectedTreatment || submission.treatment || "");
  const effectiveDate = parseEffectiveDate(body.effectiveDate || submission.effectiveDate);
  let journalKeys: string[] = [];
  let actionSummary: Record<string, unknown> = {};

  try {
    if (issueKey === "agent-openings") {
      const currentAgents = issue.originalRecords as Array<{ agentId: string; openingBalance: number }>;
      const classificationMap = new Map<string, string>();
      if (Array.isArray(submission.agentClassifications)) {
        for (const row of submission.agentClassifications) {
          classificationMap.set(String(row.agentId || ""), String(row.type || ""));
        }
      }
      if (classificationMap.size === 0) {
        for (const agent of currentAgents) classificationMap.set(agent.agentId, treatment);
      }
      actionSummary = await runInTransaction(async (txSession) => {
        const keys: string[] = [];
        let classified = 0;
        for (const issueAgent of currentAgents) {
          const type = classificationMap.get(issueAgent.agentId);
          if (!["agent_owes", "advance_held"].includes(type || "")) throw new Error("agent_classification_incomplete");
          const agent = await TravelAgent.findOne({ _id: issueAgent.agentId, isDeleted: { $ne: true } }).session(txSession || null);
          if (!agent) throw new Error("legacy_agent_not_found");
          const amount = roundMoney(Number(agent.openingBalance || 0));
          if (amount <= 0) continue;
          const postingKey = `legacy_agent_opening:${String(agent._id)}:${type}`;
          const journal = await JournalEntry.findOne({ postingKey }).session(txSession || null).lean();
          if (!journal) {
            await postTravelJournal({
              postingKey,
              action: "legacy_agent_opening",
              sourceType: "TravelAgent",
              sourceId: String(agent._id),
              sourceNo: agent.agentCode,
              entryDate: effectiveDate,
              memo: `Legacy opening balance approval for agent ${agent.agentCode}`,
              lines: type === "agent_owes"
                ? [
                    { role: "receivable", debit: amount, memo: `Agent opening receivable ${agent.agentCode}` },
                    { role: "openingEquity", credit: amount, memo: `Agent opening equity ${agent.agentCode}` },
                  ]
                : [
                    { role: "openingEquity", debit: amount, memo: `Agent opening advance ${agent.agentCode}` },
                    { role: "advances", credit: amount, memo: `Agent opening advance liability ${agent.agentCode}` },
                  ],
              meta: { agentId: String(agent._id), agentCode: agent.agentCode, type, approvalReference },
              actorId: session.id,
              actorName: session.name,
              session: txSession,
              optional: false,
            });
            keys.push(postingKey);
            const idempotencyKey = `legacy-agent-opening:${String(agent._id)}`;
            const existingEntry = await AgentLedgerEntry.findOne({ idempotencyKey }).session(txSession || null).lean();
            if (!existingEntry) {
              await AgentLedgerEntry.create([{
                agentId: agent._id,
                clientType: "agent",
                passengerId: undefined,
                entryType: "adjustment",
                debit: type === "agent_owes" ? amount : 0,
                credit: type === "advance_held" ? amount : 0,
                referenceNo: approvalReference,
                note: `Legacy opening balance approved (${type}): ${agent.agentCode}`,
                entryDate: effectiveDate,
                idempotencyKey,
                createdBy: session.id,
              }], txSession ? { session: txSession } : undefined);
            }
          }
          if (agent.openingBalanceType !== type || !agent.openingBalanceDate) {
            agent.openingBalanceType = type as never;
            agent.openingBalanceDate = effectiveDate;
            agent.openingBalanceRef = approvalReference.slice(0, 120);
            agent.updatedBy = session.id as never;
            await agent.save(txSession ? { session: txSession } : undefined);
            classified += 1;
          }
        }
        return { journalKeys: keys, classifiedAgents: classified, agentCount: currentAgents.length };
      });
    } else if (issueKey === "orphan-direct-entries") {
      const entries = issue.originalRecords as Array<{ entryId: string }>;
      actionSummary = await runInTransaction(async (txSession) => {
        const result = await AgentLedgerEntry.updateMany(
          { _id: { $in: entries.map((entry) => entry.entryId) }, isReversed: { $ne: true } },
          { $set: { isReversed: true, reversedAt: new Date(), reversedBy: session.id } },
          txSession ? { session: txSession } : undefined,
        );
        return { reversedEntries: result.modifiedCount || 0, orphanCount: entries.length };
      });
    } else if (issueKey === "invoice-discount") {
      const invoiceId = (issue.originalRecords[0] as { invoiceId?: string } | undefined)?.invoiceId;
      if (!invoiceId) throw new Error("legacy_invoice_not_found");
      actionSummary = await runInTransaction(async (txSession) => {
        const invoice = await TravelInvoice.findOne({ _id: invoiceId, isVoided: false }).session(txSession || null);
        if (!invoice) throw new Error("legacy_invoice_not_found");
        const oldDiscount = roundMoney(Number(invoice.discount || 0));
        const otherJournals = await JournalEntry.find({
          sourceType: "TravelInvoice",
          sourceId: String(invoice._id),
          action: { $nin: ["legacy_invoice_backfill", "legacy_receipt_backfill"] },
        }).session(txSession || null).lean();
        if (otherJournals.length) throw new Error("legacy_invoice_gl_already_present");
        const keys: string[] = [];
        const payments = await TravelPayment.find({ invoiceId: invoice._id, isReversed: { $ne: true } }).sort({ paymentDate: 1 }).session(txSession || null).lean();
        if (treatment === "reverse") {
          const next = {
            subtotal: Number(invoice.subtotal || 0),
            discount: 0,
            tax: Number(invoice.tax || 0),
            paidAmount: Number(invoice.paidAmount || 0),
          };
          const total = roundMoney(next.subtotal - next.discount + next.tax);
          invoice.discount = 0;
          invoice.totalAmount = total;
          invoice.outstandingAmount = roundMoney(Math.max(0, total - next.paidAmount));
          invoice.paymentStatus = invoice.outstandingAmount <= 0.005 ? "paid" : next.paidAmount > 0.005 ? "partial" : "unpaid";
          const receiptNos = new Set(payments.map((payment) => String(payment.receiptNo || "")));
          const adjustments = await AgentLedgerEntry.find({ invoiceId: invoice._id, entryType: "adjustment", isReversed: { $ne: true }, credit: oldDiscount }).session(txSession || null).lean();
          const targetAdjustments = adjustments.filter((entry) => !receiptNos.size || receiptNos.has(String(entry.referenceNo || "")));
          if (targetAdjustments.length) {
            await AgentLedgerEntry.updateMany(
              { _id: { $in: targetAdjustments.map((entry) => entry._id) }, isReversed: { $ne: true } },
              { $set: { isReversed: true, reversedAt: new Date(), reversedBy: session.id } },
              txSession ? { session: txSession } : undefined,
            );
          }
        }
        const discountForJournal = treatment === "reverse" ? 0 : oldDiscount;
        const invoiceTotal = roundMoney(Number(invoice.subtotal || 0) - discountForJournal + Number(invoice.tax || 0));
        if (!(invoiceTotal >= 0)) throw new Error("legacy_invoice_value_invalid");
        await postTravelJournal({
          postingKey: `legacy_invoice_backfill:${String(invoice._id)}:issue`,
          action: "legacy_invoice_backfill",
          sourceType: "TravelInvoice",
          sourceId: String(invoice._id),
          sourceNo: invoice.invoiceNo,
          entryDate: invoice.invoiceDate || new Date(),
          memo: `Legacy invoice/receipt backfill for ${invoice.invoiceNo}${discountForJournal > 0 ? " including approved discount" : " with discount reversed"}`,
          lines: [
            { role: "receivable", debit: invoiceTotal, memo: `Legacy receivable ${invoice.invoiceNo}` },
            { role: "revenue", credit: roundMoney(Number(invoice.subtotal || 0)), memo: `Legacy revenue ${invoice.invoiceNo}` },
            ...(discountForJournal > 0 ? [{ role: "discount" as const, debit: discountForJournal, memo: `Legacy approved discount ${invoice.invoiceNo}` }] : []),
            ...(Number(invoice.tax || 0) > 0 ? [{ role: "taxPayable" as const, credit: Number(invoice.tax || 0), memo: `Legacy tax ${invoice.invoiceNo}` }] : []),
          ],
          meta: { invoiceId: String(invoice._id), invoiceNo: invoice.invoiceNo, treatment, oldDiscount, approvalReference },
          actorId: session.id,
          actorName: session.name,
          session: txSession,
          optional: false,
        });
        keys.push(`legacy_invoice_backfill:${String(invoice._id)}:issue`);
        const walletLines: Array<{ walletId: string; debit: number; memo: string }> = [];
        let paidTotal = 0;
        for (const payment of payments) {
          const paymentDate = payment.paymentDate ? new Date(payment.paymentDate) : new Date();
          const allocations = Array.isArray(payment.allocations) && payment.allocations.length
            ? payment.allocations
            : [{ method: payment.method, amount: payment.amount, bankAccountId: payment.bankAccountId }];
          for (const allocation of allocations) {
            const amount = roundMoney(Number(allocation.amount || 0));
            if (amount <= 0) continue;
            const wallet = await resolvePaymentAccount({
              method: String(allocation.method || payment.method || "cash"),
              bankAccountId: allocation.bankAccountId ? String(allocation.bankAccountId) : undefined,
              session: txSession,
            });
            walletLines.push({ walletId: String(wallet._id), debit: amount, memo: `Legacy receipt ${payment.receiptNo || ""} (${allocation.method || payment.method})` });
            paidTotal = roundMoney(paidTotal + amount);
          }
          void paymentDate;
        }
        if (Number(invoice.paidAmount || 0) > 0.005 && paidTotal <= 0.005) throw new Error("legacy_payment_record_missing");
        if (Math.abs(paidTotal - Number(invoice.paidAmount || 0)) > 0.01) throw new Error("legacy_payment_total_mismatch");
        if (paidTotal > 0.005) {
          await postTravelJournal({
            postingKey: `legacy_invoice_backfill:${String(invoice._id)}:receipt`,
            action: "legacy_receipt_backfill",
            sourceType: "TravelInvoice",
            sourceId: String(invoice._id),
            sourceNo: invoice.invoiceNo,
            entryDate: payments[payments.length - 1]?.paymentDate || invoice.invoiceDate || new Date(),
            memo: `Legacy wallet receipt backfill for ${invoice.invoiceNo} (no new cash/bank movement)`,
            lines: [
              ...walletLines,
              { role: "receivable", credit: paidTotal, memo: `Legacy receipt settlement ${invoice.invoiceNo}` },
            ],
            meta: { invoiceId: String(invoice._id), invoiceNo: invoice.invoiceNo, paymentIds: payments.map((payment) => String(payment._id)), paidTotal, treatment, approvalReference },
            actorId: session.id,
            actorName: session.name,
            session: txSession,
            optional: false,
          });
          keys.push(`legacy_invoice_backfill:${String(invoice._id)}:receipt`);
        }
        invoice.discountHistory = [
          ...(Array.isArray(invoice.discountHistory) ? invoice.discountHistory : []),
          { type: "legacy_reconciliation", action: treatment, amount: oldDiscount, approvalReference, appliedBy: session.id, appliedByName: session.name, appliedAt: new Date() },
        ] as never;
        await invoice.save(txSession ? { session: txSession } : undefined);
        return { invoiceId: String(invoice._id), invoiceNo: invoice.invoiceNo, oldDiscount, discountForJournal, paidTotal, journalKeys: keys };
      });
      journalKeys = Array.isArray((actionSummary as { journalKeys?: unknown }).journalKeys) ? (actionSummary as { journalKeys: string[] }).journalKeys : [];
    } else if (issueKey === "medical-fees") {
      const tasks = issue.originalRecords as Array<{ taskId: string; medicalFee: number; medicalVendorId?: string | null }>;
      const purpose = await WorkPurpose.findOne({ code: "medical", isActive: true }).lean() as { _id: unknown } | null;
      if (!purpose) throw new Error("medical_purpose_not_found");
      const processed: Array<Record<string, unknown>> = [];
      const keys: string[] = [];
      for (const record of tasks) {
        const task = await PassengerTask.findById(record.taskId);
        if (!task) continue;
        const passenger = await Passenger.findOne({ _id: task.passengerId, isDeleted: { $ne: true } }).lean() as {
          _id: unknown; clientType?: string; agentId?: unknown;
        } | null;
        if (!passenger) throw new Error("legacy_medical_passenger_missing");
        const fee = roundMoney(Number(task.medicalFee || 0));
        if (fee <= 0) continue;
        const createInvoice = treatment === "customer_revenue" || treatment === "pass_through";
        const createVendorBill = treatment === "vendor_direct_cost" || treatment === "pass_through";
        if (createVendorBill && !task.medicalVendorId) throw new Error("medical_vendor_required");
        let invoiceId: unknown = task.serviceInvoiceId || undefined;
        let vendorBillId: unknown = task.medicalVendorBillId || undefined;
        if (createInvoice && !task.serviceInvoiceId) {
          const invoice = await createTravelInvoiceAtomic({
            purposeId: String(purpose._id),
            passengerId: String(task.passengerId),
            clientType: passenger.clientType === "agent" ? "agent" : passenger.clientType === "walk_in" ? "walk_in" : "direct",
            agentId: passenger.agentId ? String(passenger.agentId) : undefined,
            serviceDetails: { legacyMedicalTaskId: String(task._id), medicalCenterName: task.medicalCenterName || "", medicalVendorId: task.medicalVendorId ? String(task.medicalVendorId) : "", legacyMedical: true },
            subtotal: fee,
            discount: 0,
            tax: 0,
            invoiceDate: new Date().toISOString(),
            notes: `Legacy medical fee reconciliation from task ${String(task._id)}`,
            idempotencyKey: `legacy-medical-invoice:${String(task._id)}`,
            vendorCostEntry: treatment === "pass_through" && task.medicalVendorId ? { vendorId: String(task.medicalVendorId), totalCost: fee, description: `Legacy medical vendor cost (task ${String(task._id)})` } : undefined,
            actorId: session.id,
            actorName: session.name,
          });
          const createdInvoice = invoice.invoice as { _id: unknown };
          invoiceId = createdInvoice._id;
          task.serviceInvoiceId = createdInvoice._id as never;
          keys.push(`invoice:${String(createdInvoice._id)}:issue`);
          if (treatment === "pass_through") {
            const vendorBill = await VendorBill.findOne({ idempotencyKey: `vb-${String(createdInvoice._id)}` }).lean() as { _id: unknown } | null;
            if (vendorBill) {
              vendorBillId = vendorBill._id;
              task.medicalVendorBillId = vendorBill._id as never;
              keys.push(`vendor_bill:${String(vendorBill._id)}:issue`);
            }
          }
        } else if (createVendorBill && !task.medicalVendorBillId) {
          const bill = await createLegacyMedicalVendorBill({
            taskId: String(task._id),
            passengerId: String(task.passengerId),
            vendorId: String(task.medicalVendorId),
            amount: fee,
            actorId: session.id,
            actorName: session.name,
          });
          vendorBillId = bill._id;
          task.medicalVendorBillId = bill._id as never;
          keys.push(`vendor_bill:${String(bill._id)}:issue`);
        }
        if (task.isModified()) await task.save();
        processed.push({ taskId: String(task._id), invoiceId: invoiceId ? String(invoiceId) : null, vendorBillId: vendorBillId ? String(vendorBillId) : null });
      }
      actionSummary = { processedTasks: processed, journalKeys: keys, medicalPurposeId: String(purpose._id) };
      journalKeys = keys;
    } else {
      throw new Error("unsupported_legacy_issue");
    }

    doc.status = "resolved";
    doc.approvalReference = approvalReference;
    doc.approvedBy = session.id as never;
    doc.approvedAt = new Date();
    doc.resolvedAt = new Date();
    doc.resolvedBy = session.id as never;
    doc.actionJournalKeys = journalKeys;
    doc.actionSummary = {
      ...((doc.actionSummary as Record<string, unknown> | undefined) || {}),
      result: actionSummary,
    };
    doc.approvalHistory = [
      ...(doc.approvalHistory || []),
      { action: "approved_and_applied", by: session.id, byName: session.name, at: new Date(), reference: approvalReference, treatment, note: String(body.note || "Legacy correction applied through approved workflow.") },
    ] as never;
    doc.updatedBy = session.id as never;
    await doc.save();
    await recordTravelAudit({
      module: "legacy_reconciliation",
      entityType: "TravelLegacyReconciliation",
      entityId: String(doc._id),
      action: "approve_and_apply",
      summary: `Approved and applied legacy reconciliation ${issueKey} using ${treatment}`,
      meta: { issueKey, treatment, approvalReference, journalKeys, result: actionSummary },
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: doc.toObject() });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "failed" }, { status: 400 });
  }
}
