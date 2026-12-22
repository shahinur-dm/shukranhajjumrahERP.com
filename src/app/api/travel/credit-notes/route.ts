import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { getTravelAccountingConfig, postTravelJournal } from "@/lib/travel/accounting";
import { reverseCommissionAccrualsForInvoice, syncCommissionsForInvoice } from "@/lib/travel/commission-service";
import { calcBillStatus, calcInvoiceAmounts, roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  applyGroupCreditAllocations,
  applyShareCreditAllocations,
  parentFromShares,
  resolveGroupCreditAllocations,
  resolveShareCreditAllocations,
  type CreditShare,
  type GroupCreditAllocation,
} from "@/lib/travel/credit-note-allocations";
import { AgentLedgerEntry, TravelCreditNote, TravelGroupCost, TravelInvoice, VendorBill } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const sp = req.nextUrl.searchParams;
  const filter: Record<string, unknown> = {};
  const creditType = sp.get("creditType");
  const invoiceId = sp.get("invoiceId");
  const vendorBillId = sp.get("vendorBillId");
  if (creditType === "customer" || creditType === "vendor") filter.creditType = creditType;
  if (invoiceId) filter.invoiceId = invoiceId;
  if (vendorBillId) filter.vendorBillId = vendorBillId;
  const rows = await TravelCreditNote.find(filter)
    .populate("invoiceId", "invoiceNo totalAmount paidAmount outstandingAmount paymentStatus")
    .populate("vendorBillId", "billNo totalCost paidAmount outstandingAmount status")
    .populate("passengerId", "fullName paxCode")
    .populate("agentId", "name agentCode")
    .populate("vendorId", "name vendorCode")
    .sort({ issueDate: -1, createdAt: -1 })
    .lean();
  return NextResponse.json({ data: rows });
}

type DocumentLike = {
  _id: unknown;
  save: (opts?: Record<string, unknown>) => Promise<unknown>;
  toObject?: () => Record<string, unknown>;
};

type CreditInvoiceDoc = DocumentLike & {
  invoiceNo: string;
  subtotal: number;
  discount: number;
  tax: number;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  paymentStatus: string;
  passengerId: unknown;
  agentId?: unknown;
  clientType: "agent" | "direct" | "walk_in";
  isVoided?: boolean;
  passengerShares?: unknown[];
  revenueRecognitionMode?: "invoice_issue" | "completion";
  deferredRevenueAmount?: number;
  revenueRecognizedAt?: Date | string | null;
};

type CreditBillDoc = DocumentLike & {
  billNo: string;
  totalCost: number;
  paidAmount: number;
  outstandingAmount: number;
  status: string;
  vendorId: unknown;
  passengerId?: unknown;
  isVoided?: boolean;
};

type GroupCostDoc = DocumentLike & {
  groupId: unknown;
  totalCost: number;
  allocations: GroupCreditAllocation[];
};

/**
 * Approved credit note:
 *  - customer: reduces service value/receivable. If revenue is still deferred under completion mode,
 *    the credit reduces deferred revenue; otherwise it is presented as a sales discount.
 *  - vendor: reduces the vendor bill cost/payable and, for shared group costs, the per-passenger group allocations.
 * No cash/bank movement is created. Use the refund workflow when cash is actually returned.
 */
export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const body = await req.json().catch(() => ({}));
  const creditType = body.creditType === "vendor" ? "vendor" : "customer";
  const amount = roundMoney(body.amount || 0);
  if (!(amount > 0)) return NextResponse.json({ error: "invalid_amount" }, { status: 400 });
  if (creditType === "customer" && !String(body.invoiceId || "").trim()) {
    return NextResponse.json({ error: "invoice_required", message: "Select the invoice to credit." }, { status: 400 });
  }
  if (creditType === "vendor" && !String(body.vendorBillId || "").trim()) {
    return NextResponse.json({ error: "vendor_bill_required", message: "Select the vendor bill to credit." }, { status: 400 });
  }
  const config = await getTravelAccountingConfig();
  if (!config) {
    return NextResponse.json({ error: "accounting_not_configured", message: "Approve the travel account mapping before recording credit notes." }, { status: 503 });
  }
  if (body.idempotencyKey) {
    const existing = await TravelCreditNote.findOne({ idempotencyKey: String(body.idempotencyKey) }).lean();
    if (existing) return NextResponse.json({ data: existing, deduplicated: true });
  }

  try {
    let commissionSyncInvoiceId: string | null = null;
    const result = await runInTransaction(async (txSession) => {
      const noteNo = await nextTravelCode("travel_credit_note_no", "SHU-CN", txSession);
      const issueDate = body.issueDate ? new Date(body.issueDate) : new Date();
      if (Number.isNaN(issueDate.getTime())) throw new Error("invalid_issue_date");
      let invoice: CreditInvoiceDoc | null = null;
      let vendorBill: CreditBillDoc | null = null;
      let nextInvoice: ReturnType<typeof calcInvoiceAmounts> | null = null;
      let nextBill: ReturnType<typeof calcBillStatus> | null = null;
      let isShared = false;
      let allocationMethod: string = "single";
      let passengerAllocations: Array<Record<string, unknown>> = [];
      let vendorAllocations: Array<Record<string, unknown>> = [];
      let groupId: unknown = null;
      let revenueTreatment: "discount" | "deferred_revenue" = "discount";
      let deferredRevenueReduction = 0;

      if (creditType === "customer") {
        invoice = await TravelInvoice.findOne({ _id: String(body.invoiceId), isVoided: false })
          .session(txSession || null) as unknown as CreditInvoiceDoc;
        if (!invoice) throw new Error("invoice_not_found");
        isShared = Array.isArray(invoice.passengerShares) && invoice.passengerShares.length > 0;
        const serviceValue = roundMoney(Number(invoice.subtotal || 0) - Number(invoice.discount || 0));
        if (!isShared && amount > serviceValue + 0.005) throw new Error("credit_note_exceeds_service_value");
        revenueTreatment = invoice.revenueRecognitionMode === "completion" && !invoice.revenueRecognizedAt && Number(invoice.deferredRevenueAmount || 0) > 0
          ? "deferred_revenue"
          : "discount";

        if (isShared) {
          const shares = (invoice.passengerShares || []).map((share) => {
            const raw = share as { toObject?: () => Record<string, unknown> };
            return raw && typeof raw.toObject === "function" ? raw.toObject() : { ...(share as Record<string, unknown>) };
          }) as unknown as CreditShare[];
          const shareServiceValue = roundMoney(shares.reduce((sum, share) => sum + Number(share.subtotal || 0) - Number(share.discount || 0), 0));
          if (amount > shareServiceValue + 0.005) throw new Error("credit_note_exceeds_service_value");
          const requestedMethod = body.allocationMethod === "manual" || body.allocationMethod === "proportional" || body.allocationMethod === "original_share"
            ? body.allocationMethod
            : (Array.isArray(body.passengerAllocations) && body.passengerAllocations.length ? "manual" : "proportional");
          const resolved = resolveShareCreditAllocations(shares, amount, requestedMethod, body.passengerAllocations);
          allocationMethod = resolved.method;
          passengerAllocations = resolved.allocations as unknown as Array<Record<string, unknown>>;
          applyShareCreditAllocations(shares, resolved.allocations);
          const parent = parentFromShares(shares);
          invoice.subtotal = parent.subtotal;
          invoice.discount = parent.discount;
          invoice.tax = parent.tax;
          invoice.totalAmount = parent.totalAmount;
          invoice.paidAmount = parent.paidAmount;
          invoice.outstandingAmount = parent.outstandingAmount;
          invoice.paymentStatus = parent.paymentStatus;
          invoice.passengerShares = shares as never;
          nextInvoice = parent as unknown as ReturnType<typeof calcInvoiceAmounts>;
        } else {
          if (amount > roundMoney(invoice.outstandingAmount) + 0.005) throw new Error("credit_note_exceeds_outstanding");
          nextInvoice = calcInvoiceAmounts({
            subtotal: Number(invoice.subtotal || 0),
            discount: roundMoney(Number(invoice.discount || 0) + amount),
            tax: Number(invoice.tax || 0),
            paidAmount: Number(invoice.paidAmount || 0),
          });
          invoice.discount = nextInvoice.discount;
          invoice.totalAmount = nextInvoice.totalAmount;
          invoice.outstandingAmount = nextInvoice.outstandingAmount;
          invoice.paymentStatus = nextInvoice.paymentStatus;
        }
        if (revenueTreatment === "deferred_revenue") {
          deferredRevenueReduction = Math.min(amount, Number(invoice.deferredRevenueAmount || 0));
          invoice.deferredRevenueAmount = roundMoney(Math.max(0, Number(invoice.deferredRevenueAmount || 0) - deferredRevenueReduction));
        }
        await invoice.save(txSession ? { session: txSession } : undefined);
        if (nextInvoice && nextInvoice.outstandingAmount > 0.005) {
          await reverseCommissionAccrualsForInvoice({
            invoiceId: String(invoice._id),
            reason: `Customer credit note ${noteNo} made the invoice unsettled`,
            actorId: session.id,
            actorName: session.name,
            session: txSession,
          });
        } else {
          commissionSyncInvoiceId = String(invoice._id);
        }
      } else {
        vendorBill = await VendorBill.findOne({ _id: String(body.vendorBillId), isVoided: false })
          .session(txSession || null) as unknown as CreditBillDoc;
        if (!vendorBill) throw new Error("bill_not_found");
        if (amount > roundMoney(vendorBill.outstandingAmount) + 0.005) throw new Error("credit_note_exceeds_outstanding");
        const groupCost = await TravelGroupCost.findOne({ vendorBillId: vendorBill._id }).session(txSession || null) as unknown as GroupCostDoc | null;
        if (groupCost) {
          const requestedMethod = body.allocationMethod === "manual" || body.allocationMethod === "proportional" || body.allocationMethod === "equal" || body.allocationMethod === "original_share"
            ? body.allocationMethod
            : (Array.isArray(body.vendorAllocations) && body.vendorAllocations.length ? "manual" : "proportional");
          const resolved = resolveGroupCreditAllocations(groupCost.allocations || [], amount, requestedMethod, body.vendorAllocations || body.passengerAllocations);
          allocationMethod = resolved.method;
          vendorAllocations = resolved.allocations as unknown as Array<Record<string, unknown>>;
          applyGroupCreditAllocations(groupCost.allocations || [], resolved.allocations);
          groupCost.totalCost = roundMoney(Number(groupCost.totalCost || 0) - amount);
          if (groupCost.totalCost < -0.005) throw new Error("vendor_credit_exceeds_group_cost");
          groupId = groupCost.groupId;
          await groupCost.save(txSession ? { session: txSession } : undefined);
        }
        nextBill = calcBillStatus(roundMoney(Number(vendorBill.totalCost || 0) - amount), Number(vendorBill.paidAmount || 0));
        vendorBill.totalCost = nextBill.totalCost;
        vendorBill.outstandingAmount = nextBill.outstandingAmount;
        vendorBill.status = nextBill.status;
        await vendorBill.save(txSession ? { session: txSession } : undefined);
      }

      const [created] = await TravelCreditNote.create(
        [
          {
            creditNoteNo: noteNo,
            creditType,
            invoiceId: invoice?._id,
            vendorBillId: vendorBill?._id,
            passengerId: invoice?.passengerId || vendorBill?.passengerId || body.passengerId || undefined,
            agentId: invoice?.agentId || undefined,
            vendorId: vendorBill?.vendorId || undefined,
            amount,
            reason: String(body.reason || "").trim(),
            allocationMethod,
            passengerAllocations,
            vendorAllocations,
            groupId: groupId || undefined,
            revenueTreatment,
            deferredRevenueReduction,
            issueDate,
            approvalStatus: "approved",
            approvedBy: session.id,
            approvedAt: new Date(),
            idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
            createdBy: session.id,
          },
        ],
        txSession ? { session: txSession } : undefined,
      );

      if (creditType === "customer" && invoice) {
        const ledgerEntries = isShared && passengerAllocations.length
          ? passengerAllocations.map((allocation) => ({
              agentId: invoice?.agentId || undefined,
              clientType: invoice?.clientType,
              passengerId: allocation.passengerId,
              invoiceId: invoice?._id,
              entryType: "adjustment",
              debit: 0,
              credit: Number(allocation.amount || 0),
              referenceNo: noteNo,
              note: `Credit note ${noteNo}: ${String(body.reason || "").trim()} (${String(allocation.passengerName || "passenger share")})`,
              entryDate: issueDate,
              idempotencyKey: `credit-note-ledger:${String(created._id)}:${String(allocation.shareId)}`,
              createdBy: session.id,
            }))
          : [{
              agentId: invoice.agentId || undefined,
              clientType: invoice.clientType,
              passengerId: invoice.passengerId,
              invoiceId: invoice._id,
              entryType: "adjustment",
              debit: 0,
              credit: amount,
              referenceNo: noteNo,
              note: `Credit note: ${String(body.reason || "").trim()}`,
              entryDate: issueDate,
              idempotencyKey: `credit-note-ledger:${String(created._id)}`,
              createdBy: session.id,
            }];
        await AgentLedgerEntry.create(ledgerEntries, txSession ? { session: txSession, ordered: true } : undefined);
        await postTravelJournal({
          postingKey: `travel_credit_note:${String(created._id)}:issue`,
          action: "credit_note",
          sourceType: "TravelInvoice",
          sourceId: String(invoice._id),
          sourceNo: noteNo,
          entryDate: issueDate,
          memo: `Customer credit note ${noteNo} for invoice ${invoice.invoiceNo}`,
          lines: revenueTreatment === "deferred_revenue"
            ? [
                { role: "deferredRevenue", debit: amount, memo: `Credit note ${noteNo} reduces deferred revenue` },
                { role: "receivable", credit: amount, memo: `Credit note ${noteNo} reduces receivable` },
              ]
            : [
                { role: "discount", debit: amount, memo: `Credit note ${noteNo}` },
                { role: "receivable", credit: amount, memo: `Credit note ${noteNo} reduces receivable` },
              ],
          meta: {
            creditNoteId: String(created._id),
            creditNoteNo: noteNo,
            invoiceId: String(invoice._id),
            invoiceNo: invoice.invoiceNo,
            amount,
            reason: String(body.reason || "").trim(),
            allocationMethod,
            passengerAllocations,
            revenueTreatment,
            deferredRevenueReduction,
          },
          actorId: session.id,
          actorName: session.name,
          session: txSession,
          optional: false,
        });
      } else if (creditType === "vendor" && vendorBill) {
        await postTravelJournal({
          postingKey: `travel_vendor_credit:${String(created._id)}:issue`,
          action: "credit_note",
          sourceType: "VendorBill",
          sourceId: String(vendorBill._id),
          sourceNo: noteNo,
          entryDate: issueDate,
          memo: `Vendor credit note ${noteNo} for bill ${vendorBill.billNo}`,
          lines: [
            { role: "payable", debit: amount, memo: `Vendor credit note ${noteNo}` },
            { role: "directCost", credit: amount, memo: `Vendor credit note ${noteNo} reduces cost` },
          ],
          meta: {
            creditNoteId: String(created._id),
            creditNoteNo: noteNo,
            vendorBillId: String(vendorBill._id),
            billNo: vendorBill.billNo,
            amount,
            reason: String(body.reason || "").trim(),
            allocationMethod,
            vendorAllocations,
            groupId: groupId ? String(groupId) : null,
          },
          actorId: session.id,
          actorName: session.name,
          session: txSession,
          optional: false,
        });
      }

      await recordTravelAudit({
        module: "credit_notes",
        entityType: "TravelCreditNote",
        entityId: String(created._id),
        action: "issue",
        summary: `Issued ${creditType} credit note ${noteNo} for ${amount} BDT`,
        meta: {
          creditType,
          invoiceId: invoice ? String(invoice._id) : null,
          invoiceNo: invoice?.invoiceNo || null,
          vendorBillId: vendorBill ? String(vendorBill._id) : null,
          vendorBillNo: vendorBill?.billNo || null,
          amount,
          reason: String(body.reason || "").trim(),
          allocationMethod,
          passengerAllocations,
          vendorAllocations,
          groupId: groupId ? String(groupId) : null,
          revenueTreatment,
          deferredRevenueReduction,
        },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });

      return {
        creditNote: created.toObject(),
        invoice: invoice && nextInvoice ? { _id: invoice._id, invoiceNo: invoice.invoiceNo, ...nextInvoice } : null,
        vendorBill: vendorBill && nextBill ? { _id: vendorBill._id, billNo: vendorBill.billNo, ...nextBill } : null,
      };
    });
    if (commissionSyncInvoiceId) {
      try {
        await syncCommissionsForInvoice(commissionSyncInvoiceId);
      } catch (syncErr) {
        console.error("credit note commission sync failed", syncErr);
      }
    }
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (err: unknown) {
    if (body.idempotencyKey && (err as { code?: number })?.code === 11000) {
      const winner = await TravelCreditNote.findOne({ idempotencyKey: String(body.idempotencyKey) }).lean();
      if (winner) return NextResponse.json({ data: { creditNote: winner }, deduplicated: true });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : "failed" }, { status: 400 });
  }
}
