const COMPANY_PLACEHOLDER = "[COMPANY_NAME]";
const QUOTATION_FOR_RE = /We are submitting Quotation for .+?\./;
const PROPOSAL_FOR_RE = /We are submitting a commercial proposal for .+?\./;

export function defaultDocumentBody(companyName = "") {
  const name = companyName.trim() || COMPANY_PLACEHOLDER;
  return [
    "Dear Sir,",
    `Thank you for your valued inquiry. We are submitting Quotation for ${name}.`,
    "Shukran Air International is committed to delivering reliable, high-standard services and dedicated support to all our valued clients.",
    "Please review the details below and let us know if you need any clarification or assistance.",
  ].join("\n");
}

export function defaultProposalBody(companyName = "") {
  const name = companyName.trim() || COMPANY_PLACEHOLDER;
  return [
    "Dear Sir,",
    `Thank you for your valued inquiry. We are submitting a commercial proposal for ${name}.`,
    "This proposal outlines the scope and terms. After your acceptance we will issue a formal quotation / PI, then confirm the order.",
    "Shukran Air International is committed to delivering reliable, high-standard services and dedicated support to all our valued clients.",
  ].join("\n");
}

export const DEFAULT_DOCUMENT_BODY = defaultDocumentBody();
export const DEFAULT_PROPOSAL_BODY = defaultProposalBody();

/** Replace only the company name in the "Quotation for …" / proposal sentence. */
export function withQuotationCompanyName(body: string, companyName: string) {
  const name = companyName.trim();
  if (!name) return body;
  if (PROPOSAL_FOR_RE.test(body)) {
    return body.replace(PROPOSAL_FOR_RE, `We are submitting a commercial proposal for ${name}.`);
  }
  if (!QUOTATION_FOR_RE.test(body)) return body;
  return body.replace(QUOTATION_FOR_RE, `We are submitting Quotation for ${name}.`);
}

