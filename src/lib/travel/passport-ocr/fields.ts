import type { OcrWordBox } from "./layout";
import type { ParsedMrz } from "./mrz";
import {
  isValidIsoCountryCode,
  lookupCountryFromNationalityText,
  nationalitiesEquivalent,
  mapIsoCountryCode,
} from "./mrz";

export type FieldReviewStatus =
  | "validated"
  | "extracted"
  | "needs_review"
  | "conflicting"
  | "not_detected"
  | "manual_edited";

export type FieldMetadata = {
  status: FieldReviewStatus;
  source: "mrz" | "ocr" | "both" | "none";
  confidence: number;
  note?: string;
  candidates?: string[];
};

export type AdditionalPassportItem = {
  key: string;
  label: string;
  value: string;
  page?: number;
  confidence?: number;
  status: FieldReviewStatus;
};

export type OcrExtractedFields = {
  fullNameRaw: string;
  personalFullNameRaw: string;
  surname: string;
  givenName: string;
  passportType: string;
  issuingCountryCode: string;
  passportNumber: string;
  nationality: string;
  dob: { iso: string; ambiguous: boolean } | null;
  issueDate: { iso: string; ambiguous: boolean } | null;
  expiryDate: { iso: string; ambiguous: boolean } | null;
  gender: "male" | "female" | "other" | "";
  placeOfBirth: string;
  personalNumber: string;
  nationalId: string;
  issuingAuthority: string;
  previousPassportNumber: string;
  fatherName: string;
  motherName: string;
  spouseName: string;
  legalGuardianName: string;
  permanentAddress: string;
  emergencyName: string;
  emergencyRel: string;
  emergencyAddress: string;
  emergencyPhone: string;
};

export type ExtractedPassportResult = {
  extractionStatus: "success" | "partial" | "failed";
  validationStatus: "mrz_validated" | "mrz_partial" | "ocr_only" | "failed";
  statusMessage: string;
  summaryStats: {
    validatedCount: number;
    extractedCount: number;
    reviewCount: number;
    conflictCount: number;
  };
  mrz: ParsedMrz | null;
  fields: {
    fullName: string;
    givenName: string;
    surname: string;
    passportNumber: string;
    passportType: string;
    issuingCountry: string;
    issuingCountryCode: string;
    issuingAuthority: string;
    nationality: string;
    dateOfBirth: string;
    passportIssueDate: string;
    passportExpiryDate: string;
    gender: "male" | "female" | "other";
    placeOfBirth: string;
    fatherName: string;
    motherName: string;
    spouseName: string;
    personalNumber: string;
    nationalId: string;
    previousPassportNumber: string;
    address: string;
  };
  reviewMetadata: Record<string, FieldMetadata>;
  additionalPassportData: AdditionalPassportItem[];
  detectedEmergencyPhone?: string;
};

const MONTHS: Record<string, string> = {
  JAN: "01",
  FEB: "02",
  MAR: "03",
  APR: "04",
  MAY: "05",
  JUN: "06",
  JUL: "07",
  AUG: "08",
  SEP: "09",
  SEPT: "09",
  OCT: "10",
  NOV: "11",
  DEC: "12",
};

export function parseFlexiblePassportDate(
  raw: string,
): { iso: string; ambiguous: boolean } | null {
  const s = String(raw || "")
    .toUpperCase()
    .replace(/[,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return null;

  // Printed dates sometimes have no spaces: "14MAY1988"
  const compact = s.replace(/[^A-Z0-9]/g, "");
  const mCompact = compact.match(
    /(\d{1,2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)(\d{4})/,
  );
  if (mCompact) {
    const dd = Number(mCompact[1]);
    const mm = MONTHS[mCompact[2]!];
    const yyyy = Number(mCompact[3]);
    if (mm && dd >= 1 && dd <= 31 && yyyy >= 1900 && yyyy <= 2100) {
      return {
        iso: `${yyyy}-${mm}-${String(dd).padStart(2, "0")}`,
        ambiguous: false,
      };
    }
  }

  // e.g. "11 JAN 2026" or "14 MAY/MAI 1988" (handles O->0, I->1 in digits)
  const mText = s.match(
    /(\d{1,2})\s+([A-Z]{3,4})(?:\/[A-Z]{2,5})?\s+(\d{4})/,
  );
  if (mText) {
    const dd = Number(mText[1]);
    const mm = MONTHS[mText[2]!];
    const yyyy = Number(mText[3]);
    if (mm && dd >= 1 && dd <= 31 && yyyy >= 1900 && yyyy <= 2100) {
      return {
        iso: `${yyyy}-${mm}-${String(dd).padStart(2, "0")}`,
        ambiguous: false,
      };
    }
  }

  // ISO YYYY-MM-DD
  const mIso = s.match(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
  if (mIso) {
    const yyyy = Number(mIso[1]);
    const mm = Number(mIso[2]);
    const dd = Number(mIso[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return {
        iso: `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`,
        ambiguous: false,
      };
    }
  }

  // Numeric DD/MM/YYYY vs MM/DD/YYYY
  const mNum = s.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (mNum) {
    const a = Number(mNum[1]);
    const b = Number(mNum[2]);
    const yyyy = Number(mNum[3]);
    if (a > 12 && b >= 1 && b <= 12 && a <= 31) {
      return {
        iso: `${yyyy}-${String(b).padStart(2, "0")}-${String(a).padStart(2, "0")}`,
        ambiguous: false,
      };
    }
    if (b > 12 && a >= 1 && a <= 12 && b <= 31) {
      return {
        iso: `${yyyy}-${String(a).padStart(2, "0")}-${String(b).padStart(2, "0")}`,
        ambiguous: false,
      };
    }
    if (a >= 1 && a <= 12 && b >= 1 && b <= 12) {
      return {
        iso: `${yyyy}-${String(b).padStart(2, "0")}-${String(a).padStart(2, "0")}`,
        ambiguous: a !== b,
      };
    }
  }

  return null;
}

function cleanLabelValue(v: string): string {
  return v
    .replace(/^[\s:.\-|\\/_=]+/, "")
    .replace(/[\s\-_|\\/=]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanHumanName(v: string): string {
  // Remove obvious leading/trailing OCR noise, keep only letters, spaces, dots, hyphens, apostrophes
  let cleaned = v
    .replace(/[^A-Za-z.\-'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Strip leading isolated single-letter lowercase OCR artifacts (e.g. "i Sa" -> "Sa", "l MD" -> "MD")
  cleaned = cleaned.replace(/^(?:[a-z]\s+)+(?=[A-Za-z]{2,})/g, "").trim();
  // Strip trailing isolated single-letter noise after full words (e.g. "HOSSAIN l" -> "HOSSAIN")
  cleaned = cleaned.replace(/\s+[a-z]$/g, "").trim();
  // Drop isolated single uppercase consonant artifacts at boundaries (preserve rare "A ")
  return cleaned
    .replace(/^(?:[A-Z]\s+)+(?=[A-Z]{2,})/, (m) => (m.trim() === "A" ? m : ""))
    .replace(/\s+/g, " ")
    .trim();
}

function isFragmentedOcrName(v: string): boolean {
  const tokens = v.toUpperCase().replace(/[^A-Z\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return false;
  const short = tokens.filter((token) => token.length <= 2).length;
  return short >= Math.ceil(tokens.length * 0.6);
}

function isPlausibleHumanName(v: string): boolean {
  if (!v || v.length < 2) return false;
  if (/\d/.test(v)) return false;
  if (!/[A-Za-z]{2,}/.test(v)) return false;
  if (isFragmentedOcrName(v)) return false;
  const tokens = v.toUpperCase().replace(/[^A-Z\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (tokens.length >= 2 && tokens.every((token) => token.length <= 2)) return false;
  return true;
}

function isDateLikeString(v: string): boolean {
  const s = v.toUpperCase();
  return (
    /\d{1,2}\s*(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s*\d{2,4}/.test(s) ||
    /\d{4}-\d{2}-\d{2}/.test(s) ||
    /\d{2}[\/\-]\d{2}[\/\-]\d{4}/.test(s)
  );
}

type LabelMatch = {
  key: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  rowIdx: number;
};

type VisualRow = {
  yCenter: number;
  y0: number;
  y1: number;
  words: OcrWordBox[];
  text: string;
};

function clusterWordsIntoRows(words: OcrWordBox[]): VisualRow[] {
  if (!words.length) return [];
  const sorted = [...words].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
  const heights = sorted.map((w) => Math.max(8, w.y1 - w.y0)).sort((a, b) => a - b);
  const medianH = heights[Math.floor(heights.length / 2)] || 18;
  const tol = Math.max(8, medianH * 0.58);

  const rows: VisualRow[] = [];
  for (const w of sorted) {
    const cy = (w.y0 + w.y1) / 2;
    const target = rows.find((r) => Math.abs(r.yCenter - cy) <= tol);
    if (target) {
      target.words.push(w);
      target.y0 = Math.min(target.y0, w.y0);
      target.y1 = Math.max(target.y1, w.y1);
      target.yCenter =
        target.words.reduce((sum, item) => sum + (item.y0 + item.y1) / 2, 0) /
        target.words.length;
    } else {
      rows.push({ yCenter: cy, y0: w.y0, y1: w.y1, words: [w], text: w.text });
    }
  }
  for (const r of rows) {
    r.words.sort((a, b) => a.x0 - b.x0);
    r.text = r.words.map((w) => w.text).join(" ");
  }
  return rows.sort((a, b) => a.yCenter - b.yCenter);
}

const BIO_LABEL_PATTERNS: Array<{ key: string; re: RegExp }> = [
  { key: "previousPassportNumber", re: /previous\s*passport(?:\s*no\.?|\s*number)?/i },
  { key: "issuingCountryCode", re: /country\s*code/i },
  { key: "passportNumber", re: /passport\s*(?:no\.?|number)/i },
  { key: "passportType", re: /\b(?:passport\s*)?type\b/i },
  { key: "surname", re: /\bsurname\b/i },
  { key: "givenName", re: /\bgiven\s*names?\b/i },
  { key: "fullName", re: /\bfull\s*name\b/i },
  { key: "nationality", re: /\bnationality\b/i },
  { key: "personalNumber", re: /personal\s*(?:no\.?|number)/i },
  { key: "nationalId", re: /\b(?:national\s*id(?:\s*no\.?)?|nid(?:\s*no\.?)?)\b/i },
  { key: "dateOfBirth", re: /date\s*of\s*birth/i },
  { key: "placeOfBirth", re: /place\s*of\s*birth/i },
  { key: "gender", re: /\b(?:sex|gender)\b/i },
  { key: "passportIssueDate", re: /date\s*of\s*issue/i },
  { key: "issuingAuthority", re: /issuing\s*(?:authority|office)/i },
  { key: "passportExpiryDate", re: /date\s*of\s*expiry/i },
];

function findBioLabelsInRows(rows: VisualRow[]): LabelMatch[] {
  const found: LabelMatch[] = [];
  for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
    const row = rows[rowIdx]!;
    // Build offset index mapping from row string to word bboxes
    const parts: Array<{ word: OcrWordBox; start: number; end: number }> = [];
    let cursor = 0;
    for (const w of row.words) {
      if (cursor > 0) cursor += 1;
      const start = cursor;
      cursor += w.text.length;
      parts.push({ word: w, start, end: cursor });
    }
    const rowText = row.words.map((w) => w.text).join(" ");

    // Track matched character intervals so "Passport No" doesn't double-match "Previous Passport No"
    const occupied: Array<[number, number]> = [];
    for (const pat of BIO_LABEL_PATTERNS) {
      const m = pat.re.exec(rowText);
      if (!m) continue;
      const mStart = m.index;
      const mEnd = m.index + m[0].length;
      const overlaps = occupied.some(([os, oe]) => mStart < oe && mEnd > os);
      if (overlaps) continue;
      occupied.push([mStart, mEnd]);

      const spanWords = parts
        .filter((p) => p.end > mStart && p.start < mEnd)
        .map((p) => p.word);
      if (!spanWords.length) continue;

      found.push({
        key: pat.key,
        x0: Math.min(...spanWords.map((w) => w.x0)),
        x1: Math.max(...spanWords.map((w) => w.x1)),
        y0: Math.min(...spanWords.map((w) => w.y0)),
        y1: Math.max(...spanWords.map((w) => w.y1)),
        rowIdx,
      });
    }
  }
  return found;
}

/**
 * Spatial 2D Field Extractor for Bio-Data Page:
 * Uses exact (x, y) word boxes so multi-column BD/ICAO layouts NEVER bleed horizontally across columns!
 */
export function extractBioFieldsFromBoxes(
  rawWords: OcrWordBox[],
  pageWidth: number,
  pageHeight: number,
): Partial<OcrExtractedFields> {
  if (!rawWords.length || pageWidth < 100 || pageHeight < 80) return {};

  // Strip vertical perforated noise & portrait face zone glyphs & MRZ lines at bottom
  const words = rawWords.filter((w) => {
    const cx = (w.x0 + w.x1) / 2;
    const cy = (w.y0 + w.y1) / 2;
    const ww = w.x1 - w.x0;
    const wh = w.y1 - w.y0;
    if (cy > pageHeight * 0.9) return false;
    if (cy > pageHeight * 0.74) {
      const compact = w.text.replace(/\s+/g, "");
      if (compact.includes("<") || /^[A-Z0-9<]{18,}$/.test(compact)) return false;
    }
    if (cx < pageWidth * 0.08 && wh > ww * 1.4) return false; // Left vertical perforation
    if (cx < pageWidth * 0.30 && cy > pageHeight * 0.19 && cy < pageHeight * 0.73) return false; // Portrait area
    if (cx > pageWidth * 0.85 && cy > pageHeight * 0.25) return false; // Far-right ghost portrait / flag emblem
    if (/^[|_\\/\[\]{}()~•·]+$/.test(w.text)) return false;
    return true;
  });

  const rows = clusterWordsIntoRows(words);
  const labels = findBioLabelsInRows(rows);
  if (labels.length < 1) return {};

  const heights = words.map((w) => Math.max(8, w.y1 - w.y0)).sort((a, b) => a - b);
  const lineH = heights[Math.floor(heights.length / 2)] || 18;

  const isLabelWord = (w: OcrWordBox): boolean =>
    labels.some(
      (lb) =>
        Math.abs((w.y0 + w.y1) / 2 - (lb.y0 + lb.y1) / 2) <= lineH * 0.75 &&
        w.x0 >= lb.x0 - 8 &&
        w.x1 <= lb.x1 + 8,
    );

  const values: Record<string, string> = {};

  for (const lb of labels) {
    // 1. Horizontal corridor right boundary = nearest label to the right on the same visual row
    const rightNeighbors = labels
      .filter((o) => o !== lb && Math.abs(o.y0 - lb.y0) <= lineH * 1.1 && o.x0 > lb.x1)
      .sort((a, b) => a.x0 - b.x0);
    const colRightX = rightNeighbors.length ? rightNeighbors[0]!.x0 - Math.max(6, pageWidth * 0.012) : pageWidth * 0.88;
    const colLeftX = Math.max(pageWidth * 0.25, lb.x0 - Math.max(12, pageWidth * 0.025));

    // 2. Vertical stop boundary = nearest label below in overlapping x-band (or same row +1..+2 labels)
    const belowLabels = labels
      .filter(
        (o) =>
          o.y0 > lb.y1 + lineH * 0.25 &&
          o.x0 < colRightX &&
          o.x1 > colLeftX,
      )
      .sort((a, b) => a.y0 - b.y0);
    const stopBelowY = belowLabels.length
      ? belowLabels[0]!.y0 - 2
      : Math.min(pageHeight * 0.76, lb.y1 + lineH * 2.8);

    // Candidate A: Stacked value words directly below label within [colLeftX, colRightX]
    const stackedWords = words
      .filter((w) => {
        if (isLabelWord(w)) return false;
        const wcx = (w.x0 + w.x1) / 2;
        const wcy = (w.y0 + w.y1) / 2;
        return (
          wcy > lb.y1 + 1 &&
          wcy < stopBelowY &&
          wcx >= colLeftX &&
          w.x0 <= colRightX
        );
      })
      .sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

    // Candidate B: Inline right-hand words on the SAME visual row before rightNeighbor
    const inlineWords = words
      .filter((w) => {
        if (isLabelWord(w)) return false;
        const wcy = (w.y0 + w.y1) / 2;
        const lcy = (lb.y0 + lb.y1) / 2;
        return (
          Math.abs(wcy - lcy) <= lineH * 0.65 &&
          w.x0 >= lb.x1 + 2 &&
          w.x1 <= colRightX
        );
      })
      .sort((a, b) => a.x0 - b.x0);

    // Filter out residual Bengali label tokens printed directly above/below English labels (high non-ASCII or empty after strip)
    const cleanTokens = (arr: OcrWordBox[]) =>
      arr
        .map((w) => w.text.replace(/[^\x20-\x7E]/g, "").trim())
        .filter((t) => t.length > 0 && !/^(?:P<|\/)$/.test(t));

    const stackedText = cleanLabelValue(cleanTokens(stackedWords).join(" "));
    const inlineText = cleanLabelValue(cleanTokens(inlineWords).join(" "));
    // Inline right-hand values (when present inside this column corridor) belong to this exact label row,
    // avoiding bleed from next-row values below empty right columns!
    const rawVal = inlineText || stackedText;
    if (rawVal && !values[lb.key]) {
      values[lb.key] = rawVal;
    }
  }

  const out: Partial<OcrExtractedFields> = {};

  if (values.passportType) {
    const pt = values.passportType.toUpperCase().replace(/[^A-Z]/g, "");
    if (/^(?:P|PA|PD|PM|PO|PR|PS|PT|DP|OP)$/.test(pt)) out.passportType = pt;
  }

  if (values.issuingCountryCode) {
    const code = values.issuingCountryCode.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);
    if (isValidIsoCountryCode(code)) out.issuingCountryCode = code;
  }

  if (values.passportNumber) {
    const pp = values.passportNumber.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (/^[A-Z0-9]{6,10}$/.test(pp) && !isDateLikeString(values.passportNumber)) {
      out.passportNumber = pp;
    }
  }

  if (values.surname) {
    const sn = cleanHumanName(values.surname);
    if (isPlausibleHumanName(sn)) out.surname = sn;
  }

  if (values.givenName) {
    const gn = cleanHumanName(values.givenName);
    if (isPlausibleHumanName(gn)) out.givenName = gn;
  }

  if (values.fullName) {
    const fn = cleanHumanName(values.fullName);
    if (isPlausibleHumanName(fn)) out.fullNameRaw = fn;
  }

  if (values.nationality) {
    const natClean = cleanLabelValue(values.nationality).replace(/[^\x20-\x7E]/g, "");
    const known = lookupCountryFromNationalityText(natClean);
    if (known.valid) {
      out.nationality = known.nationality;
    } else if (/^[A-Za-z][A-Za-z\s]{3,28}$/.test(natClean) && !/\d/.test(natClean)) {
      out.nationality = natClean;
    }
  }

  if (values.personalNumber) {
    const pn = values.personalNumber.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (pn.length >= 6 && pn.length <= 20 && !isDateLikeString(values.personalNumber)) {
      out.personalNumber = pn;
    }
  }

  if (values.nationalId) {
    const nid = values.nationalId.toUpperCase().replace(/[^A-Z0-9-]/g, "");
    if (nid.length >= 6) out.nationalId = nid;
  }

  if (values.dateOfBirth) {
    const parsed = parseFlexiblePassportDate(values.dateOfBirth);
    if (parsed) out.dob = parsed;
  }

  if (values.passportIssueDate) {
    const parsed = parseFlexiblePassportDate(values.passportIssueDate);
    if (parsed) out.issueDate = parsed;
  }

  if (values.passportExpiryDate) {
    const parsed = parseFlexiblePassportDate(values.passportExpiryDate);
    if (parsed) out.expiryDate = parsed;
  }

  if (values.gender) {
    const gx = values.gender.toUpperCase().replace(/[^A-Z]/g, "");
    if (gx.startsWith("M")) out.gender = "male";
    else if (gx.startsWith("F")) out.gender = "female";
    else if (gx.startsWith("X") || gx.startsWith("O")) out.gender = "other";
  }

  if (values.placeOfBirth) {
    // Strip stray numeric tokens & punctuation from Place of Birth
    const pob = cleanHumanName(values.placeOfBirth.replace(/\b\d{4,}\b/g, " "));
    if (isPlausibleHumanName(pob) && pob.length >= 3) out.placeOfBirth = pob;
  }

  if (values.issuingAuthority) {
    // Remove accidental leading/trailing date fragment if column boundary drifted
    let auth = values.issuingAuthority
      .replace(/\b\d{1,2}\s+(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s+\d{4}\b/gi, "")
      .replace(/\bDIPI([A-Z]{3,16})\b/g, "DIP/$1")
      .replace(/[^\w\s/\-,.]/g, " ");
    auth = cleanLabelValue(auth);
    if (auth.length >= 3 && !isDateLikeString(auth)) out.issuingAuthority = auth;
  }

  if (values.previousPassportNumber) {
    const prevRaw = values.previousPassportNumber.trim();
    const prevClean = prevRaw.toUpperCase().replace(/[^A-Z0-9]/g, "");
    // Strictly reject dates mistaken for previous passport number (e.g. RO411APR1970, 11APR1970)
    if (
      prevClean.length >= 5 &&
      prevClean.length <= 12 &&
      !isDateLikeString(prevRaw) &&
      !/(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\d{2,4}/.test(prevClean) &&
      /\d{4,}/.test(prevClean) &&
      prevClean !== out.passportNumber &&
      prevClean !== out.personalNumber
    ) {
      out.previousPassportNumber = prevClean;
    }
  }

  return out;
}

/**
 * Spatial 2D Extractor for Personal Data & Emergency Contact Page:
 * Uses Y-split around Emergency Contact anchor and left-label vs right-value X columns!
 */
export function extractPersonalFieldsFromBoxes(
  rawWords: OcrWordBox[],
  pageWidth: number,
): Partial<OcrExtractedFields> {
  if (!rawWords.length || pageWidth < 100) return {};

  // Strip vertical dotted perforation passport number on far left & barcode on far right
  const words = rawWords.filter((w) => {
    const cx = (w.x0 + w.x1) / 2;
    const ww = w.x1 - w.x0;
    const wh = w.y1 - w.y0;
    if (cx < pageWidth * 0.16 && (wh > ww * 1.3 || /^\d+$/.test(w.text))) return false;
    if (cx > pageWidth * 0.80) return false;
    return true;
  });

  const rows = clusterWordsIntoRows(words);
  const emergencyRowIdx = rows.findIndex(
    (r) => !/personal\s*data/i.test(r.text) && /emergency\s*contact/i.test(r.text),
  );
  const valueStartDefault = pageWidth * 0.31;

  const extractRowPair = (slice: VisualRow[], labelRe: RegExp): { value: string; rowIdx: number } => {
    for (let i = 0; i < slice.length; i++) {
      const row = slice[i]!;
      const labelMatch = labelRe.exec(row.text);
      if (!labelMatch) continue;
      // Locate X end of the label words
      let labelEndX = 0;
      let acc = "";
      for (const w of row.words) {
        acc = acc ? `${acc} ${w.text}` : w.text;
        labelEndX = w.x1;
        if (labelRe.test(acc)) break;
      }
      const valWords = row.words.filter((w) => w.x0 > Math.max(labelEndX + 4, valueStartDefault * 0.82));
      const val = cleanLabelValue(valWords.map((w) => w.text).join(" "));
      if (val) return { value: val, rowIdx: i };
    }
    return { value: "", rowIdx: -1 };
  };

  const upperRows = emergencyRowIdx >= 0 ? rows.slice(0, emergencyRowIdx) : rows;
  const lowerRows = emergencyRowIdx >= 0 ? rows.slice(emergencyRowIdx + 1) : [];

  const out: Partial<OcrExtractedFields> = {};

  const pName = extractRowPair(upperRows, /^name\b/i).value;
  if (pName) {
    const cn = cleanHumanName(pName);
    if (isPlausibleHumanName(cn)) {
      out.fullNameRaw = cn;
      out.personalFullNameRaw = cn;
    }
  }

  const father = extractRowPair(upperRows, /father'?s?\s*name/i).value;
  if (father) {
    const cf = cleanHumanName(father);
    if (isPlausibleHumanName(cf)) out.fatherName = cf;
  }

  const mother = extractRowPair(upperRows, /mother'?s?\s*name/i).value;
  if (mother) {
    const cm = cleanHumanName(mother);
    if (isPlausibleHumanName(cm)) out.motherName = cm;
  }

  const guardian = extractRowPair(upperRows, /legal\s*guardian'?s?\s*name/i).value;
  if (guardian) {
    const cg = cleanHumanName(guardian);
    if (isPlausibleHumanName(cg)) out.legalGuardianName = cg;
  }

  const spouse = extractRowPair(upperRows, /spouse'?s?\s*name/i).value;
  if (spouse) {
    const cs = cleanHumanName(spouse);
    if (isPlausibleHumanName(cs)) out.spouseName = cs;
  }

  // Multiline Permanent Address in upperRows
  const permStart = extractRowPair(upperRows, /permanent\s*address/i);
  if (permStart.rowIdx >= 0) {
    const addrParts: string[] = [permStart.value];
    for (let j = permStart.rowIdx + 1; j < upperRows.length; j++) {
      const nextRow = upperRows[j]!;
      if (/^(?:name|father|mother|legal|spouse|emergency)/i.test(nextRow.text)) break;
      const rightWords = nextRow.words.filter((w) => w.x0 >= valueStartDefault * 0.85);
      const lineText = cleanLabelValue(rightWords.map((w) => w.text).join(" "));
      if (lineText) addrParts.push(lineText);
    }
    const joined = cleanLabelValue(addrParts.join(" ").replace(/[=]+/g, " "));
    if (joined.length >= 4) out.permanentAddress = joined;
  }

  // Lower Zone: Emergency Contact
  if (lowerRows.length > 0) {
    const emName = extractRowPair(lowerRows, /^(?:emergency\s*contact\s*)?name\b/i).value;
    if (emName) {
      const cen = cleanHumanName(emName);
      if (isPlausibleHumanName(cen)) out.emergencyName = cen;
    }

    const rel = extractRowPair(lowerRows, /relationship/i).value;
    if (rel) {
      const cleanRel = rel.replace(/[^A-Za-z\s/-]/g, " ").replace(/\s+/g, " ").trim();
      if (cleanRel.length >= 2) out.emergencyRel = cleanRel;
    }

    const addrStart = extractRowPair(lowerRows, /^address\b/i);
    if (addrStart.rowIdx >= 0) {
      const emAddrParts: string[] = [addrStart.value];
      for (let j = addrStart.rowIdx + 1; j < lowerRows.length; j++) {
        const nextRow = lowerRows[j]!;
        if (/telephone|phone|mobile/i.test(nextRow.text)) break;
        const rightWords = nextRow.words.filter((w) => w.x0 >= valueStartDefault * 0.85);
        const lineText = cleanLabelValue(rightWords.map((w) => w.text).join(" "));
        if (lineText) emAddrParts.push(lineText);
      }
      const joined = cleanLabelValue(emAddrParts.join(" "));
      if (joined.length >= 4) out.emergencyAddress = joined;
    }

    const phone = extractRowPair(lowerRows, /(?:telephone|phone)(?:\s*no\.?)?/i).value;
    if (phone) {
      const cleanedPhone = phone.replace(/[^+\d]/g, "");
      if (cleanedPhone.length >= 8) out.emergencyPhone = cleanedPhone;
    }
  }

  return out;
}

function cleanLineFallbackValue(v: string): string {
  return cleanLabelValue(v);
}

function extractInlineOrNextLine(
  lines: string[],
  labelRegex: RegExp,
  stopLabels: RegExp,
): string {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const match = line.match(labelRegex);
    if (!match) continue;
    const after = cleanLineFallbackValue(line.slice((match.index || 0) + match[0].length));
    const stopIdx = after.search(stopLabels);
    const trimmed = stopIdx >= 0 ? cleanLineFallbackValue(after.slice(0, stopIdx)) : after;
    if (trimmed && trimmed !== ":" && !/^[/\-]+$/.test(trimmed)) {
      return trimmed;
    }
    const nextLine = lines[i + 1]?.trim() || "";
    if (
      nextLine &&
      !stopLabels.test(nextLine) &&
      !/(?:address|telephone|phone|mobile)/i.test(nextLine)
    ) {
      return cleanLineFallbackValue(nextLine);
    }
  }
  return "";
}

function lettersOnly(value: string): string {
  return value.toUpperCase().replace(/[^A-Z]/g, "");
}

function normalizeCapturedPhone(raw: string): string {
  let compact = raw.trim().replace(/[^\d+oO]/g, "");
  if (/^[oO]880/.test(compact)) compact = `+${compact.slice(1)}`;
  if (/^8801\d{9}$/.test(compact)) compact = `+${compact}`;
  if (/^\+8801\d{9}$/.test(compact)) return compact;
  if (/^01[3-9]\d{8}$/.test(compact)) return compact;
  if (/^\+\d{8,15}$/.test(compact)) return compact;
  return "";
}

function isPhoneLine(line: string): boolean {
  const compact = line.replace(/[^\d+oO]/g, "");
  return /^(?:\+|o|O)?8801\d{9}$/.test(compact) || /^01[3-9]\d{8}$/.test(compact);
}

function looksLikeAddressLine(line: string): boolean {
  return /\d/.test(line) && /[A-Za-z]/.test(line) && line.replace(/[^A-Za-z0-9]/g, "").length >= 6;
}

/**
 * Bangladesh personal-data pages often print Permanent Address and the
 * emergency block without reliable label spacing. Read those blocks from
 * label anchors and stop before the next address or telephone.
 */
export function extractSecondaryContactBlocks(rawText: string): Partial<OcrExtractedFields> {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const out: Partial<OcrExtractedFields> = {};
  const headerIdx = lines.findIndex((line) => /personal\s*da+ta/i.test(line));
  if (headerIdx >= 0) {
    const nameLine = lines.slice(headerIdx + 1).find((line) => /^[A-Za-z]{6,}$/.test(line.replace(/[^A-Za-z]/g, "")) && !/address|telephone|guardian/i.test(line));
    if (nameLine && /^[A-Za-z]+$/.test(nameLine.replace(/[^A-Za-z]/g, ""))) {
      out.personalFullNameRaw = nameLine.replace(/[^A-Za-z]/g, "");
    }
  }
  const addressIdx = lines.findIndex((line) =>
    /(?:p?ermanent|manent)\s*address/i.test(line),
  );
  if (addressIdx < 0) return out;

  const addressLine = lines[addressIdx]!;
  const inline = addressLine.replace(/^.*?(?:p?ermanent|manent)\s*address\s*:?\s*/i, "").trim();
  const permanentParts: string[] = [];
  if (inline && !isPhoneLine(inline)) permanentParts.push(inline);
  let cursor = addressIdx + 1;
  let closedLocality = /DHAKA\b|\b\d{4}\b/i.test(inline);
  for (; cursor < lines.length; cursor++) {
    const line = lines[cursor]!;
    if (isPhoneLine(line)) break;
    if (/^(?:emergency|telephone|phone|relationship)\b/i.test(line)) break;
    if (
      closedLocality &&
      looksLikeAddressLine(line) &&
      /^\d{1,4}[./-]/.test(line)
    ) {
      break;
    }
    if (!/\d/.test(line) && line.replace(/[^A-Za-z]/g, "").length < 8) continue;
    permanentParts.push(line);
    if (/DHAKA\b/i.test(line) || /\b\d{4}\b/.test(line)) closedLocality = true;
  }
  const permanent = permanentParts.join(", ").replace(/\s+/g, " ").replace(/,\s*,/g, ", ").trim();
  if (permanent.length >= 8) out.permanentAddress = permanent;

  const emergencyParts: string[] = [];
  for (; cursor < lines.length; cursor++) {
    const line = lines[cursor]!;
    if (isPhoneLine(line)) {
      const phone = normalizeCapturedPhone(line);
      if (phone) out.emergencyPhone = phone;
      break;
    }
    if (/^(?:telephone|phone|mobile)\b/i.test(line)) continue;
    if (looksLikeAddressLine(line) || /DHAKA|ROAD|FLAT|HOUSE|TOWER/i.test(line)) {
      emergencyParts.push(line);
    }
  }
  const emergency = emergencyParts.join(", ").replace(/\s+/g, " ").trim();
  if (emergency.length >= 8) out.emergencyAddress = emergency;

  return out;
}

function namesEqualIgnoringFiller(printed: string, mrz: string): string {
  const left = lettersOnly(printed);
  const right = lettersOnly(mrz);
  if (!left || !right || left === right) return preferSpacedName(printed, mrz);
  const shorter = left.length < right.length ? left : right;
  const longer = left.length < right.length ? right : left;
  const keep = left.length < right.length ? printed : mrz;
  if (longer.length !== shorter.length + 1 || shorter.length < 6) return "";
  let i = 0;
  let skipped = "";
  for (const ch of longer) {
    if (i < shorter.length && ch === shorter[i]) {
      i += 1;
    } else if (!skipped && "KLA".includes(ch)) {
      skipped = ch;
    } else {
      return "";
    }
  }
  return i === shorter.length && skipped ? keep : "";
}

function reconcileGivenName(mrzGiven: string, personalFull: string, surname: string): string {
  const stemSource = lettersOnly(personalFull);
  const surnameLetters = lettersOnly(surname);
  if (!stemSource || !surnameLetters || !stemSource.endsWith(surnameLetters)) return "";
  if (stemSource.length <= surnameLetters.length + 2) return "";
  const stem = stemSource.slice(0, stemSource.length - surnameLetters.length);
  const words = mrzGiven.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  const compact = lettersOnly(words.join(""));
  if (compact === stem) return words.join(" ");
  if (
    (compact === `${stem}K` || compact === `${stem}L` || compact === `${stem}A`) &&
    words[words.length - 1]!.length > 2
  ) {
    const trimmed = [...words];
    trimmed[trimmed.length - 1] = trimmed[trimmed.length - 1]!.slice(0, -1);
    return trimmed.join(" ");
  }
  return "";
}

const ALL_STOP_LABELS =
  /\b(?:Type|Country\s*Code|Passport\s*No\.?|Passport\s*Number|Surname|Given\s*Names?|Nationality|Personal\s*No\.?|National\s*ID|Date\s*of\s*Birth|Previous\s*Passport|Sex|Gender|Place\s*of\s*Birth|Date\s*of\s*Issue|Issuing\s*Authority|Date\s*of\s*Expiry|Father'?s?\s*Name|Mother'?s?\s*Name|Legal\s*Guardian'?s?\s*Name|Spouse'?s?\s*Name|Permanent\s*Address|Address|Emergency\s*Contact|Telephone|Relationship)\b/i;

export function parseOcrLabeledFields(rawText: string): OcrExtractedFields {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const fullNameRaw = cleanHumanName(
    extractInlineOrNextLine(lines, /\bFull\s*Name\b\s*:?/i, ALL_STOP_LABELS),
  );
  const surname = cleanHumanName(
    extractInlineOrNextLine(lines, /\bSurname(?:\/Nom)?\b\s*:?/i, ALL_STOP_LABELS),
  );
  const givenName = cleanHumanName(
    extractInlineOrNextLine(lines, /\bGiven\s*Names?(?:\/Prenoms)?\b\s*:?/i, ALL_STOP_LABELS),
  );
  const passportTypeRaw = extractInlineOrNextLine(
    lines,
    /\b(?:Passport\s*)?Type\b\s*:?/i,
    ALL_STOP_LABELS,
  )
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  const passportType = /^(?:P|PA|PD|PM|PO|PR|PS|PT|DP|OP)$/.test(passportTypeRaw) ? passportTypeRaw : "";

  const rawCode = extractInlineOrNextLine(lines, /\bCountry\s*Code\b\s*:?/i, ALL_STOP_LABELS)
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 3);
  const issuingCountryCode = isValidIsoCountryCode(rawCode) ? rawCode : "";

  const passportNumberRaw = extractInlineOrNextLine(
    lines,
    /\b(?<!Previous\s)Passport\s*(?:No\.?|Number)\b\s*:?/i,
    ALL_STOP_LABELS,
  );
  const nationalityRaw = extractInlineOrNextLine(lines, /\bNationality\b\s*:?/i, ALL_STOP_LABELS);
  const knownNat = lookupCountryFromNationalityText(nationalityRaw);
  const nationality = knownNat.valid
    ? knownNat.nationality
    : /^[A-Za-z][A-Za-z\s]{3,28}$/.test(nationalityRaw) && !/\d/.test(nationalityRaw)
      ? nationalityRaw
      : "";

  const dobRaw = extractInlineOrNextLine(lines, /\bDate\s*of\s*Birth\b\s*:?/i, ALL_STOP_LABELS);
  const issueRaw = extractInlineOrNextLine(lines, /\bDate\s*of\s*Issue\b\s*:?/i, ALL_STOP_LABELS);
  const expiryRaw = extractInlineOrNextLine(lines, /\bDate\s*of\s*Expiry\b\s*:?/i, ALL_STOP_LABELS);
  const sexRaw = extractInlineOrNextLine(lines, /\b(?:Sex|Gender)(?:\/Sexe)?\b\s*:?/i, ALL_STOP_LABELS).toUpperCase();
  const placeOfBirthRaw = extractInlineOrNextLine(lines, /\bPlace\s*of\s*Birth\b\s*:?/i, ALL_STOP_LABELS);
  const placeOfBirth = cleanHumanName(placeOfBirthRaw.replace(/\b\d{4,}\b/g, " "));

  const personalNumber = extractInlineOrNextLine(
    lines,
    /\bPersonal\s*(?:No\.?|Number)\b\s*:?/i,
    ALL_STOP_LABELS,
  ).replace(/[^A-Z0-9-]/gi, "");
  const nationalId = extractInlineOrNextLine(
    lines,
    /\b(?:National\s*ID(?:\s*No\.?)?|NID(?:\s*No\.?)?)\b\s*:?/i,
    ALL_STOP_LABELS,
  ).replace(/[^A-Z0-9-]/gi, "");

  const authRaw = extractInlineOrNextLine(
    lines,
    /\bIssuing\s*(?:Authority|Office)\b\s*:?/i,
    ALL_STOP_LABELS,
  )
    .replace(/\b\d{1,2}\s+(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s+\d{4}\b/gi, "")
    .trim();
  const issuingAuthority = !isDateLikeString(authRaw) ? authRaw : "";

  const prevRaw = extractInlineOrNextLine(
    lines,
    /\bPrevious\s*Passport(?:\s*No\.?)?\b\s*:?/i,
    ALL_STOP_LABELS,
  );
  const prevClean = prevRaw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const previousPassportNumber =
    prevClean.length >= 5 &&
    prevClean.length <= 12 &&
    !isDateLikeString(prevRaw) &&
    !/(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\d{2,4}/.test(prevClean) &&
    /\d{4,}/.test(prevClean)
      ? prevClean
      : "";

  const fatherName = cleanHumanName(
    extractInlineOrNextLine(lines, /\bFather'?s?\s*Name\b\s*:?/i, ALL_STOP_LABELS),
  );
  const motherName = cleanHumanName(
    extractInlineOrNextLine(lines, /\bMother'?s?\s*Name\b\s*:?/i, ALL_STOP_LABELS),
  );
  const legalGuardianName = cleanHumanName(
    extractInlineOrNextLine(lines, /\bLegal\s*Guardian'?s?\s*Name\b\s*:?/i, ALL_STOP_LABELS),
  );
  const spouseName = cleanHumanName(
    extractInlineOrNextLine(lines, /\bSpouse'?s?\s*Name\b\s*:?/i, ALL_STOP_LABELS),
  );
  const permanentAddress = extractInlineOrNextLine(
    lines,
    /\bPermanent\s*Address\b\s*:?/i,
    ALL_STOP_LABELS,
  );
  const emergencyName = cleanHumanName(
    extractInlineOrNextLine(lines, /\bEmergency\s*Contact(?:\s*Name)?\b\s*:?/i, ALL_STOP_LABELS),
  );
  const emergencyRel = extractInlineOrNextLine(
    lines,
    /\bRelationship\b\s*:?/i,
    ALL_STOP_LABELS,
  )
    .replace(/[^A-Za-z\s/-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const emergencyPhoneRaw = extractInlineOrNextLine(
    lines,
    /\b(?:Emergency\s*)?(?:Telephone|Phone)(?:\s*No\.?)?\b\s*:?/i,
    ALL_STOP_LABELS,
  );

  const passportNumber = passportNumberRaw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const gender: "male" | "female" | "other" | "" = sexRaw.startsWith("M")
    ? "male"
    : sexRaw.startsWith("F")
      ? "female"
      : sexRaw.startsWith("X") || sexRaw.startsWith("O")
        ? "other"
        : "";

  const out: OcrExtractedFields = {
    fullNameRaw: isPlausibleHumanName(fullNameRaw) ? fullNameRaw : "",
    personalFullNameRaw: "",
    surname: isPlausibleHumanName(surname) ? surname : "",
    givenName: isPlausibleHumanName(givenName) ? givenName : "",
    passportType,
    issuingCountryCode,
    passportNumber: /^[A-Z0-9]{6,10}$/.test(passportNumber) ? passportNumber : "",
    nationality,
    dob: parseFlexiblePassportDate(dobRaw),
    issueDate: parseFlexiblePassportDate(issueRaw),
    expiryDate: parseFlexiblePassportDate(expiryRaw),
    gender,
    placeOfBirth: isPlausibleHumanName(placeOfBirth) ? placeOfBirth : "",
    personalNumber: /^[A-Z0-9-]{6,20}$/.test(personalNumber) ? personalNumber : "",
    nationalId,
    issuingAuthority: issuingAuthority || (/(\bDIP\/[A-Z]{3,15}\b)/i.exec(rawText)?.[1]?.toUpperCase() || ""),
    previousPassportNumber,
    fatherName: isPlausibleHumanName(fatherName) ? fatherName : "",
    motherName: isPlausibleHumanName(motherName) ? motherName : "",
    spouseName: isPlausibleHumanName(spouseName) ? spouseName : "",
    legalGuardianName: isPlausibleHumanName(legalGuardianName) ? legalGuardianName : "",
    permanentAddress,
    emergencyName: isPlausibleHumanName(emergencyName) ? emergencyName : "",
    emergencyRel,
    emergencyAddress: "",
    emergencyPhone:
      normalizeCapturedPhone(emergencyPhoneRaw) ||
      (/EMERGENCY[\s\S]{0,400}(\+?\d{10,15}|\b01\d{9}\b)/i.exec(rawText)?.[1] || ""),
  };

  const secondary = extractSecondaryContactBlocks(rawText);
  if (secondary.personalFullNameRaw) out.personalFullNameRaw = secondary.personalFullNameRaw;
  if (secondary.permanentAddress) out.permanentAddress = secondary.permanentAddress;
  if (secondary.emergencyAddress) out.emergencyAddress = secondary.emergencyAddress;
  if (secondary.emergencyPhone) out.emergencyPhone = secondary.emergencyPhone;
  if (out.legalGuardianName && /address|\d{3,}|road|dhaka/i.test(out.legalGuardianName)) {
    out.legalGuardianName = "";
  }
  return out;
}

/**
 * Label-less visual fallback for low-resolution scans where tiny printed field labels
 * cannot be OCR'd cleanly, while dates (DD MMM YYYY), issuing offices (DIP/...),
 * and mobile/emergency phones remain readable. Never invents data.
 */
export function extractVisualFallbackFields(opts: {
  bioText: string;
  personalText: string;
  mrz: ParsedMrz | null;
  current: OcrExtractedFields;
}): OcrExtractedFields {
  const { bioText, personalText, mrz, current } = opts;
  const out = { ...current };

  // 1. Chronological unambiguous DD MMM YYYY dates from Bio page (DOB < IssueDate < ExpiryDate)
  const dateMatches = Array.from(
    bioText
      .toUpperCase()
      .matchAll(/\b(\d{1,2}\s*(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\s*\d{4})\b/g),
  );
  const parsedDates: Array<{ iso: string }> = [];
  const seenIso = new Set<string>();
  for (const m of dateMatches) {
    const p = parseFlexiblePassportDate(m[1]!);
    if (p && !p.ambiguous && !seenIso.has(p.iso)) {
      seenIso.add(p.iso);
      parsedDates.push({ iso: p.iso });
    }
  }
  parsedDates.sort((a, b) => a.iso.localeCompare(b.iso));

  const mrzDob = mrz?.dateOfBirth || "";
  const mrzExp = mrz?.passportExpiryDate || "";
  if (!out.dob && parsedDates.length >= 1) {
    const nowYear = new Date().getFullYear();
    const earliest = parsedDates[0]!;
    if (Number(earliest.iso.slice(0, 4)) <= nowYear - 1) {
      out.dob = { iso: earliest.iso, ambiguous: false };
    }
  }
  if (!out.expiryDate && parsedDates.length >= 2) {
    const latest = parsedDates[parsedDates.length - 1]!;
    const minRef = mrzDob || out.dob?.iso || "";
    if (!minRef || latest.iso > minRef) {
      out.expiryDate = { iso: latest.iso, ambiguous: false };
    }
  }
  if (!out.issueDate && parsedDates.length >= 2) {
    const lowerBound = mrzDob || out.dob?.iso || "1900-01-01";
    const upperBound = mrzExp || out.expiryDate?.iso || "2100-12-31";
    const mid = parsedDates.find((d) => d.iso > lowerBound && d.iso < upperBound);
    if (mid) {
      out.issueDate = { iso: mid.iso, ambiguous: false };
    }
  }

  // 2. Issuing authority (e.g. DIP/DHAKA) from Bio text
  if (!out.issuingAuthority) {
    const dipMatch = bioText.toUpperCase().match(/\bDIP\/([A-Z]{3,16})\b|\bDIPI([A-Z]{3,16})\b/);
    if (dipMatch) {
      out.issuingAuthority = `DIP/${dipMatch[1] || dipMatch[2]}`;
    }
  }

  // 3. Emergency phone from Personal Data text (only if not already found)
  if (!out.emergencyPhone && personalText) {
    const phoneMatch = personalText.match(/(?:\+?8801\d{9}|\b01[3-9]\d{8}\b)/);
    if (phoneMatch) {
      out.emergencyPhone = phoneMatch[0]!;
    }
  }

  return out;
}

export function mergeExtractedFields(
  primary: Partial<OcrExtractedFields>,
  secondary: Partial<OcrExtractedFields>,
): OcrExtractedFields {
  const pickStr = (a?: string, b?: string) => (a && a.trim() ? a.trim() : b?.trim() || "");
  return {
    fullNameRaw: pickStr(primary.fullNameRaw, secondary.fullNameRaw),
    personalFullNameRaw: pickStr(primary.personalFullNameRaw, secondary.personalFullNameRaw),
    surname: pickStr(primary.surname, secondary.surname),
    givenName: pickStr(primary.givenName, secondary.givenName),
    passportType: pickStr(primary.passportType, secondary.passportType),
    issuingCountryCode: pickStr(primary.issuingCountryCode, secondary.issuingCountryCode),
    passportNumber: pickStr(primary.passportNumber, secondary.passportNumber),
    nationality: pickStr(primary.nationality, secondary.nationality),
    dob: primary.dob || secondary.dob || null,
    issueDate: primary.issueDate || secondary.issueDate || null,
    expiryDate: primary.expiryDate || secondary.expiryDate || null,
    gender: primary.gender || secondary.gender || "",
    placeOfBirth: pickStr(primary.placeOfBirth, secondary.placeOfBirth),
    personalNumber: pickStr(primary.personalNumber, secondary.personalNumber),
    nationalId: pickStr(primary.nationalId, secondary.nationalId),
    issuingAuthority: pickStr(primary.issuingAuthority, secondary.issuingAuthority),
    previousPassportNumber: pickStr(primary.previousPassportNumber, secondary.previousPassportNumber),
    fatherName: pickStr(primary.fatherName, secondary.fatherName),
    motherName: pickStr(primary.motherName, secondary.motherName),
    spouseName: pickStr(primary.spouseName, secondary.spouseName),
    legalGuardianName: pickStr(primary.legalGuardianName, secondary.legalGuardianName),
    permanentAddress: pickStr(primary.permanentAddress, secondary.permanentAddress),
    emergencyName: pickStr(primary.emergencyName, secondary.emergencyName),
    emergencyRel: pickStr(primary.emergencyRel, secondary.emergencyRel),
    emergencyAddress: pickStr(primary.emergencyAddress, secondary.emergencyAddress),
    emergencyPhone: pickStr(primary.emergencyPhone, secondary.emergencyPhone),
  };
}

function normStr(s: string) {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function preferSpacedName(printed: string, mrz: string): string {
  if (printed.includes(" ") || !mrz.includes(" ")) return printed;
  return normStr(printed) === normStr(mrz) ? mrz : printed;
}

/**
 * Detect whether a printed OCR name read is clearly a glare/truncation fragment relative to a clean MRZ name
 * (e.g. printed "i Sa" / "Sa" when MRZ reads "MD SAZZAD", or mixed lowercase fragments in uppercase names).
 * Returns false for genuine clean spelling disagreements like "JONATHAN" vs "JOHNATAN".
 */
function isDegradedNameVsMrz(ocrVal: string, mrzVal: string): boolean {
  const oTrim = ocrVal.trim();
  const mTrim = mrzVal.trim();
  if (!oTrim || !mTrim) return false;
  const oCleanAlpha = oTrim.replace(/[^A-Za-z]/g, "");
  const mCleanAlpha = mTrim.replace(/[^A-Za-z]/g, "");
  if (!oCleanAlpha || !mCleanAlpha) return true;

  const hasMixedLowerNoise = /[A-Z][a-z]+/.test(oTrim) && !/^(?:Md|Mr|Ms|Dr)\.?$/i.test(oTrim);
  const oWords = oTrim.toUpperCase().replace(/[^A-Z\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  const mWords = mTrim.toUpperCase().replace(/[^A-Z\s]/g, " ").trim().split(/\s+/).filter(Boolean);

  // If printed OCR is strictly shorter (< 62% of MRZ) and either fewer words or fragmented lowercase noise
  if (oCleanAlpha.length < mCleanAlpha.length * 0.62) {
    if (hasMixedLowerNoise) return true;
    const allTokensPartialMatchMrz = oWords.every((ow) =>
      ow.length >= 2 ? mWords.some((mw) => mw.includes(ow)) : true,
    );
    if (allTokensPartialMatchMrz) return true;
  }
  return false;
}

/**
 * Dedicated fast printed Surname + Given Name extractor for small cropped name-band re-OCR.
 */
export function extractNameStripFields(
  rawWords: OcrWordBox[],
): { surname: string; givenName: string } {
  const rows = clusterWordsIntoRows(rawWords);
  let surname = "";
  let givenName = "";
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (!surname && /\bsurname\b/i.test(r.text)) {
      const inline = cleanHumanName(r.text.replace(/.*\bsurname(?:\/nom)?\b[:\s]*/i, ""));
      if (isPlausibleHumanName(inline)) {
        surname = inline;
      } else if (i + 1 < rows.length && !/\bgiven\b/i.test(rows[i + 1]!.text)) {
        const nextVal = cleanHumanName(rows[i + 1]!.text);
        if (isPlausibleHumanName(nextVal)) surname = nextVal;
      }
    }
    if (!givenName && /\bgiven\s*names?\b/i.test(r.text)) {
      const inline = cleanHumanName(r.text.replace(/.*\bgiven\s*names?(?:\/prenoms)?\b[:\s]*/i, ""));
      if (isPlausibleHumanName(inline)) {
        givenName = inline;
      } else if (i + 1 < rows.length && !/\bnationality|personal|birth\b/i.test(rows[i + 1]!.text)) {
        const nextVal = cleanHumanName(rows[i + 1]!.text);
        if (isPlausibleHumanName(nextVal)) givenName = nextVal;
      }
    }
  }
  return { surname, givenName };
}

/**
 * Check if an MRZ name differs from printed OCR ONLY by a separator '<' glyph misread
 * as leading 'K'/'L' on a token (e.g. "<ISLAM" read as "<KISLAM" -> "KISLAM").
 * Real conflicts (different spellings/names) still return false.
 */
function namesAgreeModuloChevronArtifact(mrzName: string, ocrName: string): boolean {
  const mWords = mrzName.toUpperCase().replace(/[^A-Z ]/g, " ").trim().split(/\s+/).filter(Boolean);
  const oWords = ocrName.toUpperCase().replace(/[^A-Z ]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (!mWords.length || mWords.length !== oWords.length) return false;
  let artifactCount = 0;
  for (let i = 0; i < mWords.length; i++) {
    const mw = mWords[i]!;
    const ow = oWords[i]!;
    if (mw === ow) continue;
    if ((mw === `K${ow}` || mw === `L${ow}`) && ow.length >= 2) {
      artifactCount += 1;
      continue;
    }
    return false;
  }
  return artifactCount > 0;
}

export function mergeAndCrossValidate(opts: {
  mrz: ParsedMrz | null;
  ocr: OcrExtractedFields;
  ocrConfidence: number;
  pageCount: number;
}): ExtractedPassportResult {
  const { mrz, ocr, ocrConfidence } = opts;
  const reviewMetadata: Record<string, FieldMetadata> = {};

  function resolveText(
    key: string,
    mrzVal: string | undefined | null,
    ocrVal: string | undefined | null,
    mrzCheckPassed = false,
    preferOcrOnConflict = false,
  ): string {
    const m = (mrzVal || "").trim();
    const o = (ocrVal || "").trim();
    if (m && o) {
      if (
        normStr(m) === normStr(o) ||
        (preferOcrOnConflict && namesAgreeModuloChevronArtifact(m, o))
      ) {
        reviewMetadata[key] = {
          status: mrzCheckPassed ? "validated" : "extracted",
          source: "both",
          confidence: mrzCheckPassed ? 0.98 : 0.88,
        };
        return o;
      }
      if (normStr(m).includes(normStr(o)) || normStr(o).includes(normStr(m))) {
        reviewMetadata[key] = {
          status: mrzCheckPassed ? "extracted" : "needs_review",
          source: "both",
          confidence: mrzCheckPassed ? 0.85 : 0.62,
          note: "Partial match between printed text and MRZ. Please confirm.",
          candidates: [o, m],
        };
        return preferOcrOnConflict ? o : o.length >= m.length ? o : m;
      }
      reviewMetadata[key] = {
        status: "conflicting",
        source: "both",
        confidence: 0.45,
        note: `Printed OCR ("${o}") differs from MRZ ("${m}"). Please verify.`,
        candidates: [o, m],
      };
      // For fields backed by a numeric check digit (passport no), prefer checked MRZ; for un-checked names, keep printed visual spelling when clearer
      return preferOcrOnConflict ? o : mrzCheckPassed ? m : o;
    }
    if (m) {
      reviewMetadata[key] = {
        status: mrzCheckPassed ? "validated" : "needs_review",
        source: "mrz",
        confidence: mrzCheckPassed ? 0.93 : 0.58,
        note: mrzCheckPassed ? undefined : "MRZ check could not be confirmed; verify manually.",
      };
      return m;
    }
    if (o) {
      reviewMetadata[key] = {
        status: ocrConfidence >= 65 ? "extracted" : "needs_review",
        source: "ocr",
        confidence: Math.round(ocrConfidence) / 100,
        note: ocrConfidence >= 65 ? undefined : "Low OCR confidence; please review.",
      };
      return o;
    }
    reviewMetadata[key] = { status: "not_detected", source: "none", confidence: 0 };
    return "";
  }

  const passportNumber = resolveText(
    "passportNumber",
    mrz?.passportNumber,
    ocr.passportNumber,
    Boolean(mrz?.checks.passportNumberValid),
  ).toUpperCase();

  const personalFullClean = (ocr.personalFullNameRaw || "").trim();
  const mrzFullClean = mrz?.checks.nameClean ? mrz.fullName : "";
  const personalMatchesMrz = Boolean(
    personalFullClean &&
      mrzFullClean &&
      (normStr(personalFullClean) === normStr(mrzFullClean) ||
        namesAgreeModuloChevronArtifact(mrzFullClean, personalFullClean)),
  );

  // MRZ names have NO check digit, so prefer clean visual spelling when printed & MRZ differ slightly;
  // however NEVER replace clean multi-word MRZ with a hologram-degraded OCR fragment (like "i Sa" vs "MD SAZZAD"),
  // and auto-resolve via Personal Data + MRZ 2-of-3 quorum when Personal Data page confirms MRZ!
  function resolveNamePart(key: "givenName" | "surname", mrzPart?: string, ocrPart?: string): string {
    const m = (mrzPart || "").trim();
    let o = (ocrPart || "").trim();
    if (mrz?.issuingCountryCode) {
      const ccRe = new RegExp(`(?:^|\\s)${mrz.issuingCountryCode}(?=\\s|$)`, "i");
      const stripped = o.replace(ccRe, " ").replace(/\s+/g, " ").trim();
      if (stripped && normStr(stripped) === normStr(m)) {
        o = stripped;
      }
    }
    // Strip leaked 3-letter ISO country code suffix when OCR spans into the Country Code column
    o = o.replace(/\s+(?:BGD|SAU|PAK|IND|GBR|USA|ARE|MYS|QAT|KWT|OMN)$/i, "").trim();
    const cleanMrz = Boolean(mrz?.checks.nameClean && m);
    if (m && o && cleanMrz && isFragmentedOcrName(o)) {
      o = "";
    }
    if (m && !o) {
      reviewMetadata[key] = {
        status: cleanMrz ? "extracted" : "needs_review",
        source: "mrz",
        confidence: cleanMrz ? 0.9 : 0.55,
        note: "Printed name was unreadable. Value taken from the MRZ for confirmation.",
      };
      return m;
    }
    if (m && o) {
      if (normStr(m) === normStr(o) || namesAgreeModuloChevronArtifact(m, o)) {
        reviewMetadata[key] = {
          status: cleanMrz ? "validated" : "extracted",
          source: "both",
          confidence: cleanMrz ? 0.98 : 0.88,
        };
        return preferSpacedName(o, m);
      }
      if (personalMatchesMrz && cleanMrz) {
        reviewMetadata[key] = {
          status: "validated",
          source: "both",
          confidence: 0.96,
        };
        return m;
      }
      if (cleanMrz && isDegradedNameVsMrz(o, m)) {
        reviewMetadata[key] = {
          status: "needs_review",
          source: "mrz",
          confidence: 0.78,
          note: `Printed ${key === "givenName" ? "given name" : "surname"} partially obscured ("${o}"); populated from MRZ ("${m}") for confirmation.`,
          candidates: [m, o],
        };
        return m;
      }
      return resolveText(key, m, o, cleanMrz, true);
    }
    return resolveText(key, m, o, cleanMrz, true);
  }

  const reconciledGiven = reconcileGivenName(
    mrz?.givenName || "",
    ocr.personalFullNameRaw || ocr.fullNameRaw || "",
    mrz?.surname || ocr.surname || "",
  );
  const givenName = resolveNamePart(
    "givenName",
    reconciledGiven || mrz?.givenName,
    reconciledGiven || ocr.givenName,
  );
  const surname = resolveNamePart("surname", mrz?.surname, ocr.surname);

  // Full name cross-check across Personal Data Name, Bio Given+Surname, and clean MRZ Name
  const bioCombinedName = [givenName, surname].filter(Boolean).join(" ").trim();
  const ocrFull = personalMatchesMrz
    ? personalFullClean
    : ocr.fullNameRaw || bioCombinedName;
  const mrzFull = mrzFullClean;

  let fullName = "";
  const fillerResolved = mrzFull && ocrFull ? namesEqualIgnoringFiller(ocrFull, mrzFull) : "";
  if (mrzFull && ocrFull && fillerResolved) {
    fullName = fillerResolved;
    reviewMetadata.fullName = {
      status: "validated",
      source: "both",
      confidence: 0.96,
    };
  } else if (mrzFull && ocrFull) {
    if (normStr(mrzFull) === normStr(ocrFull) || namesAgreeModuloChevronArtifact(mrzFull, ocrFull)) {
      fullName = preferSpacedName(ocrFull, mrzFull);
      reviewMetadata.fullName = {
        status: "validated",
        source: "both",
        confidence: 0.98,
      };
    } else if (isDegradedNameVsMrz(ocrFull, mrzFull)) {
      fullName = mrzFull;
      reviewMetadata.fullName = {
        status: "needs_review",
        source: "mrz",
        confidence: 0.78,
        note: `Printed name partially obscured ("${ocrFull}"); populated from MRZ ("${mrzFull}") for confirmation.`,
        candidates: [mrzFull, ocrFull],
      };
    } else if (normStr(mrzFull).includes(normStr(ocrFull)) || normStr(ocrFull).includes(normStr(mrzFull))) {
      fullName = ocrFull.length >= mrzFull.length ? ocrFull : mrzFull;
      reviewMetadata.fullName = {
        status: "needs_review",
        source: "both",
        confidence: 0.72,
        note: `MRZ name ("${mrzFull}") partially matches printed name ("${ocrFull}").`,
        candidates: [ocrFull, mrzFull],
      };
    } else {
      // Real disagreement between two clean full spellings -> flag genuine conflict
      fullName = ocrFull;
      reviewMetadata.fullName = {
        status: "conflicting",
        source: "both",
        confidence: 0.45,
        note: `Printed name ("${ocrFull}") conflicts with MRZ ("${mrzFull}").`,
        candidates: [ocrFull, mrzFull],
      };
    }
  } else if (ocrFull) {
    fullName = ocrFull;
    reviewMetadata.fullName = {
      status: ocrConfidence >= 65 ? "extracted" : "needs_review",
      source: "ocr",
      confidence: Math.round(ocrConfidence) / 100,
    };
  } else if (mrzFull) {
    fullName = mrzFull;
    reviewMetadata.fullName = {
      status: "extracted",
      source: "mrz",
      confidence: 0.88,
    };
  } else {
    reviewMetadata.fullName = { status: "not_detected", source: "none", confidence: 0 };
  }

  // Dates & logical validation
  const nowIso = new Date().toISOString().slice(0, 10);

  let dateOfBirth = "";
  if (mrz?.dateOfBirth && ocr.dob?.iso) {
    if (mrz.dateOfBirth === ocr.dob.iso) {
      dateOfBirth = mrz.dateOfBirth;
      reviewMetadata.dateOfBirth = {
        status: mrz.checks.dobValid ? "validated" : "extracted",
        source: "both",
        confidence: mrz.checks.dobValid ? 0.99 : 0.85,
      };
    } else if (mrz.checks.dobValid && mrz.checks.compositeValid && ocrConfidence < 68) {
      dateOfBirth = mrz.dateOfBirth;
      reviewMetadata.dateOfBirth = {
        status: "extracted",
        source: "mrz",
        confidence: 0.9,
        note: "Confirmed via DOB & composite MRZ check digits over low-confidence visual text.",
      };
    } else {
      dateOfBirth = mrz.checks.dobValid ? mrz.dateOfBirth : ocr.dob.iso;
      reviewMetadata.dateOfBirth = {
        status: "conflicting",
        source: "both",
        confidence: 0.4,
        note: `Printed DOB (${ocr.dob.iso}) differs from MRZ (${mrz.dateOfBirth}).`,
        candidates: [ocr.dob.iso, mrz.dateOfBirth],
      };
    }
  } else if (mrz?.dateOfBirth) {
    dateOfBirth = mrz.dateOfBirth;
    reviewMetadata.dateOfBirth = {
      status: mrz.checks.dobValid ? "validated" : "needs_review",
      source: "mrz",
      confidence: mrz.checks.dobValid ? 0.94 : 0.55,
      note: mrz.checks.dobValid ? undefined : "DOB MRZ check digit invalid.",
    };
  } else if (ocr.dob) {
    if (ocr.dob.ambiguous) {
      reviewMetadata.dateOfBirth = {
        status: "needs_review",
        source: "ocr",
        confidence: 0.4,
        note: `Ambiguous date format detected (${ocr.dob.iso}). Please enter manually.`,
      };
    } else {
      dateOfBirth = ocr.dob.iso;
      reviewMetadata.dateOfBirth = { status: "extracted", source: "ocr", confidence: 0.8 };
    }
  } else {
    reviewMetadata.dateOfBirth = { status: "not_detected", source: "none", confidence: 0 };
  }

  if (dateOfBirth && dateOfBirth >= nowIso) {
    reviewMetadata.dateOfBirth = {
      status: "needs_review",
      source: reviewMetadata.dateOfBirth?.source || "ocr",
      confidence: 0.35,
      note: "Extracted Date of Birth is not in the past. Verify manually.",
    };
  }

  let passportExpiryDate = "";
  if (mrz?.passportExpiryDate && ocr.expiryDate?.iso) {
    if (mrz.passportExpiryDate === ocr.expiryDate.iso) {
      passportExpiryDate = mrz.passportExpiryDate;
      reviewMetadata.passportExpiryDate = {
        status: mrz.checks.expiryValid ? "validated" : "extracted",
        source: "both",
        confidence: mrz.checks.expiryValid ? 0.99 : 0.85,
      };
    } else if (mrz.checks.expiryValid && mrz.checks.compositeValid && ocrConfidence < 68) {
      passportExpiryDate = mrz.passportExpiryDate;
      reviewMetadata.passportExpiryDate = {
        status: "extracted",
        source: "mrz",
        confidence: 0.9,
        note: "Confirmed via Expiry & composite MRZ check digits over low-confidence visual text.",
      };
    } else {
      passportExpiryDate = mrz.checks.expiryValid ? mrz.passportExpiryDate : ocr.expiryDate.iso;
      reviewMetadata.passportExpiryDate = {
        status: "conflicting",
        source: "both",
        confidence: 0.4,
        note: `Printed Expiry (${ocr.expiryDate.iso}) differs from MRZ (${mrz.passportExpiryDate}).`,
        candidates: [ocr.expiryDate.iso, mrz.passportExpiryDate],
      };
    }
  } else if (mrz?.passportExpiryDate) {
    passportExpiryDate = mrz.passportExpiryDate;
    reviewMetadata.passportExpiryDate = {
      status: mrz.checks.expiryValid ? "validated" : "needs_review",
      source: "mrz",
      confidence: mrz.checks.expiryValid ? 0.94 : 0.55,
      note: mrz.checks.expiryValid ? undefined : "Expiry MRZ check digit invalid.",
    };
  } else if (ocr.expiryDate && !ocr.expiryDate.ambiguous) {
    passportExpiryDate = ocr.expiryDate.iso;
    reviewMetadata.passportExpiryDate = { status: "extracted", source: "ocr", confidence: 0.78 };
  } else {
    reviewMetadata.passportExpiryDate = { status: "not_detected", source: "none", confidence: 0 };
  }

  let passportIssueDate = "";
  if (ocr.issueDate && !ocr.issueDate.ambiguous) {
    const logicalOk =
      (!passportExpiryDate || ocr.issueDate.iso <= passportExpiryDate) &&
      (!dateOfBirth || ocr.issueDate.iso > dateOfBirth);
    passportIssueDate = ocr.issueDate.iso;
    reviewMetadata.passportIssueDate = {
      status: logicalOk ? "extracted" : "needs_review",
      source: "ocr",
      confidence: logicalOk ? 0.85 : 0.4,
      note: logicalOk ? undefined : "Issue date conflicts with DOB or Expiry date ordering.",
    };
  } else {
    reviewMetadata.passportIssueDate = {
      status: ocr.issueDate?.ambiguous ? "needs_review" : "not_detected",
      source: ocr.issueDate ? "ocr" : "none",
      confidence: ocr.issueDate ? 0.4 : 0,
      note: ocr.issueDate?.ambiguous ? "Ambiguous numeric issue date format." : undefined,
    };
  }

  // Gender
  let gender: "male" | "female" | "other" = "male";
  if (mrz?.gender && ocr.gender && mrz.gender !== ocr.gender) {
    gender = mrz.gender;
    reviewMetadata.gender = {
      status: "conflicting",
      source: "both",
      confidence: 0.5,
      note: `MRZ sex (${mrz.gender}) differs from printed (${ocr.gender}).`,
    };
  } else if (mrz?.gender || ocr.gender) {
    gender = (mrz?.gender || ocr.gender) as "male" | "female" | "other";
    reviewMetadata.gender = {
      status: mrz?.gender && ocr.gender ? "validated" : "extracted",
      source: mrz?.gender && ocr.gender ? "both" : mrz?.gender ? "mrz" : "ocr",
      confidence: mrz?.gender ? 0.95 : 0.85,
    };
  } else {
    reviewMetadata.gender = { status: "not_detected", source: "none", confidence: 0 };
  }

  // Strict ISO Country & Nationality validation (no arbitrary 3-letter codes or "Afr 32 /")
  const ocrCodeValid = isValidIsoCountryCode(ocr.issuingCountryCode);
  const mrzCodeValid = Boolean(mrz?.checks.issuingCountryValid);
  const issuingCountryCode =
    (ocrCodeValid ? ocr.issuingCountryCode : "") ||
    (mrzCodeValid ? mrz!.issuingCountryCode : "");

  const countryInfo = mapIsoCountryCode(issuingCountryCode);
  const issuingCountry = countryInfo.valid ? countryInfo.country : "";

  if (issuingCountryCode) {
    const agreed = ocrCodeValid && mrzCodeValid && ocr.issuingCountryCode === mrz?.issuingCountryCode;
    const conflict = ocrCodeValid && mrzCodeValid && ocr.issuingCountryCode !== mrz?.issuingCountryCode;
    reviewMetadata.issuingCountryCode = conflict
      ? {
          status: "conflicting",
          source: "both",
          confidence: 0.45,
          note: `Printed code (${ocr.issuingCountryCode}) differs from MRZ (${mrz?.issuingCountryCode}).`,
        }
      : {
          status: agreed ? "validated" : "extracted",
          source: agreed ? "both" : ocrCodeValid ? "ocr" : "mrz",
          confidence: agreed ? 0.98 : 0.86,
        };
  } else {
    reviewMetadata.issuingCountryCode = { status: "not_detected", source: "none", confidence: 0 };
  }

  const mrzNat = mrz?.checks.nationalityValid ? mrz.nationality : "";
  const ocrNatInfo = lookupCountryFromNationalityText(ocr.nationality);
  const ocrNat = ocrNatInfo.valid ? ocrNatInfo.nationality : ocr.nationality;

  let nationality = "";
    if (mrzNat && ocrNat) {
    if (normStr(mrzNat) === normStr(ocrNat) || nationalitiesEquivalent(mrzNat, ocrNat)) {
      nationality = ocrNat;
      reviewMetadata.nationality = { status: "validated", source: "both", confidence: 0.98 };
    } else {
      nationality = mrzNat;
      reviewMetadata.nationality = {
        status: "conflicting",
        source: "both",
        confidence: 0.5,
        note: `Printed nationality ("${ocrNat}") differs from MRZ ("${mrzNat}").`,
      };
    }
  } else if (mrzNat || ocrNat) {
    nationality = mrzNat || ocrNat;
    reviewMetadata.nationality = {
      status: mrzNat ? "validated" : "extracted",
      source: mrzNat ? "mrz" : "ocr",
      confidence: mrzNat ? 0.92 : 0.8,
    };
  } else if (countryInfo.valid && countryInfo.nationality) {
    nationality = countryInfo.nationality;
    reviewMetadata.nationality = {
      status: "needs_review",
      source: "ocr",
      confidence: 0.65,
      note: "Derived from Issuing Country Code. Verify Nationality matches passport.",
    };
  } else {
    reviewMetadata.nationality = { status: "not_detected", source: "none", confidence: 0 };
  }

  const personalNumber = resolveText(
    "personalNumber",
    mrz?.personalNumber,
    ocr.personalNumber,
    Boolean(mrz?.checks.personalNumberValid),
  );
  const nationalId = resolveText("nationalId", undefined, ocr.nationalId, false);
  const placeOfBirth = resolveText("placeOfBirth", undefined, ocr.placeOfBirth, false);
  const fatherName = resolveText("fatherName", undefined, ocr.fatherName, false);
  const motherName = resolveText("motherName", undefined, ocr.motherName, false);
  const spouseName = resolveText("spouseName", undefined, ocr.spouseName, false);
  const issuingAuthority = resolveText("issuingAuthority", undefined, ocr.issuingAuthority, false);
  const previousPassportNumber = resolveText(
    "previousPassportNumber",
    undefined,
    ocr.previousPassportNumber,
    false,
  );
  const passportType = resolveText("passportType", mrz?.passportType, ocr.passportType, Boolean(mrz?.passportType));
  const address = resolveText("address", undefined, ocr.permanentAddress, false);

  // Additional Passport Information ONLY for secondary non-dedicated fields (NO DUPLICATION of dedicated fields!)
  const additionalPassportData: AdditionalPassportItem[] = [];
  const secPage = opts.pageCount > 1 ? 2 : 1;

  if (ocr.legalGuardianName) {
    additionalPassportData.push({
      key: "legalGuardianName",
      label: "Legal Guardian's Name",
      value: ocr.legalGuardianName,
      page: secPage,
      confidence: 0.8,
      status: "extracted",
    });
  }
  if (ocr.emergencyName) {
    additionalPassportData.push({
      key: "emergencyContactName",
      label: "Emergency Contact Name",
      value: ocr.emergencyName,
      page: secPage,
      confidence: 0.82,
      status: "extracted",
    });
  }
  if (ocr.emergencyRel) {
    additionalPassportData.push({
      key: "emergencyRelationship",
      label: "Emergency Contact Relationship",
      value: ocr.emergencyRel,
      page: secPage,
      confidence: 0.82,
      status: "extracted",
    });
  }
  if (ocr.emergencyAddress) {
    additionalPassportData.push({
      key: "emergencyAddress",
      label: "Emergency Contact Address",
      value: ocr.emergencyAddress,
      page: secPage,
      confidence: 0.8,
      status: "extracted",
    });
  }
  if (ocr.emergencyPhone) {
    additionalPassportData.push({
      key: "emergencyPhone",
      label: "Emergency Contact Telephone",
      value: ocr.emergencyPhone,
      page: secPage,
      confidence: 0.85,
      status: "extracted",
    });
  }

  // Enforce critical MRZ check-digit flags even when printed & MRZ glyphs agree on corrupted digits
  if (mrz?.detected) {
    if (!mrz.checks.passportNumberValid && reviewMetadata.passportNumber && reviewMetadata.passportNumber.status !== "conflicting") {
      reviewMetadata.passportNumber = {
        ...reviewMetadata.passportNumber,
        status: "needs_review",
        note: "MRZ passport check digit failed — verify passport number carefully.",
      };
    }
    if (mrz.dateOfBirth && !mrz.checks.dobValid && reviewMetadata.dateOfBirth && reviewMetadata.dateOfBirth.status !== "conflicting") {
      reviewMetadata.dateOfBirth = {
        ...reviewMetadata.dateOfBirth,
        status: "needs_review",
        note: "MRZ DOB check digit failed — verify birth date.",
      };
    }
    if (mrz.passportExpiryDate && !mrz.checks.expiryValid && reviewMetadata.passportExpiryDate && reviewMetadata.passportExpiryDate.status !== "conflicting") {
      reviewMetadata.passportExpiryDate = {
        ...reviewMetadata.passportExpiryDate,
        status: "needs_review",
        note: "MRZ expiry check digit failed — verify expiry date.",
      };
    }
  }

  // Tally accurate summary statistics & non-all-or-nothing evaluation
  const metaList = Object.values(reviewMetadata);
  const validatedCount = metaList.filter((m) => m.status === "validated").length;
  const extractedCount = metaList.filter((m) => m.status === "extracted").length;
  const reviewCount = metaList.filter((m) => m.status === "needs_review").length;
  const conflictCount = metaList.filter((m) => m.status === "conflicting").length;
  const populatedCount = validatedCount + extractedCount + reviewCount + conflictCount;

  const criticalKeys = ["passportNumber", "fullName", "dateOfBirth", "passportExpiryDate"];
  const criticalHits = [passportNumber, fullName, dateOfBirth, passportExpiryDate].filter(Boolean).length;
  const hasCriticalConflict = criticalKeys.some(
    (k) => reviewMetadata[k]?.status === "conflicting" || reviewMetadata[k]?.status === "needs_review",
  );
  const hasCoreConflict =
    conflictCount > 0 ||
    reviewMetadata.nationality?.status === "conflicting" ||
    reviewMetadata.issuingCountryCode?.status === "conflicting" ||
    Boolean(mrz?.detected && !mrz.checks.allValid);

  // Never discard usable partial fields because another field failed or remained missing
  let extractionStatus: ExtractedPassportResult["extractionStatus"] = "failed";
  let statusMessage =
    "Unable to read this passport clearly. Upload a clearer image or enter the details manually.";

  if (criticalHits === 4 && !hasCriticalConflict && !hasCoreConflict) {
    extractionStatus = "success";
    statusMessage = "Scan Successful — please review the extracted fields.";
  } else if (criticalHits >= 1 || populatedCount >= 2 || additionalPassportData.length >= 1) {
    extractionStatus = "partial";
    statusMessage = "Partial Scan — Review Required. Usable fields were auto-filled; verify highlighted fields before saving.";
  }

  let validationStatus: ExtractedPassportResult["validationStatus"] = "failed";
  if (mrz?.checks.allValid && !hasCriticalConflict && !hasCoreConflict) {
    validationStatus = "mrz_validated";
  } else if (mrz?.detected) {
    validationStatus = "mrz_partial";
  } else if (criticalHits >= 1) {
    validationStatus = "ocr_only";
  }

  return {
    extractionStatus,
    validationStatus,
    statusMessage,
    summaryStats: {
      validatedCount,
      extractedCount,
      reviewCount,
      conflictCount,
    },
    mrz,
    fields: {
      fullName,
      givenName,
      surname,
      passportNumber,
      passportType: passportType || "P",
      issuingCountry,
      issuingCountryCode,
      issuingAuthority,
      nationality: nationality || "",
      dateOfBirth,
      passportIssueDate,
      passportExpiryDate,
      gender,
      placeOfBirth,
      fatherName,
      motherName,
      spouseName,
      personalNumber,
      nationalId,
      previousPassportNumber,
      address,
    },
    reviewMetadata,
    additionalPassportData,
    detectedEmergencyPhone: ocr.emergencyPhone || undefined,
  };
}
