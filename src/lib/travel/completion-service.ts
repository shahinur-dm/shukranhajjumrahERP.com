import { runInTransaction } from "@/lib/db";
import { TravelCompletionRecord, TravelInvoice } from "@/models/travel";
import { getTravelAccountingConfig, postTravelJournal } from "@/lib/travel/accounting";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";

export type ConfirmCompletionInput = {
  invoiceId: string;
  completionDate: string;
  evidenceReference?: string;
  note?: string;
  actorId: string;
  actorName: string;
};

export async function confirmInvoiceCompletion(input: ConfirmCompletionInput) {
  const completionDate = new Date(input.completionDate);
  if (Number.isNaN(completionDate.getTime())) throw new Error("invalid_completion_date");
  return runInTransaction(async (session) => {
    const invoice = await TravelInvoice.findOne({ _id: input.invoiceId, isVoided: false }).session(session || null);
    if (!invoice) throw new Error("invoice_not_found");
    const existing = await TravelCompletionRecord.findOne({ invoiceId: invoice._id }).session(session || null);
    if (existing?.status === "confirmed") {
      // Finish a previously unposted recognition if the mapping was unavailable at confirmation time.
      if (
        invoice.revenueRecognitionMode === "completion" &&
        Number(invoice.deferredRevenueAmount || 0) > 0 &&
        !invoice.revenueRecognizedAt
      ) {
        const config = await getTravelAccountingConfig();
        if (!config) throw new Error("accounting_not_configured");
        const amount = roundMoney(Number(invoice.deferredRevenueAmount || 0));
        const recognitionKey = `invoice:${String(invoice._id)}:revenue_recognition`;
        await postTravelJournal({
          postingKey: recognitionKey,
          action: "revenue_recognition",
          sourceType: "TravelInvoice",
          sourceId: String(invoice._id),
          sourceNo: String(invoice.invoiceNo || ""),
          entryDate: existing.completionDate,
          memo: `Recognize ${invoice.purposeName || "travel"} revenue on confirmed completion ${String(invoice.invoiceNo || "")}`,
          lines: [
            { role: "deferredRevenue", debit: amount, memo: `Release deferred revenue ${invoice.invoiceNo || ""}` },
            { role: invoice.purposeCode === "air_ticket" ? "ticketRevenue" : "revenue", credit: amount, memo: `Recognize ${invoice.purposeName || "travel"} revenue` },
          ],
          meta: {
            invoiceId: String(invoice._id),
            invoiceNo: String(invoice.invoiceNo || ""),
            purposeCode: String(invoice.purposeCode || ""),
            completionDate: new Date(existing.completionDate).toISOString(),
            approvedBy: input.actorId,
            approvedByName: input.actorName,
          },
          actorId: input.actorId,
          actorName: input.actorName,
          session,
          optional: false,
        });
        invoice.revenueRecognizedAt = new Date();
        invoice.revenueRecognitionJournalKey = recognitionKey;
        existing.recognizedRevenue = amount;
        existing.recognitionJournalKey = recognitionKey;
        await invoice.save(session ? { session } : undefined);
        await existing.save(session ? { session } : undefined);
      }
      return { record: existing.toObject(), invoice: invoice.toObject(), deduplicated: true };
    }

    const record = existing || new TravelCompletionRecord({ invoiceId: invoice._id });
    record.passengerId = invoice.passengerId;
    record.purposeCode = String(invoice.purposeCode || "");
    record.completionDate = completionDate;
    record.status = "confirmed";
    record.evidenceReference = String(input.evidenceReference || "").trim();
    record.note = String(input.note || "").trim();
    record.confirmedBy = input.actorId as never;
    record.confirmedAt = new Date();
    record.reversedAt = null;
    record.reversedBy = null;
    record.reversalReason = "";

    let recognitionKey = "";
    let recognizedRevenue = 0;
    if (
      invoice.revenueRecognitionMode === "completion" &&
      Number(invoice.deferredRevenueAmount || 0) > 0 &&
      !invoice.revenueRecognizedAt
    ) {
      const config = await getTravelAccountingConfig();
      if (!config) throw new Error("accounting_not_configured");
      const amount = roundMoney(Number(invoice.deferredRevenueAmount || 0));
      recognitionKey = `invoice:${String(invoice._id)}:revenue_recognition`;
      await postTravelJournal({
        postingKey: recognitionKey,
        action: "revenue_recognition",
        sourceType: "TravelInvoice",
        sourceId: String(invoice._id),
        sourceNo: String(invoice.invoiceNo || ""),
        entryDate: completionDate,
        memo: `Recognize ${invoice.purposeName || "travel"} revenue on confirmed completion ${String(invoice.invoiceNo || "")}`,
        lines: [
          { role: "deferredRevenue", debit: amount, memo: `Release deferred revenue ${invoice.invoiceNo || ""}` },
          { role: invoice.purposeCode === "air_ticket" ? "ticketRevenue" : "revenue", credit: amount, memo: `Recognize ${invoice.purposeName || "travel"} revenue` },
        ],
        meta: {
          invoiceId: String(invoice._id),
          invoiceNo: String(invoice.invoiceNo || ""),
          purposeCode: String(invoice.purposeCode || ""),
          completionDate: completionDate.toISOString(),
          approvedBy: input.actorId,
          approvedByName: input.actorName,
        },
        actorId: input.actorId,
        actorName: input.actorName,
        session,
        optional: false,
      });
      invoice.revenueRecognizedAt = new Date();
      invoice.revenueRecognitionJournalKey = recognitionKey;
      recognizedRevenue = amount;
    }

    record.recognizedRevenue = recognizedRevenue;
    record.recognitionJournalKey = recognitionKey;
    await record.save(session ? { session } : undefined);
    invoice.completionConfirmedAt = new Date();
    await invoice.save(session ? { session } : undefined);

    await recordTravelAudit({
      module: "completion",
      entityType: "TravelCompletionRecord",
      entityId: String(record._id),
      action: "confirm_completion",
      summary: `Confirmed completion of invoice ${invoice.invoiceNo} on ${completionDate.toISOString().slice(0, 10)}${recognizedRevenue > 0 ? ` and recognized ${recognizedRevenue} BDT revenue` : ""}`,
      meta: {
        invoiceId: String(invoice._id),
        invoiceNo: String(invoice.invoiceNo || ""),
        purposeCode: String(invoice.purposeCode || ""),
        completionDate: completionDate.toISOString(),
        evidenceReference: record.evidenceReference,
        recognizedRevenue,
        recognitionJournalKey: recognitionKey,
        recognitionMode: invoice.revenueRecognitionMode,
      },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });

    return { record: record.toObject(), invoice: invoice.toObject(), deduplicated: false };
  });
}
