import mongoose, { type ClientSession } from "mongoose";
import { runInTransaction } from "@/lib/db";
import {
  getJournalByPostingKey,
  postTravelJournal,
  reverseTravelJournal,
} from "@/lib/travel/accounting";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { normalizeTravelPaymentMethod } from "@/lib/travel/payment-methods";
import {
  paymentAccountSnapshot,
  paymentErrorMessage,
  postAccountMovement,
  resolvePaymentAccount,
} from "@/lib/travel/payment-accounts";
import {
  AIR_TICKET_STATUS_VALUES,
  buildRouteLabel,
  type AirTicketBillingMode,
  type AirTicketStatus,
  type AirTicketTripType,
} from "@/lib/travel/air-ticket-constants";
import { AirTicket, AirTicketTransaction } from "@/models/air-tickets";
import { Passenger, TravelAgent, TravelInvoice, TravelVendor } from "@/models/travel";

const ERROR_MESSAGES: Record<string, string> = {
  ticket_not_found: "Air ticket record was not found.",
  passenger_not_found: "Selected passenger was not found.",
  vendor_not_found: "Selected vendor / consolidator was not found.",
  agent_not_found: "Selected sub-agent was not found.",
  invoice_not_found: "Linked package invoice was not found.",
  invalid_flight_date: "Enter a valid flight date.",
  invalid_ticket_fields: "Departure airport, destination airport, airline, flight number, PNR, and valid prices are required.",
  invalid_amount: "Enter an amount greater than zero.",
  invalid_status: "Select a valid ticket status.",
  payment_exceeds_customer_due: "Payment amount exceeds the current customer due balance.",
  payment_exceeds_vendor_payable: "Settlement amount exceeds the current vendor payable balance.",
  refund_exceeds_customer_paid: "Refund amount exceeds net customer paid amount.",
  refund_exceeds_vendor_paid: "Vendor refund recovery exceeds net vendor paid amount.",
  ticket_inactive_for_payment: "Cancelled or refunded tickets cannot receive new payments.",
  package_included_customer_billed_on_invoice:
    "This ticket is included in a linked package invoice. Collect customer payments on the package invoice instead.",
  cannot_delete_ticket_with_transactions: "Tickets with recorded financial transactions cannot be deleted; cancel or refund instead.",
};

export function airTicketErrorMessage(code: string) {
  return ERROR_MESSAGES[code] || paymentErrorMessage(code);
}

function toPaisa(value: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function fromPaisa(paisa: number): number {
  return Math.round(paisa) / 100;
}

function calcPaymentStatus(
  totalPaisa: number,
  paidPaisa: number,
  refundedPaisa: number,
  ticketStatus: AirTicketStatus,
): "unpaid" | "partial" | "paid" | "refunded" {
  if (ticketStatus === "refunded" || (refundedPaisa > 0 && refundedPaisa >= paidPaisa)) {
    return "refunded";
  }
  if (totalPaisa <= 0 || paidPaisa >= totalPaisa) return "paid";
  if (paidPaisa > 0) return "partial";
  return "unpaid";
}

/**
 * Deterministically recomputes customer receivable, vendor payable, and gross profit
 * in integer paisa from the AirTicket pricing fields and all active AirTicketTransaction rows.
 */
export async function recomputeAirTicketBalances(ticketId: unknown, session?: ClientSession) {
  const ticket = await AirTicket.findById(ticketId).session(session || null);
  if (!ticket) throw new Error("ticket_not_found");

  const txs = (await AirTicketTransaction.find({ ticketId: ticket._id, isReversed: false })
    .session(session || null)
    .sort({ txDate: 1, createdAt: 1, _id: 1 })
    .lean()) as Array<{
    side: "customer" | "vendor";
    txType: "payment" | "refund" | "charge_adjustment" | "discount_adjustment";
    amount: number;
  }>;

  let custChargeAdj = 0;
  let custDiscountAdj = 0;
  let custPaid = 0;
  let custRefunded = 0;
  let vndChargeAdj = 0;
  let vndPaid = 0;
  let vndRefunded = 0;

  for (const tx of txs) {
    const p = toPaisa(tx.amount || 0);
    if (tx.side === "customer") {
      if (tx.txType === "payment") custPaid += p;
      else if (tx.txType === "refund") custRefunded += p;
      else if (tx.txType === "charge_adjustment") custChargeAdj += p;
      else if (tx.txType === "discount_adjustment") custDiscountAdj += p;
    } else if (tx.side === "vendor") {
      if (tx.txType === "payment") vndPaid += p;
      else if (tx.txType === "refund") vndRefunded += p;
      else if (tx.txType === "charge_adjustment") vndChargeAdj += p;
    }
  }

  const billingMode: AirTicketBillingMode =
    String(ticket.billingMode || "standalone") === "package_included" ? "package_included" : "standalone";
  const isPkgIncluded = billingMode === "package_included";

  const custTotal = isPkgIncluded
    ? 0
    : Math.max(
        0,
        toPaisa(ticket.salePrice) +
          toPaisa(ticket.serviceCharge) +
          toPaisa(ticket.additionalCharges) +
          custChargeAdj -
          toPaisa(ticket.discount) -
          custDiscountAdj,
      );
  const vndTotal = Math.max(
    0,
    toPaisa(ticket.vendorPurchasePrice) + toPaisa(ticket.vendorCharges) + vndChargeAdj,
  );

  const status = String(ticket.status || "booked") as AirTicketStatus;
  const isClosedLifecycle = status === "cancelled" || status === "refunded";

  const custDue = isPkgIncluded || isClosedLifecycle ? 0 : Math.max(0, custTotal - custPaid);
  const vndDue = isClosedLifecycle ? 0 : Math.max(0, vndTotal - vndPaid);

  const grossProfit = isPkgIncluded
    ? 0
    : isClosedLifecycle
      ? fromPaisa(custPaid - custRefunded - (vndPaid - vndRefunded))
      : fromPaisa(custTotal - vndTotal);

  ticket.billingMode = billingMode;
  ticket.customerTotalAmount = fromPaisa(custTotal);
  ticket.customerPaidAmount = isPkgIncluded ? 0 : fromPaisa(custPaid);
  ticket.customerRefundedAmount = isPkgIncluded ? 0 : fromPaisa(custRefunded);
  ticket.customerDueAmount = fromPaisa(custDue);
  ticket.customerPaymentStatus = isPkgIncluded
    ? "paid"
    : calcPaymentStatus(custTotal, custPaid, custRefunded, status);

  ticket.vendorTotalPayable = fromPaisa(vndTotal);
  ticket.vendorPaidAmount = fromPaisa(vndPaid);
  ticket.vendorRefundedAmount = fromPaisa(vndRefunded);
  ticket.vendorDueAmount = fromPaisa(vndDue);
  ticket.vendorPaymentStatus = calcPaymentStatus(vndTotal, vndPaid, vndRefunded, status);

  ticket.grossProfit = grossProfit;

  await ticket.save(session ? { session } : undefined);
  return ticket.toObject();
}

export type AirTicketCreateInput = {
  passengerId: string;
  agentId?: string;
  clientType?: "direct" | "walk_in" | "agent";
  departureAirport: string;
  destinationAirport: string;
  route?: string;
  tripType?: AirTicketTripType;
  sectorNote?: string;
  airline: string;
  flightNumber: string;
  flightDate: string;
  departureTime?: string;
  arrivalTime?: string;
  terminal?: string;
  travelClass?: string;
  pnr: string;
  gdsPnr?: string;
  airlinesPnr?: string;
  issuedBy?: string;
  ticketNumber?: string;
  flightSegmentId?: string;
  billingMode?: AirTicketBillingMode;
  linkedInvoiceId?: string;
  vendorId: string;
  salePrice: number;
  serviceCharge?: number;
  additionalCharges?: number;
  discount?: number;
  vendorPurchasePrice: number;
  vendorCharges?: number;
  status?: AirTicketStatus;
  notes?: string;
  reissuedFromTicketId?: string;
  idempotencyKey?: string;
  initialCustomerPayment?: {
    amount: number;
    method?: string;
    bankAccountId?: string;
    transactionRef?: string;
    txDate?: string;
    note?: string;
    idempotencyKey?: string;
  };
  initialVendorPayment?: {
    amount: number;
    method?: string;
    bankAccountId?: string;
    transactionRef?: string;
    txDate?: string;
    note?: string;
    idempotencyKey?: string;
  };
  actorId: string;
  actorName: string;
};

function parseValidDateStrict(raw: string): Date {
  const s = String(raw || "").trim();
  const d = new Date(s);
  if (!s || Number.isNaN(d.getTime())) throw new Error("invalid_flight_date");
  return d;
}

let collectionsReady: Promise<void> | null = null;
async function ensureAirTicketCollections() {
  if (!collectionsReady) {
    collectionsReady = Promise.all([
      AirTicket.createCollection().catch(() => {}),
      AirTicketTransaction.createCollection().catch(() => {}),
      AirTicket.init().catch(() => {}),
      AirTicketTransaction.init().catch(() => {}),
    ]).then(() => undefined);
  }
  await collectionsReady;
}

export async function createAirTicket(input: AirTicketCreateInput) {
  await ensureTravelDefaults();
  await ensureAirTicketCollections();

  if (input.idempotencyKey) {
    const existing = await AirTicket.findOne({ idempotencyKey: input.idempotencyKey, isDeleted: false }).lean();
    if (existing) return { data: existing, deduplicated: true };
  }

  const depAirport = String(input.departureAirport || "").trim().toUpperCase();
  const dstAirport = String(input.destinationAirport || "").trim().toUpperCase();
  const airline = String(input.airline || "").trim();
  const flightNumber = String(input.flightNumber || "").trim().toUpperCase();
  const gdsPnr = String(input.gdsPnr || "").trim().toUpperCase();
  const airlinesPnr = String(input.airlinesPnr || "").trim().toUpperCase();
  const pnr = String(input.pnr || airlinesPnr || gdsPnr || "").trim().toUpperCase();
  const issuedBy = String(input.issuedBy || "").trim();
  const flightDate = parseValidDateStrict(input.flightDate);

  const billingMode: AirTicketBillingMode =
    input.billingMode === "package_included" ? "package_included" : "standalone";
  const isPkgIncluded = billingMode === "package_included";

  const salePrice = isPkgIncluded ? 0 : roundMoney(input.salePrice || 0);
  const serviceCharge = isPkgIncluded ? 0 : roundMoney(input.serviceCharge || 0);
  const additionalCharges = isPkgIncluded ? 0 : roundMoney(input.additionalCharges || 0);
  const discount = isPkgIncluded ? 0 : roundMoney(input.discount || 0);
  const vendorPurchasePrice = roundMoney(input.vendorPurchasePrice);
  const vendorCharges = roundMoney(input.vendorCharges || 0);

  let linkedInvoiceId: unknown = null;
  let linkedInvoiceNo = "";
  if (input.linkedInvoiceId) {
    if (!mongoose.isValidObjectId(input.linkedInvoiceId)) throw new Error("invoice_not_found");
    const inv = (await TravelInvoice.findOne({ _id: input.linkedInvoiceId, isVoided: false })
      .select("invoiceNo")
      .lean()) as { _id: unknown; invoiceNo?: string } | null;
    if (!inv) throw new Error("invoice_not_found");
    linkedInvoiceId = inv._id;
    linkedInvoiceNo = String(inv.invoiceNo || "");
  }

  if (
    !input.passengerId ||
    !mongoose.isValidObjectId(input.passengerId) ||
    !input.vendorId ||
    !mongoose.isValidObjectId(input.vendorId) ||
    !depAirport ||
    !dstAirport ||
    !airline ||
    !flightNumber ||
    !pnr ||
    salePrice < 0 ||
    vendorPurchasePrice < 0
  ) {
    throw new Error("invalid_ticket_fields");
  }

  const status: AirTicketStatus = AIR_TICKET_STATUS_VALUES.includes(input.status || "booked")
    ? (input.status as AirTicketStatus)
    : "booked";

  const [passenger, vendor] = await Promise.all([
    Passenger.findOne({ _id: input.passengerId, isDeleted: false }).lean() as Promise<{
      _id: unknown;
      fullName: string;
      passportNumber: string;
      mobile?: string;
      nationality?: string;
      paxCode?: string;
      clientType?: "direct" | "walk_in" | "agent";
      agentId?: unknown;
    } | null>,
    TravelVendor.findOne({ _id: input.vendorId, isDeleted: false }).lean() as Promise<{
      _id: unknown;
      name: string;
    } | null>,
  ]);
  if (!passenger) throw new Error("passenger_not_found");
  if (!vendor) throw new Error("vendor_not_found");

  const resolvedAgentId =
    input.agentId && mongoose.isValidObjectId(input.agentId)
      ? input.agentId
      : passenger.agentId
        ? String(passenger.agentId)
        : null;
  let agentName = passenger.clientType === "walk_in" ? "Direct Walk-in" : "Direct Client";
  let clientType: "direct" | "walk_in" | "agent" = input.clientType || passenger.clientType || "direct";
  if (resolvedAgentId) {
    const agent = (await TravelAgent.findOne({ _id: resolvedAgentId, isDeleted: false })
      .select("name")
      .lean()) as { _id: unknown; name: string } | null;
    if (!agent) throw new Error("agent_not_found");
    agentName = agent.name;
    clientType = "agent";
  }

  try {
    const createdTicket = await runInTransaction(async (session?: ClientSession) => {
      const ticketCode = await nextTravelCode("travel_air_ticket_no", "SHU-TKT", session);
      const customerTotal = Math.max(0, roundMoney(salePrice + serviceCharge + additionalCharges - discount));
      const vendorTotal = roundMoney(vendorPurchasePrice + vendorCharges);
      const now = new Date();

      const [doc] = await AirTicket.create(
        [
          {
            ticketCode,
            passengerId: passenger._id,
            passengerName: passenger.fullName,
            passportNumber: passenger.passportNumber,
            contactNumber: passenger.mobile || "",
            nationality: passenger.nationality || "Bangladeshi",
            paxCode: passenger.paxCode || "",
            clientType,
            agentId: resolvedAgentId || null,
            agentName,
            departureAirport: depAirport,
            destinationAirport: dstAirport,
            route: buildRouteLabel(depAirport, dstAirport, input.route),
            tripType: input.tripType || "one_way",
            sectorNote: String(input.sectorNote || "Direct").trim(),
            airline,
            flightNumber,
            flightDate,
            departureTime: String(input.departureTime || "").trim(),
            arrivalTime: String(input.arrivalTime || "").trim(),
            terminal: String(input.terminal || "").trim(),
            travelClass: String(input.travelClass || "Economy").trim(),
            pnr,
            gdsPnr,
            airlinesPnr: airlinesPnr || pnr,
            issuedBy: issuedBy || vendor.name,
            ticketNumber: String(input.ticketNumber || "").trim(),
            flightSegmentId:
              input.flightSegmentId && mongoose.isValidObjectId(input.flightSegmentId)
                ? input.flightSegmentId
                : null,
            vendorId: vendor._id,
            vendorName: vendor.name,
            billingMode,
            linkedInvoiceId,
            linkedInvoiceNo,
            salePrice,
            serviceCharge,
            additionalCharges,
            discount,
            customerTotalAmount: customerTotal,
            customerPaidAmount: 0,
            customerRefundedAmount: 0,
            customerDueAmount: isPkgIncluded || status === "cancelled" || status === "refunded" ? 0 : customerTotal,
            customerPaymentStatus: isPkgIncluded || customerTotal <= 0 ? "paid" : "unpaid",
            vendorPurchasePrice,
            vendorCharges,
            vendorTotalPayable: vendorTotal,
            vendorPaidAmount: 0,
            vendorRefundedAmount: 0,
            vendorDueAmount: status === "cancelled" || status === "refunded" ? 0 : vendorTotal,
            vendorPaymentStatus: vendorTotal <= 0 ? "paid" : "unpaid",
            grossProfit: isPkgIncluded ? 0 : roundMoney(customerTotal - vendorTotal),
            status,
            confirmedAt: status === "confirmed" || status === "issued" || status === "re_issued" ? now : null,
            issuedAt: status === "issued" || status === "re_issued" ? now : null,
            reissuedFromTicketId:
              input.reissuedFromTicketId && mongoose.isValidObjectId(input.reissuedFromTicketId)
                ? input.reissuedFromTicketId
                : null,
            notes: String(input.notes || "").trim(),
            history: [
              {
                action: "create",
                summary: `Created ticket ${ticketCode} (${depAirport} -> ${dstAirport}, PNR ${pnr}) with status ${status}`,
                changedBy: input.actorId,
                changedByName: input.actorName,
                changedAt: now,
                meta: { pnr, ticketNumber: input.ticketNumber || "", status, salePrice: customerTotal, vendorPurchasePrice: vendorTotal },
              },
            ],
            idempotencyKey: input.idempotencyKey || undefined,
            createdBy: input.actorId,
            updatedBy: input.actorId,
          },
        ],
        session ? { session } : undefined,
      );

      if (!isPkgIncluded && input.initialCustomerPayment && roundMoney(input.initialCustomerPayment.amount) > 0) {
        await postTicketTransactionInternal({
          ticketId: String(doc._id),
          side: "customer",
          txType: "payment",
          amount: input.initialCustomerPayment.amount,
          method: input.initialCustomerPayment.method || "cash",
          bankAccountId: input.initialCustomerPayment.bankAccountId,
          transactionRef: input.initialCustomerPayment.transactionRef,
          txDate: input.initialCustomerPayment.txDate,
          note: input.initialCustomerPayment.note || `Initial customer payment on ${ticketCode}`,
          idempotencyKey: input.initialCustomerPayment.idempotencyKey || `init-cust-${String(doc._id)}`,
          actorId: input.actorId,
          actorName: input.actorName,
          session,
        });
      }

      if (input.initialVendorPayment && roundMoney(input.initialVendorPayment.amount) > 0) {
        await postTicketTransactionInternal({
          ticketId: String(doc._id),
          side: "vendor",
          txType: "payment",
          amount: input.initialVendorPayment.amount,
          method: input.initialVendorPayment.method || "cash",
          bankAccountId: input.initialVendorPayment.bankAccountId,
          transactionRef: input.initialVendorPayment.transactionRef,
          txDate: input.initialVendorPayment.txDate,
          note: input.initialVendorPayment.note || `Initial vendor settlement on ${ticketCode}`,
          idempotencyKey: input.initialVendorPayment.idempotencyKey || `init-vnd-${String(doc._id)}`,
          actorId: input.actorId,
          actorName: input.actorName,
          session,
        });
      }

      const finalDoc = await recomputeAirTicketBalances(doc._id, session);

      if (status !== "cancelled" && status !== "refunded") {
        if (!isPkgIncluded && finalDoc.customerTotalAmount > 0) {
          await postTravelJournal({
            postingKey: `air_ticket:${String(doc._id)}:sale`,
            action: "issue",
            sourceType: "AirTicket",
            sourceId: String(doc._id),
            sourceNo: ticketCode,
            entryDate: now,
            memo: `Air ticket sale ${ticketCode} (${passenger.fullName}, ${depAirport}->${dstAirport})`,
            lines: [
              { role: "receivable", debit: finalDoc.customerTotalAmount, memo: `Ticket receivable ${ticketCode}` },
              { role: "ticketRevenue", credit: finalDoc.customerTotalAmount, memo: `Ticket revenue ${ticketCode}` },
            ],
            actorId: input.actorId,
            actorName: input.actorName,
            session,
            optional: true,
          });
        }
        if (finalDoc.vendorTotalPayable > 0) {
          await postTravelJournal({
            postingKey: `air_ticket:${String(doc._id)}:cost`,
            action: "vendor_cost",
            sourceType: "AirTicket",
            sourceId: String(doc._id),
            sourceNo: ticketCode,
            entryDate: now,
            memo: `Air ticket vendor cost ${ticketCode} (${vendor.name})`,
            lines: [
              { role: "directCost", debit: finalDoc.vendorTotalPayable, memo: `Ticket cost ${ticketCode}` },
              { role: "payable", credit: finalDoc.vendorTotalPayable, memo: `Ticket vendor payable ${ticketCode}` },
            ],
            actorId: input.actorId,
            actorName: input.actorName,
            session,
            optional: true,
          });
        }
      }

      await recordTravelAudit({
        module: "air_tickets",
        entityType: "AirTicket",
        entityId: String(doc._id),
        action: "create",
        summary: `Issued/Created air ticket ${ticketCode} for ${passenger.fullName} (${depAirport} -> ${dstAirport})`,
        meta: { ticketCode, pnr, airline, customerTotalAmount: finalDoc.customerTotalAmount, vendorTotalPayable: finalDoc.vendorTotalPayable },
        actorId: input.actorId,
        actorName: input.actorName,
        session,
      });

      return finalDoc;
    });

    return { data: createdTicket, deduplicated: false };
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000 && input.idempotencyKey) {
      const winner = await AirTicket.findOne({ idempotencyKey: input.idempotencyKey, isDeleted: false }).lean();
      if (winner) return { data: winner, deduplicated: true };
    }
    throw err;
  }
}

export async function bulkCreateAirTickets(input: {
  items: AirTicketCreateInput[];
  actorId: string;
  actorName: string;
}) {
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error("invalid_ticket_fields");
  }
  const created: unknown[] = [];
  for (const item of input.items) {
    const res = await createAirTicket({
      ...item,
      actorId: input.actorId,
      actorName: input.actorName,
    });
    created.push(res.data);
  }
  return created;
}

export type AirTicketUpdateInput = {
  ticketId: string;
  departureAirport?: string;
  destinationAirport?: string;
  route?: string;
  tripType?: AirTicketTripType;
  sectorNote?: string;
  airline?: string;
  flightNumber?: string;
  flightDate?: string;
  departureTime?: string;
  arrivalTime?: string;
  terminal?: string;
  travelClass?: string;
  pnr?: string;
  gdsPnr?: string;
  airlinesPnr?: string;
  issuedBy?: string;
  ticketNumber?: string;
  billingMode?: AirTicketBillingMode;
  linkedInvoiceId?: string | null;
  vendorId?: string;
  agentId?: string | null;
  salePrice?: number;
  serviceCharge?: number;
  additionalCharges?: number;
  discount?: number;
  vendorPurchasePrice?: number;
  vendorCharges?: number;
  status?: AirTicketStatus;
  cancellationReason?: string;
  notes?: string;
  actorId: string;
  actorName: string;
};

export async function updateAirTicket(input: AirTicketUpdateInput) {
  await ensureTravelDefaults();
  await ensureAirTicketCollections();
  if (!mongoose.isValidObjectId(input.ticketId)) throw new Error("ticket_not_found");

  return runInTransaction(async (session?: ClientSession) => {
    const ticket = await AirTicket.findOne({ _id: input.ticketId, isDeleted: false }).session(session || null);
    if (!ticket) throw new Error("ticket_not_found");

    const prevStatus = String(ticket.status);
    const prevPnr = String(ticket.pnr);
    const prevTicketNo = String(ticket.ticketNumber || "");
    const prevFlightDate = ticket.flightDate ? new Date(ticket.flightDate).toISOString().slice(0, 10) : "";

    if (input.departureAirport !== undefined) ticket.departureAirport = String(input.departureAirport).trim().toUpperCase();
    if (input.destinationAirport !== undefined) ticket.destinationAirport = String(input.destinationAirport).trim().toUpperCase();
    if (input.departureAirport !== undefined || input.destinationAirport !== undefined || input.route !== undefined) {
      ticket.route = buildRouteLabel(ticket.departureAirport, ticket.destinationAirport, input.route);
    }
    if (input.tripType !== undefined) ticket.tripType = input.tripType;
    if (input.sectorNote !== undefined) ticket.sectorNote = String(input.sectorNote).trim();
    if (input.airline !== undefined) ticket.airline = String(input.airline).trim();
    if (input.flightNumber !== undefined) ticket.flightNumber = String(input.flightNumber).trim().toUpperCase();
    if (input.flightDate !== undefined) ticket.flightDate = parseValidDateStrict(input.flightDate);
    if (input.departureTime !== undefined) ticket.departureTime = String(input.departureTime).trim();
    if (input.arrivalTime !== undefined) ticket.arrivalTime = String(input.arrivalTime).trim();
    if (input.terminal !== undefined) ticket.terminal = String(input.terminal).trim();
    if (input.travelClass !== undefined) ticket.travelClass = String(input.travelClass).trim();
    if (input.gdsPnr !== undefined) ticket.gdsPnr = String(input.gdsPnr).trim().toUpperCase();
    if (input.airlinesPnr !== undefined) ticket.airlinesPnr = String(input.airlinesPnr).trim().toUpperCase();
    if (input.issuedBy !== undefined) ticket.issuedBy = String(input.issuedBy).trim();
    if (input.pnr !== undefined) {
      ticket.pnr = String(input.pnr).trim().toUpperCase();
      if (input.airlinesPnr === undefined) ticket.airlinesPnr = ticket.pnr;
    }
    if (input.ticketNumber !== undefined) ticket.ticketNumber = String(input.ticketNumber).trim();
    if (input.notes !== undefined) ticket.notes = String(input.notes).trim();
    if (input.cancellationReason !== undefined) ticket.cancellationReason = String(input.cancellationReason).trim();

    if (input.vendorId !== undefined) {
      if (!mongoose.isValidObjectId(input.vendorId)) throw new Error("vendor_not_found");
      const vnd = (await TravelVendor.findOne({ _id: input.vendorId, isDeleted: false })
        .session(session || null)
        .select("name")
        .lean()) as { _id: unknown; name: string } | null;
      if (!vnd) throw new Error("vendor_not_found");
      ticket.vendorId = vnd._id;
      ticket.vendorName = vnd.name;
    }

    if (input.agentId !== undefined) {
      if (!input.agentId) {
        ticket.agentId = null;
        ticket.clientType = "direct";
        ticket.agentName = "Direct Client";
      } else {
        if (!mongoose.isValidObjectId(input.agentId)) throw new Error("agent_not_found");
        const ag = (await TravelAgent.findOne({ _id: input.agentId, isDeleted: false })
          .session(session || null)
          .select("name")
          .lean()) as { _id: unknown; name: string } | null;
        if (!ag) throw new Error("agent_not_found");
        ticket.agentId = ag._id;
        ticket.clientType = "agent";
        ticket.agentName = ag.name;
      }
    }

    if (input.salePrice !== undefined) ticket.salePrice = Math.max(0, roundMoney(input.salePrice));
    if (input.serviceCharge !== undefined) ticket.serviceCharge = Math.max(0, roundMoney(input.serviceCharge));
    if (input.additionalCharges !== undefined) ticket.additionalCharges = Math.max(0, roundMoney(input.additionalCharges));
    if (input.discount !== undefined) ticket.discount = Math.max(0, roundMoney(input.discount));
    if (input.vendorPurchasePrice !== undefined) ticket.vendorPurchasePrice = Math.max(0, roundMoney(input.vendorPurchasePrice));
    if (input.vendorCharges !== undefined) ticket.vendorCharges = Math.max(0, roundMoney(input.vendorCharges));

    if (input.billingMode !== undefined) {
      ticket.billingMode = input.billingMode === "package_included" ? "package_included" : "standalone";
      if (ticket.billingMode === "package_included") {
        ticket.salePrice = 0;
        ticket.serviceCharge = 0;
        ticket.additionalCharges = 0;
        ticket.discount = 0;
      }
    }
    if (input.linkedInvoiceId !== undefined) {
      if (!input.linkedInvoiceId) {
        ticket.linkedInvoiceId = null;
        ticket.linkedInvoiceNo = "";
      } else {
        if (!mongoose.isValidObjectId(input.linkedInvoiceId)) throw new Error("invoice_not_found");
        const inv = (await TravelInvoice.findOne({ _id: input.linkedInvoiceId, isVoided: false })
          .session(session || null)
          .select("invoiceNo")
          .lean()) as { _id: unknown; invoiceNo?: string } | null;
        if (!inv) throw new Error("invoice_not_found");
        ticket.linkedInvoiceId = inv._id;
        ticket.linkedInvoiceNo = String(inv.invoiceNo || "");
      }
    }

    const now = new Date();
    if (input.status !== undefined) {
      if (!AIR_TICKET_STATUS_VALUES.includes(input.status)) throw new Error("invalid_status");
      ticket.status = input.status;
      if ((input.status === "confirmed" || input.status === "issued" || input.status === "re_issued") && !ticket.confirmedAt) {
        ticket.confirmedAt = now;
      }
      if ((input.status === "issued" || input.status === "re_issued") && !ticket.issuedAt) {
        ticket.issuedAt = now;
      }
      if (input.status === "cancelled" && !ticket.cancelledAt) {
        ticket.cancelledAt = now;
      }
      if (input.status === "refunded" && !ticket.refundedAt) {
        ticket.refundedAt = now;
      }
    }

    const changeParts: string[] = [];
    if (ticket.status !== prevStatus) changeParts.push(`status: ${prevStatus} -> ${ticket.status}`);
    if (ticket.pnr !== prevPnr) changeParts.push(`PNR: ${prevPnr} -> ${ticket.pnr}`);
    if (String(ticket.ticketNumber || "") !== prevTicketNo) {
      changeParts.push(`Ticket No: ${prevTicketNo || "none"} -> ${ticket.ticketNumber || "none"}`);
    }
    const nextFlightDate = ticket.flightDate ? new Date(ticket.flightDate).toISOString().slice(0, 10) : "";
    if (nextFlightDate !== prevFlightDate) changeParts.push(`Flight date: ${prevFlightDate} -> ${nextFlightDate}`);

    ticket.updatedBy = input.actorId;
    ticket.history.push({
      action: ticket.status === "re_issued" && prevStatus !== "re_issued" ? "re_issue" : "update",
      summary: changeParts.length ? `Updated ticket (${changeParts.join(", ")})` : "Updated ticket pricing/details",
      changedBy: input.actorId,
      changedByName: input.actorName,
      changedAt: now,
      meta: { prevStatus, nextStatus: ticket.status, prevPnr, prevTicketNo, prevFlightDate },
    });

    await ticket.save(session ? { session } : undefined);
    const updated = await recomputeAirTicketBalances(ticket._id, session);

    if ((ticket.status === "cancelled" || ticket.status === "refunded") && prevStatus !== "cancelled" && prevStatus !== "refunded") {
      const saleJe = await getJournalByPostingKey(`air_ticket:${String(ticket._id)}:sale`);
      if (saleJe) {
        await reverseTravelJournal({
          journal: saleJe,
          reason: `Air ticket ${ticket.ticketCode} marked ${ticket.status}`,
          actorId: input.actorId,
          actorName: input.actorName,
          session,
          optional: true,
        });
      }
      const costJe = await getJournalByPostingKey(`air_ticket:${String(ticket._id)}:cost`);
      if (costJe) {
        await reverseTravelJournal({
          journal: costJe,
          reason: `Air ticket ${ticket.ticketCode} marked ${ticket.status}`,
          actorId: input.actorId,
          actorName: input.actorName,
          session,
          optional: true,
        });
      }
    }

    await recordTravelAudit({
      module: "air_tickets",
      entityType: "AirTicket",
      entityId: String(ticket._id),
      action: "update",
      summary: `Updated air ticket ${ticket.ticketCode}: ${changeParts.join(", ") || "details/pricing"}`,
      meta: { prevStatus, nextStatus: ticket.status },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });

    return updated;
  });
}

async function postTicketTransactionInternal(input: {
  ticketId: string;
  side: "customer" | "vendor";
  txType: "payment" | "refund";
  amount: number;
  method: string;
  bankAccountId?: string;
  transactionRef?: string;
  txDate?: string;
  note?: string;
  postToWallet?: boolean;
  newStatus?: AirTicketStatus;
  idempotencyKey?: string;
  actorId: string;
  actorName: string;
  session?: ClientSession;
}) {
  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new Error("invalid_amount");

  if (input.idempotencyKey) {
    const existing = await AirTicketTransaction.findOne({ idempotencyKey: input.idempotencyKey })
      .session(input.session || null)
      .lean();
    if (existing) {
      const ticket = await AirTicket.findById(input.ticketId).session(input.session || null).lean();
      return { ticket, transaction: existing, deduplicated: true };
    }
  }

  if (input.txType === "payment") {
    const dueField = input.side === "customer" ? "customerDueAmount" : "vendorDueAmount";
    const guarded = await AirTicket.findOneAndUpdate(
      {
        _id: input.ticketId,
        isDeleted: false,
        status: { $nin: ["cancelled", "refunded"] },
        [dueField]: { $gte: roundMoney(amount - 0.005) },
      },
      { $set: { updatedBy: input.actorId } },
      { new: true, session: input.session },
    );
    if (!guarded) {
      const checkTicket = (await AirTicket.findOne({ _id: input.ticketId, isDeleted: false })
        .session(input.session || null)
        .lean()) as { status?: string; billingMode?: string } | null;
      if (!checkTicket) throw new Error("ticket_not_found");
      if (checkTicket.status === "cancelled" || checkTicket.status === "refunded") {
        throw new Error("ticket_inactive_for_payment");
      }
      if (String(checkTicket.billingMode || "standalone") === "package_included" && input.side === "customer") {
        throw new Error("package_included_customer_billed_on_invoice");
      }
      throw new Error(
        input.side === "customer" ? "payment_exceeds_customer_due" : "payment_exceeds_vendor_payable",
      );
    }
  } else {
    const ticketCheck = (await AirTicket.findOne({ _id: input.ticketId, isDeleted: false })
      .session(input.session || null)
      .lean()) as {
      customerPaidAmount?: number;
      customerRefundedAmount?: number;
      vendorPaidAmount?: number;
      vendorRefundedAmount?: number;
    } | null;
    if (!ticketCheck) throw new Error("ticket_not_found");

    if (input.side === "customer") {
      const maxRefund = roundMoney((ticketCheck.customerPaidAmount || 0) - (ticketCheck.customerRefundedAmount || 0));
      if (amount > maxRefund + 0.005) throw new Error("refund_exceeds_customer_paid");
    } else {
      const maxRefund = roundMoney((ticketCheck.vendorPaidAmount || 0) - (ticketCheck.vendorRefundedAmount || 0));
      if (amount > maxRefund + 0.005) throw new Error("refund_exceeds_vendor_paid");
    }
  }

  const ticketDoc = await AirTicket.findById(input.ticketId).session(input.session || null);
  if (!ticketDoc) throw new Error("ticket_not_found");
  if (String(ticketDoc.billingMode || "standalone") === "package_included" && input.side === "customer") {
    throw new Error("package_included_customer_billed_on_invoice");
  }

  const method = normalizeTravelPaymentMethod(input.method);
  const postToWallet = input.postToWallet !== false;
  let wallet = null;
  let bankAccountLabel = method === "cash" ? "Cash in Hand" : method.toUpperCase();

  if (postToWallet) {
    wallet = await resolvePaymentAccount({
      method,
      bankAccountId: method !== "cash" ? String(input.bankAccountId || "") : undefined,
      session: input.session,
    });
    if (method !== "cash") {
      const snap = paymentAccountSnapshot(wallet);
      bankAccountLabel = snap.bankAccount ? `${snap.bankName} (${snap.bankAccount})` : snap.bankName;
    } else {
      bankAccountLabel = "Cash in Hand";
    }
  }

  const prefix =
    input.txType === "refund"
      ? "SHU-TKR"
      : input.side === "vendor"
        ? "SHU-TKV"
        : "SHU-TKC";
  const txNo = await nextTravelCode("travel_air_ticket_tx_no", prefix, input.session);
  const txDate = input.txDate ? new Date(input.txDate) : new Date();
  if (Number.isNaN(txDate.getTime())) throw new Error("invalid_flight_date");

  let createdTx;
  try {
    const [tx] = await AirTicketTransaction.create(
      [
        {
          txNo,
          ticketId: ticketDoc._id,
          passengerId: ticketDoc.passengerId,
          vendorId: ticketDoc.vendorId,
          agentId: ticketDoc.agentId || null,
          side: input.side,
          txType: input.txType,
          amount,
          method,
          bankAccountId: wallet?._id || null,
          bankAccountLabel,
          transactionRef: String(input.transactionRef || "").trim(),
          receivedById: input.actorId,
          receivedByName: input.actorName,
          txDate,
          note: String(input.note || "").trim(),
          postToWallet,
          idempotencyKey: input.idempotencyKey || undefined,
          createdBy: input.actorId,
        },
      ],
      input.session ? { session: input.session } : undefined,
    );
    createdTx = tx;
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000 && input.idempotencyKey) {
      const winner = await AirTicketTransaction.findOne({ idempotencyKey: input.idempotencyKey })
        .session(input.session || null)
        .lean();
      if (winner) {
        const currentTicket = await AirTicket.findById(input.ticketId).session(input.session || null).lean();
        return { ticket: currentTicket, transaction: winner, deduplicated: true };
      }
    }
    throw err;
  }

  if (postToWallet && wallet) {
    const walletDirection =
      (input.side === "customer" && input.txType === "payment") ||
      (input.side === "vendor" && input.txType === "refund")
        ? "in"
        : "out";
    const walletSourceType =
      input.txType === "refund"
        ? "air_ticket_refund"
        : input.side === "vendor"
          ? "air_ticket_vendor_payment"
          : "air_ticket_payment";

    const ledgerEntry = await postAccountMovement({
      account: wallet,
      direction: walletDirection,
      amount,
      sourceType: walletSourceType,
      sourceId: createdTx._id,
      sourceNo: txNo,
      referenceType: "air_ticket",
      referenceId: ticketDoc._id,
      referenceNo: ticketDoc.ticketCode,
      transactionRef: String(input.transactionRef || txNo),
      entryDate: txDate,
      note:
        input.note ||
        `${input.side === "customer" ? "Customer" : "Vendor"} ${input.txType} for ticket ${ticketDoc.ticketCode} (${ticketDoc.passengerName})`,
      actorId: input.actorId,
      actorName: input.actorName,
      session: input.session,
    });
    createdTx.walletLedgerEntryId = ledgerEntry?._id || null;
    await createdTx.save(input.session ? { session: input.session } : undefined);

    const glLines =
      input.side === "customer"
        ? input.txType === "payment"
          ? [
              { walletId: String(wallet._id), debit: amount, memo: `Ticket receipt ${txNo}` },
              { role: "receivable" as const, credit: amount, memo: `Ticket AR settlement ${ticketDoc.ticketCode}` },
            ]
          : [
              { role: "ticketRevenue" as const, debit: amount, memo: `Ticket refund ${txNo}` },
              { walletId: String(wallet._id), credit: amount, memo: `Ticket refund ${ticketDoc.ticketCode}` },
            ]
        : input.txType === "payment"
          ? [
              { role: "payable" as const, debit: amount, memo: `Vendor settlement ${txNo}` },
              { walletId: String(wallet._id), credit: amount, memo: `Vendor payment ${ticketDoc.ticketCode}` },
            ]
          : [
              { walletId: String(wallet._id), debit: amount, memo: `Vendor refund recovery ${txNo}` },
              { role: "directCost" as const, credit: amount, memo: `Vendor refund ${ticketDoc.ticketCode}` },
            ];

    await postTravelJournal({
      postingKey: `air_ticket_tx:${String(createdTx._id)}`,
      action: walletSourceType,
      sourceType: "AirTicketTransaction",
      sourceId: String(createdTx._id),
      sourceNo: txNo,
      entryDate: txDate,
      memo:
        input.note ||
        `${input.side === "customer" ? "Customer" : "Vendor"} ${input.txType} ${txNo} (${ticketDoc.ticketCode})`,
      lines: glLines,
      actorId: input.actorId,
      actorName: input.actorName,
      session: input.session,
      optional: true,
    });
  }

  if (input.newStatus && AIR_TICKET_STATUS_VALUES.includes(input.newStatus)) {
    ticketDoc.status = input.newStatus;
    if (input.newStatus === "refunded" && !ticketDoc.refundedAt) ticketDoc.refundedAt = new Date();
    if (input.newStatus === "cancelled" && !ticketDoc.cancelledAt) ticketDoc.cancelledAt = new Date();
  }
  ticketDoc.history.push({
    action: `${input.side}_${input.txType}`,
    summary: `${input.side === "customer" ? "Customer" : "Vendor"} ${input.txType} of ${amount} BDT (${method}, ${txNo})`,
    changedBy: input.actorId,
    changedByName: input.actorName,
    changedAt: new Date(),
    meta: { txNo, side: input.side, txType: input.txType, amount, method, bankAccountLabel },
  });
  await ticketDoc.save(input.session ? { session: input.session } : undefined);

  const updatedTicket = await recomputeAirTicketBalances(ticketDoc._id, input.session);

  await recordTravelAudit({
    module: "air_tickets",
    entityType: "AirTicketTransaction",
    entityId: String(createdTx._id),
    action: `${input.side}_${input.txType}`,
    summary: `${txNo}: ${input.side} ${input.txType} of ${amount} BDT on ${ticketDoc.ticketCode}`,
    meta: { ticketId: String(ticketDoc._id), ticketCode: ticketDoc.ticketCode, amount, method },
    actorId: input.actorId,
    actorName: input.actorName,
    session: input.session,
  });

  return {
    ticket: updatedTicket,
    transaction: createdTx.toObject(),
    deduplicated: false,
  };
}

export async function recordAirTicketPayment(input: {
  ticketId: string;
  side: "customer" | "vendor";
  amount: number;
  method?: string;
  bankAccountId?: string;
  transactionRef?: string;
  txDate?: string;
  note?: string;
  idempotencyKey?: string;
  actorId: string;
  actorName: string;
}) {
  await ensureTravelDefaults();
  await ensureAirTicketCollections();
  if (!mongoose.isValidObjectId(input.ticketId)) throw new Error("ticket_not_found");
  return runInTransaction((session) =>
    postTicketTransactionInternal({
      ticketId: input.ticketId,
      side: input.side,
      txType: "payment",
      amount: input.amount,
      method: input.method || "cash",
      bankAccountId: input.bankAccountId,
      transactionRef: input.transactionRef,
      txDate: input.txDate,
      note: input.note,
      idempotencyKey: input.idempotencyKey,
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    }),
  );
}

export async function recordAirTicketRefund(input: {
  ticketId: string;
  side: "customer" | "vendor";
  amount: number;
  method?: string;
  bankAccountId?: string;
  transactionRef?: string;
  txDate?: string;
  note?: string;
  markTicketRefunded?: boolean;
  idempotencyKey?: string;
  actorId: string;
  actorName: string;
}) {
  await ensureTravelDefaults();
  await ensureAirTicketCollections();
  if (!mongoose.isValidObjectId(input.ticketId)) throw new Error("ticket_not_found");
  return runInTransaction((session) =>
    postTicketTransactionInternal({
      ticketId: input.ticketId,
      side: input.side,
      txType: "refund",
      amount: input.amount,
      method: input.method || "cash",
      bankAccountId: input.bankAccountId,
      transactionRef: input.transactionRef,
      txDate: input.txDate,
      note: input.note,
      newStatus: input.markTicketRefunded ? "refunded" : undefined,
      idempotencyKey: input.idempotencyKey,
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    }),
  );
}

export async function softDeleteAirTicket(input: {
  ticketId: string;
  actorId: string;
  actorName: string;
}) {
  await ensureAirTicketCollections();
  if (!mongoose.isValidObjectId(input.ticketId)) throw new Error("ticket_not_found");
  return runInTransaction(async (session) => {
    const ticket = await AirTicket.findOne({ _id: input.ticketId, isDeleted: false }).session(session || null);
    if (!ticket) throw new Error("ticket_not_found");
    const activeTxCount = await AirTicketTransaction.countDocuments({
      ticketId: ticket._id,
      isReversed: false,
    }).session(session || null);
    if (activeTxCount > 0) throw new Error("cannot_delete_ticket_with_transactions");

    ticket.isDeleted = true;
    ticket.updatedBy = input.actorId;
    ticket.history.push({
      action: "delete",
      summary: `Deleted draft ticket ${ticket.ticketCode} (no financial transactions)`,
      changedBy: input.actorId,
      changedByName: input.actorName,
      changedAt: new Date(),
    });
    await ticket.save(session ? { session } : undefined);

    await recordTravelAudit({
      module: "air_tickets",
      entityType: "AirTicket",
      entityId: String(ticket._id),
      action: "delete",
      summary: `Deleted air ticket ${ticket.ticketCode}`,
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });
    return { deleted: true };
  });
}
