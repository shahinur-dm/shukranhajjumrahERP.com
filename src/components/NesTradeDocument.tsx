"use client";

import { amountInWords, formatDateBD } from "@/lib/utils";
import { DEFAULT_DOCUMENT_BODY } from "@/lib/default-document-body";
import { resolveDocumentSubject } from "@/lib/document-subject";
import { BRAND, companyLetterhead } from "@/lib/brand";
import { DualBrandLogos } from "@/components/BrandLogo";

export type TradeDocKind = "bill" | "quotation" | "challan" | "proposal";

export type TradeItem = {
  name?: string;
  sku?: string;
  unit?: string;
  description?: string;
  imageUrl?: string;
  qty?: number;
  unitPrice?: number;
  discount?: number;
  lineTotal?: number;
  remarks?: string;
};

export type TradeSale = {
  _id?: string;
  invoiceNo?: string;
  proposalNo?: string;
  quotationNo?: string;
  salesOrderNo?: string;
  referenceNo?: string;
  poNo?: string;
  poDate?: string;
  subject?: string;
  documentBody?: string;
  terms?: string;
  status?: string;
  customerName?: string;
  customerMobile?: string;
  customerAddress?: string;
  items?: TradeItem[];
  subtotal?: number;
  discount?: number;
  tax?: number;
  shipping?: number;
  grandTotal?: number;
  paidAmount?: number;
  dueAmount?: number;
  note?: string;
  soldByName?: string;
  saleDate?: string;
};

export type TradeBusiness = {
  name?: string;
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
  logoUrl?: string;
};

export type TradeChallan = {
  shipmentNo?: string;
  shippedDate?: string;
  items?: TradeItem[];
};

function dash(value?: string | number | null) {
  if (value === 0) return "0";
  if (value == null || value === "") return "";
  return String(value);
}

function formatEnDate(value?: string) {
  if (!value) return "";
  return formatDateBD(value, "en");
}

function lineAmount(item: TradeItem) {
  const qty = Number(item.qty || 0);
  const price = Number(item.unitPrice || 0);
  const disc = Number(item.discount || 0);
  const computed = Math.max(0, qty * price - disc);
  const stored = Number(item.lineTotal);
  if (Number.isFinite(stored) && stored > 0) return stored;
  return computed;
}

function taka(n?: number) {
  const v = Number(n) || 0;
  return v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function englishName(name?: string, fallback = "Authorized Signatory") {
  const v = String(name || "").trim();
  if (!v) return fallback;
  if (/[^\u0000-\u007f]/.test(v)) return fallback;
  if (/admin/i.test(v)) return fallback;
  return v;
}

// ------------------------------------------------------------------
// LAYOUT 1: Pad / Challan Layout (Image 1)
// ------------------------------------------------------------------
function PadLayout({
  kind, sale, business, challan, showChrome, docNo, docDate, docTitle, subject, documentBody, terms, items, bizName, bizAddress, signName
}: any) {
  const ITEMS_PER_PAGE = 10;
  const itemPages: TradeItem[][] = [];
  for (let i = 0; i < items.length; i += ITEMS_PER_PAGE) {
    itemPages.push(items.slice(i, i + ITEMS_PER_PAGE));
  }
  if (!itemPages.length) itemPages.push([]);
  const qtyTotal = items.reduce((a: number, i: any) => a + Number(i.qty || 0), 0);

  return (
    <>
      {itemPages.map((pageItems, pageIdx) => {
        const isLast = pageIdx === itemPages.length - 1;
        const slOffset = pageIdx * ITEMS_PER_PAGE;
        return (
          <article
            key={pageIdx}
            className={`nes-sheet ${showChrome ? "" : " nes-no-chrome"}`}
            style={{ display: 'flex', flexDirection: 'column', color: '#333' }}
          >
            {showChrome ? (
              <div className="nes-watermark" aria-hidden>
                {BRAND.company}
              </div>
            ) : null}

            <header className="flex items-center gap-6 pb-2">
              <div className="w-28 h-20 shrink-0 flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={business?.logoUrl || BRAND.logoPath}
                  alt={bizName}
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="flex-1 text-left text-[#0F172A]">
                <h1 className="text-[28px] leading-none font-serif font-black uppercase tracking-tight" style={{ fontFamily: '"Times New Roman", Times, serif', transform: 'scaleY(1.12)', transformOrigin: 'left bottom' }}>
                  {bizName}
                </h1>
                <p className="text-[13px] font-bold uppercase tracking-wider mt-2 text-[#0284C7]">
                  {BRAND.documentTagline}
                </p>
                <div className="text-[13.5px] mt-1.5 leading-snug">
                  {bizAddress ? <p><b>Office:</b> {bizAddress}</p> : null}
                  {(business?.phone || business?.email) ? (
                    <p>
                      {business?.phone ? <><b>Phone:</b> {business.phone}</> : null}
                      {business?.phone && business?.email ? ", " : null}
                      {business?.email ? <><b>E-mail:</b> {business.email}</> : null}
                    </p>
                  ) : null}
                </div>
              </div>
            </header>

            <div className="flex items-center justify-between mt-2 font-bold text-[15px]">
              <div className="flex items-center gap-2">
                <span>No:</span>
                <span className="w-32 inline-block font-mono text-lg tracking-widest">{docNo}</span>
              </div>
              <div className="bg-[#0B0F19] text-white px-5 py-0.5 rounded-full tracking-widest uppercase text-[15px] border-2 border-transparent" style={{ boxShadow: "0 0 0 2px #fff, 0 0 0 4px #0EA5E9" }}>
                BILL / CHALLAN
              </div>
              <div className="flex items-center gap-2">
                <span>Date:</span>
                <span className="w-32 inline-block border-b-[1.5px] border-dotted border-gray-400 text-center font-mono">{formatEnDate(docDate)}</span>
              </div>
            </div>

            <div className="mt-5 space-y-3 text-[15px]">
              <div className="flex gap-2 items-end">
                <span className="w-20">Name:</span>
                <div className="flex-1 border-b-[1.5px] border-dotted border-gray-500 pb-0.5">{sale.customerName || "\u00A0"}</div>
              </div>
              <div className="flex gap-2 items-end">
                <span className="w-20">Address:</span>
                <div className="flex-1 border-b-[1.5px] border-dotted border-gray-500 pb-0.5">{sale.customerAddress || "\u00A0"}</div>
              </div>
            </div>

            {pageIdx === 0 && subject ? (
              <div className="mt-3 text-[15px]">
                <b>Subject:</b> {subject}
              </div>
            ) : null}

            {pageIdx === 0 && documentBody.trim() ? (
              <div className="mt-2 text-[15px] whitespace-pre-wrap">
                {documentBody}
              </div>
            ) : null}

            <div className="mt-4 flex-1 flex flex-col border-[1.5px] border-black">
              <table className="w-full text-left border-collapse h-full">
                <thead>
                  <tr className="border-b-[1.5px] border-black text-[15px] font-bold">
                    <th className="border-r-[1.5px] border-black p-2 w-16 text-center">SL.No.</th>
                    <th className="border-r-[1.5px] border-black p-2 text-center">Description</th>
                    <th className="border-r-[1.5px] border-black p-2 w-28 text-center">Quantity</th>
                    <th className="p-2 w-36 text-center">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((item: any, idx: number) => (
                    <tr key={idx}>
                      <td className="border-r-[1.5px] border-black p-2 text-center align-top">{slOffset + idx + 1}</td>
                      <td className="border-r-[1.5px] border-black p-2 align-top">
                        <b>{item.name}</b>
                        {item.description && <div>{item.description}</div>}
                      </td>
                      <td className="border-r-[1.5px] border-black p-2 text-center align-top">{item.qty || 0}</td>
                      <td className="p-2 text-right align-top">{taka(lineAmount(item))}</td>
                    </tr>
                  ))}
                  <tr className="h-[99%]">
                    <td className="border-r-[1.5px] border-black"></td>
                    <td className="border-r-[1.5px] border-black"></td>
                    <td className="border-r-[1.5px] border-black"></td>
                    <td></td>
                  </tr>
                  {isLast && (
                    <tr className="border-t-[1.5px] border-black text-[15px] font-bold">
                      <td colSpan={2} className="border-r-[1.5px] border-black p-2 text-right">TOTAL</td>
                      <td className="border-r-[1.5px] border-black p-2 text-center">{qtyTotal}</td>
                      <td className="p-2 text-right">{taka(sale.grandTotal)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {isLast && (
              <div className="mt-3">
                <div className="flex gap-2 items-end text-[15px]">
                  <span className="">Taka (In Words)</span>
                  <div className="flex-1 border-b-[1.5px] border-dotted border-gray-500 pb-0.5 ml-2 font-bold">{amountInWords(sale.grandTotal || 0, "en")} {sale.grandTotal ? "Only" : ""}</div>
                </div>

                {terms.length > 0 && (
                  <div className="mt-4 text-[13px] leading-snug">
                    <p><b>Terms &amp; Conditions</b></p>
                    {terms.map((line: string) => (
                      <p key={line}>
                        <span className="mr-1">◆</span> {line.replace(/^[-◆]\s*/, "")}
                      </p>
                    ))}
                  </div>
                )}
                
                <div className="flex justify-between items-end mt-20 mb-2 text-[15px]">
                  <div className="w-48 text-center border-t-[1.5px] border-black pt-1">Receivers</div>
                  <div className="w-48 text-center border-t-[1.5px] border-black pt-1">
                    {signName !== "Authorized Signatory" ? (
                      <>
                        <b className="block">{signName}</b>
                        <span>Authorised Signature</span>
                      </>
                    ) : (
                      "Authorised Signature"
                    )}
                  </div>
                </div>
              </div>
            )}
          </article>
        );
      })}
    </>
  );
}

// ------------------------------------------------------------------
// LAYOUT 2: Letterhead / Bill Layout (Image 2)
// ------------------------------------------------------------------
function LetterheadLayout({
  kind, sale, business, challan, showChrome, docNo, docDate, docTitle, subject, documentBody, terms, items, bizName, bizAddress, signName
}: any) {
  const ITEMS_PER_PAGE = 10;
  const itemPages: TradeItem[][] = [];
  for (let i = 0; i < items.length; i += ITEMS_PER_PAGE) {
    itemPages.push(items.slice(i, i + ITEMS_PER_PAGE));
  }
  if (!itemPages.length) itemPages.push([]);
  const qtyTotal = items.reduce((a: number, i: any) => a + Number(i.qty || 0), 0);

  return (
    <>
      {itemPages.map((pageItems, pageIdx) => {
        const isLast = pageIdx === itemPages.length - 1;
        const slOffset = pageIdx * ITEMS_PER_PAGE;
        return (
          <article
            key={pageIdx}
            className={`nes-sheet ${showChrome ? "" : " nes-no-chrome"}`}
            style={{ display: 'flex', flexDirection: 'column', color: '#1a1a1a' }}
          >
            {showChrome ? (
              <div className="nes-watermark" aria-hidden>
                {BRAND.company}
              </div>
            ) : null}

            {/* Letterhead Header */}
            <header className="border-b-[3px] border-[#0B0F19] pb-1 mb-1 relative">
              <div className="border-b border-[#0EA5E9] pb-2 flex flex-wrap sm:flex-nowrap items-center gap-3 sm:gap-4">
                {kind === "bill" ? (
                  <DualBrandLogos
                    customUrl={business?.logoUrl}
                    size="invoice"
                    className="h-[50px] w-[184px] sm:h-[58px] sm:w-[216px] print:h-[54px] print:w-[204px]"
                  />
                ) : (
                  <div className="w-[120px] h-[76px] shrink-0 flex items-center justify-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={business?.logoUrl || BRAND.logoPath}
                      alt={bizName}
                      className="w-full h-full object-contain"
                    />
                  </div>
                )}
                <div className="min-w-0 flex-1 text-center">
                  <h1 className="text-[22px] sm:text-[28px] print:text-[28px] leading-none font-serif font-black uppercase text-[#0B0F19]" style={{ fontFamily: '"Times New Roman", Times, serif', transform: 'scaleY(1.12)', transformOrigin: 'center bottom' }}>
                    {bizName}
                  </h1>
                  <p className="text-[11px] sm:text-[12px] font-bold uppercase tracking-[0.04em] mt-2 text-[#0284C7]">
                    {BRAND.documentTagline}
                  </p>
                </div>
              </div>
            </header>

            {/* Title */}
            <div className="text-center mt-3 mb-4">
              <span className="text-xl font-bold uppercase underline tracking-wider decoration-2 underline-offset-4">{docTitle}</span>
            </div>

            {/* Meta Data */}
            <div className="flex justify-between text-[15px] font-bold mb-4">
              <div>
                Date <span className="ml-8 mr-2">:</span> {formatEnDate(docDate)}
              </div>
              <div>
                Ref. No <span className="ml-2 mr-2">:</span> {docNo}
              </div>
            </div>

            {/* Customer Details */}
            <div className="space-y-1 text-[15px] mb-6">
              <div className="flex gap-2">
                <span className="w-32 font-medium">Customer Name</span>
                <span className="font-bold">: {sale.customerName || "-"}</span>
              </div>
              <div className="flex gap-2">
                <span className="w-32 font-medium">Address</span>
                <span className="font-bold">: {sale.customerAddress || "-"}</span>
              </div>
            </div>

            {/* Subject */}
            {pageIdx === 0 && subject ? (
              <div className="mb-4 text-[15px] flex gap-2">
                <u className="font-bold">Subject:</u>
                <span className="font-bold underline">{subject}</span>
              </div>
            ) : null}

            {pageIdx === 0 && documentBody.trim() ? (
              <div className="mb-4 text-[15px] whitespace-pre-wrap">
                {documentBody}
              </div>
            ) : null}

            {/* Table */}
            <div className="mt-2 flex-1 flex flex-col border-[1.5px] border-black">
              <table className="w-full text-left border-collapse h-full">
                <thead>
                  <tr className="border-b-[1.5px] border-black text-[15px] font-bold">
                    <th className="border-r-[1.5px] border-black p-2 w-12 text-center">SL</th>
                    <th className="border-r-[1.5px] border-black p-2 text-center">Description</th>
                    <th className="border-r-[1.5px] border-black p-2 w-28 text-center">Quantity</th>
                    <th className="border-r-[1.5px] border-black p-2 w-28 text-center">Rate</th>
                    <th className="p-2 w-32 text-center">Total Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((item: any, idx: number) => (
                    <tr key={idx}>
                      <td className="border-r-[1.5px] border-black p-2 text-center align-top">{slOffset + idx + 1}</td>
                      <td className="border-r-[1.5px] border-black p-2 align-top font-bold">
                        {item.name}
                        {item.description && <div className="font-normal">{item.description}</div>}
                      </td>
                      <td className="border-r-[1.5px] border-black p-2 text-center align-top font-medium">{item.qty || 0} {item.unit || "Pcs"}</td>
                      <td className="border-r-[1.5px] border-black p-2 text-right align-top font-medium">{taka(Number(item.unitPrice || 0))}</td>
                      <td className="p-2 text-right align-top font-medium">{taka(lineAmount(item))}</td>
                    </tr>
                  ))}
                  <tr className="h-[99%]">
                    <td className="border-r-[1.5px] border-black"></td>
                    <td className="border-r-[1.5px] border-black"></td>
                    <td className="border-r-[1.5px] border-black"></td>
                    <td className="border-r-[1.5px] border-black"></td>
                    <td></td>
                  </tr>
                  {isLast && (
                    <tr className="border-t-[1.5px] border-black text-[15px] font-bold">
                      <td colSpan={3} className="border-r-[1.5px] border-black p-2"></td>
                      <td className="border-r-[1.5px] border-black p-2 text-right">Total</td>
                      <td className="p-2 text-right">{taka(sale.grandTotal)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer Signatures */}
            {isLast && (
              <div className="mt-4 pb-12">
                <div className="flex gap-2 items-center text-[15px] font-bold">
                  <span>In Word</span>
                  <span className="underline ml-4">{amountInWords(sale.grandTotal || 0, "en")} {sale.grandTotal ? "Taka Only." : ""}</span>
                </div>

                <div className="mt-8 text-[15px]">
                  <p>Thanking You</p>
                  <p className="font-bold mt-1">For, {BRAND.company}</p>
                  <div className="mt-16 text-sm">
                    <p className="font-bold text-[15px]">{signName}</p>
                    {business?.phone ? <p>Call : {business.phone}</p> : null}
                  </div>
                </div>

                {terms.length > 0 && (
                  <div className="mt-6 text-[13px] leading-snug">
                    <p><b>Terms &amp; Conditions</b></p>
                    {terms.map((line: string) => (
                      <p key={line}>
                        <span className="mr-1">◆</span> {line.replace(/^[-◆]\s*/, "")}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
            
            {/* Page Bottom Footer - Always visible on Letterhead format */}
            <footer className="mt-auto pt-3 border-t-[1.5px] border-[#0B0F19] bg-[#F0F9FF] px-4 pb-3 -mx-[10mm] flex flex-wrap items-center justify-between gap-2 text-[10.5px] leading-[1.35] text-[#0F172A]">
              <div>
                <span className="font-bold">{bizName}</span>
                {bizAddress ? <span className="ml-2">· {bizAddress}</span> : null}
              </div>
              <div className="flex flex-wrap gap-3">
                {business?.phone ? <span><b>Phone:</b> {business.phone}</span> : null}
                {business?.email ? <span><b>E-mail:</b> {business.email}</span> : null}
                {business?.website ? <span><b>Web:</b> {business.website}</span> : null}
              </div>
            </footer>
          </article>
        );
      })}
    </>
  );
}

// ------------------------------------------------------------------
// MAIN WRAPPER
// ------------------------------------------------------------------
export function NesTradeDocument(props: {
  kind: TradeDocKind;
  sale: TradeSale;
  business?: TradeBusiness | null;
  challan?: TradeChallan | null;
  locationName?: string;
  showChrome?: boolean;
}) {
  const { kind, sale, business, challan, showChrome = true } = props;
  const bizName = companyLetterhead(business?.name);
  const bizAddress = business?.address || "";
  const items = (kind === "challan" && challan?.items?.length ? challan.items : sale.items) || [];
  const docDate = kind === "challan" ? challan?.shippedDate || sale.saleDate : sale.saleDate;
  const terms = (sale.terms || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  
  const signName = englishName(sale.soldByName);

  const docNo = dash(
    kind === "bill"
      ? sale.invoiceNo
      : kind === "challan"
        ? challan?.shipmentNo
        : kind === "proposal"
          ? sale.proposalNo
          : sale.quotationNo
  );

  const docTitle = kind === "bill" ? "BILL" : kind === "challan" ? "CHALLAN" : kind === "proposal" ? "PROPOSAL" : "QUOTATION";

  const subject = resolveDocumentSubject({
    stored: sale.subject,
    terms: sale.terms,
    note: sale.note,
    items,
  });
  
  const documentBody =
    sale.documentBody === undefined || sale.documentBody === null
      ? DEFAULT_DOCUMENT_BODY
      : String(sale.documentBody);

  const layoutProps = {
    ...props,
    showChrome,
    docNo,
    docDate,
    docTitle,
    subject,
    documentBody,
    terms,
    items,
    bizName,
    bizAddress,
    signName
  };

  if (kind === "challan") {
    return <PadLayout {...layoutProps} />;
  }

  return <LetterheadLayout {...layoutProps} />;
}
