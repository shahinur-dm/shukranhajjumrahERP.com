import type { ParsedMrz } from "./mrz";
import { mapIsoCountryCode } from "./mrz";

export type FieldReviewStatus =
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
};

export type AdditionalPassportItem = {
  key: string;
  label: string;
  value: string;
  page?: number;
  confidence?: number;
  status: FieldReviewStatus;
};

export type ExtractedPassportResult = {
  extractionStatus: "success" | "partial" | "failed";
  validationStatus: "mrz_validated" | "mrz_partial" | "ocr_only" | "failed";
  statusMessage: string;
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
  JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06",
  JUL: "07", AUG: "08", SEP: "09", SEPT: "09", OCT: "10", NOV: "11", DEC: "12",
};

export function parseFlexiblePassportDate(raw: string): { iso: string; ambiguous: boolean } | null {
  const s = String(raw || "").toUpperCase().replace(/[,]/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;

  // e.g. 14 MAY 1988 or 14 MAY/MAI 1988
  const mText = s.match(/(\d{1,2})\s+([A-Z]{3,4})(?:\/[A-Z]{2,5})?\s+(\d{4})/);
  if (mText) {
    const dd = Number(mText[1]);
    const mm = MONTHS[mText[2]!];
    const yyyy = Number(mText[3]);
    if (mm && dd >= 1 && dd <= 31 && yyyy >= 1900 && yyyy <= 2100) {
      return { iso: `${yyyy}-${mm}-${String(dd).padStart(2, "0")}`, ambiguous: false };
    }
  }

  // ISO YYYY-MM-DD
  const mIso = s.match(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
  if (mIso) {
    const yyyy = Number(mIso[1]);
    const mm = Number(mIso[2]);
    const dd = Number(mIso[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return { iso: `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`, ambiguous: false };
    }
  }

  // Numeric DD/MM/YYYY vs MM/DD/YYYY
  const mNum = s.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (mNum) {
    const a = Number(mNum[1]);
    const b = Number(mNum[2]);
    const yyyy = Number(mNum[3]);
    if (a > 12 && b >= 1 && b <= 12 && a <= 31) {
      return { iso: `${yyyy}-${String(b).padStart(2, "0")}-${String(a).padStart(2, "0")}`, ambiguous: false };
    }
    if (b > 12 && a >= 1 && a <= 12 && b <= 31) {
      return { iso: `${yyyy}-${String(a).padStart(2, "0")}-${String(b).padStart(2, "0")}`, ambiguous: false };
    }
    if (a >= 1 && a <= 12 && b >= 1 && b <= 12) {
      // Strictly flag ambiguous numeric DD/MM vs MM/DD rather than silently guessing
      return { iso: `${yyyy}-${String(b).padStart(2, "0")}-${String(a).padStart(2, "0")}`, ambiguous: a !== b };
    }
  }

  return null;
}

function cleanLabelValue(v: string): string {
  return v
    .replace(/^[\s:.\-]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractInlineOrNextLine(lines: string[], labelRegex: RegExp, stopLabels: RegExp): string {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const match = line.match(labelRegex);
    if (!match) continue;
    const after = cleanLabelValue(line.slice((match.index || 0) + match[0].length));
    // Stop before next inline label if two fields sit on one horizontal row (e.g. "Sex: M Place of Birth: DHAKA")
    const stopIdx = after.search(stopLabels);
    const trimmed = stopIdx >= 0 ? cleanLabelValue(after.slice(0, stopIdx)) : after;
    if (trimmed && trimmed !== ":" && !/^[/\-]+$/.test(trimmed)) {
      return trimmed;
    }
    const nextLine = lines[i + 1]?.trim() || "";
    if (nextLine && !stopLabels.test(nextLine)) {
      return cleanLabelValue(nextLine);
    }
  }
  return "";
}

const ALL_STOP_LABELS = /\b(?:Type|Country\s*Code|Passport\s*No\.?|Passport\s*Number|Surname|Given\s*Names?|Nationality|Personal\s*No\.?|National\s*ID|Date\s*of\s*Birth|Previous\s*Passport|Sex|Gender|Place\s*of\s*Birth|Date\s*of\s*Issue|Issuing\s*Authority|Date\s*of\s*Expiry|Father'?s?\s*Name|Mother'?s?\s*Name|Spouse'?s?\s*Name|Permanent\s*Address|Address|Emergency\s*Contact|Telephone|Relationship)\b/i;

export function parseOcrLabeledFields(rawText: string) {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const fullNameRaw = extractInlineOrNextLine(lines, /\bFull\s*Name\b\s*:?/i, ALL_STOP_LABELS);
  const surname = extractInlineOrNextLine(lines, /\bSurname(?:\/Nom)?\b\s*:?/i, ALL_STOP_LABELS);
  const givenName = extractInlineOrNextLine(lines, /\bGiven\s*Names?(?:\/Prenoms)?\b\s*:?/i, ALL_STOP_LABELS);
  const passportType = extractInlineOrNextLine(lines, /\b(?:Passport\s*)?Type\b\s*:?/i, ALL_STOP_LABELS);
  const issuingCountryCode = extractInlineOrNextLine(lines, /\bCountry\s*Code\b\s*:?/i, ALL_STOP_LABELS).toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);
  const passportNumberRaw = extractInlineOrNextLine(lines, /\bPassport\s*(?:No\.?|Number)\b\s*:?/i, ALL_STOP_LABELS);
  const nationality = extractInlineOrNextLine(lines, /\bNationality\b\s*:?/i, ALL_STOP_LABELS);
  const dobRaw = extractInlineOrNextLine(lines, /\bDate\s*of\s*Birth\b\s*:?/i, ALL_STOP_LABELS);
  const issueRaw = extractInlineOrNextLine(lines, /\bDate\s*of\s*Issue\b\s*:?/i, ALL_STOP_LABELS);
  const expiryRaw = extractInlineOrNextLine(lines, /\bDate\s*of\s*Expiry\b\s*:?/i, ALL_STOP_LABELS);
  const sexRaw = extractInlineOrNextLine(lines, /\b(?:Sex|Gender)(?:\/Sexe)?\b\s*:?/i, ALL_STOP_LABELS).toUpperCase();
  const placeOfBirth = extractInlineOrNextLine(lines, /\bPlace\s*of\s*Birth\b\s*:?/i, ALL_STOP_LABELS);
  const personalNumber = extractInlineOrNextLine(lines, /\bPersonal\s*(?:No\.?|Number)\b\s*:?/i, ALL_STOP_LABELS).replace(/[^A-Z0-9-]/gi, "");
  // Only map to National ID when explicitly labeled NID or National ID
  const nationalId = extractInlineOrNextLine(lines, /\b(?:National\s*ID(?:\s*No\.?)?|NID(?:\s*No\.?)?)\b\s*:?/i, ALL_STOP_LABELS).replace(/[^A-Z0-9-]/gi, "");
  const issuingAuthority = extractInlineOrNextLine(lines, /\bIssuing\s*(?:Authority|Office)\b\s*:?/i, ALL_STOP_LABELS);
  const previousPassportNumber = extractInlineOrNextLine(lines, /\bPrevious\s*Passport(?:\s*No\.?)?\b\s*:?/i, ALL_STOP_LABELS).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const fatherName = extractInlineOrNextLine(lines, /\bFather'?s?\s*Name\b\s*:?/i, ALL_STOP_LABELS);
  const motherName = extractInlineOrNextLine(lines, /\bMother'?s?\s*Name\b\s*:?/i, ALL_STOP_LABELS);
  const spouseName = extractInlineOrNextLine(lines, /\bSpouse'?s?\s*Name\b\s*:?/i, ALL_STOP_LABELS);
  const permanentAddress = extractInlineOrNextLine(lines, /\b(?:Permanent\s*)?Address\b\s*:?/i, ALL_STOP_LABELS);
  const emergencyName = extractInlineOrNextLine(lines, /\bEmergency\s*Contact(?:\s*Name)?\b\s*:?/i, ALL_STOP_LABELS);
  const emergencyRel = extractInlineOrNextLine(lines, /\bRelationship\b\s*:?/i, ALL_STOP_LABELS);
  const emergencyPhoneRaw = extractInlineOrNextLine(lines, /\b(?:Emergency\s*)?(?:Telephone|Phone)(?:\s*No\.?)?\b\s*:?/i, ALL_STOP_LABELS);

  const passportNumber = passportNumberRaw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const gender: "male" | "female" | "other" | "" =
    sexRaw.startsWith("M") ? "male" : sexRaw.startsWith("F") ? "female" : sexRaw.startsWith("X") || sexRaw.startsWith("O") ? "other" : "";

  return {
    fullNameRaw,
    surname,
    givenName,
    passportType: passportType.toUpperCase().slice(0, 4),
    issuingCountryCode,
    passportNumber,
    nationality,
    dob: parseFlexiblePassportDate(dobRaw),
    issueDate: parseFlexiblePassportDate(issueRaw),
    expiryDate: parseFlexiblePassportDate(expiryRaw),
    gender,
    placeOfBirth,
    personalNumber,
    nationalId,
    issuingAuthority,
    previousPassportNumber,
    fatherName,
    motherName,
    spouseName,
    permanentAddress,
    emergencyName,
    emergencyRel,
    emergencyPhone: emergencyPhoneRaw.replace(/[^+0-9\-\s]/g, "").trim(),
  };
}

function normStr(s: string) {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function mergeAndCrossValidate(opts: {
  mrz: ParsedMrz | null;
  ocr: ReturnType<typeof parseOcrLabeledFields>;
  ocrConfidence: number;
  pageCount: number;
}): ExtractedPassportResult {
  const { mrz, ocr, ocrConfidence } = opts;
  const reviewMetadata: Record<string, FieldMetadata> = {};

  function resolveText(
    key: string,
    mrzVal: string | undefined | null,
    ocrVal: string | undefined | null,
    mrzValid = true,
  ): string {
    const m = (mrzVal || "").trim();
    const o = (ocrVal || "").trim();
    if (m && o) {
      if (normStr(m) === normStr(o)) {
        reviewMetadata[key] = { status: "extracted", source: "both", confidence: 0.98 };
        return o; // preserve OCR casing/punctuation if identical
      }
      // Check if one starts with / matches subset of other
      if (normStr(m).includes(normStr(o)) || normStr(o).includes(normStr(m))) {
        reviewMetadata[key] = {
          status: mrzValid ? "extracted" : "needs_review",
          source: "both",
          confidence: mrzValid ? 0.88 : 0.65,
          note: "Partial match between visible text and MRZ.",
        };
        return o.length >= m.length ? o : m;
      }
      reviewMetadata[key] = {
        status: "conflicting",
        source: "both",
        confidence: 0.45,
        note: `Visible OCR ("${o}") differs from MRZ ("${m}"). Please verify.`,
      };
      return mrzValid ? m : o;
    }
    if (m) {
      reviewMetadata[key] = {
        status: mrzValid ? "extracted" : "needs_review",
        source: "mrz",
        confidence: mrzValid ? 0.94 : 0.6,
        note: mrzValid ? undefined : "MRZ check digit could not be verified.",
      };
      return m;
    }
    if (o) {
      reviewMetadata[key] = {
        status: ocrConfidence >= 65 ? "extracted" : "needs_review",
        source: "ocr",
        confidence: Math.round(ocrConfidence) / 100,
        note: "Extracted from OCR text only (no MRZ confirmation).",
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
    mrz?.checks.passportNumberValid ?? false,
  ).toUpperCase();

  const givenName = resolveText("givenName", mrz?.givenName, ocr.givenName, true);
  const surname = resolveText("surname", mrz?.surname, ocr.surname, true);

  let fullName = ocr.fullNameRaw || [givenName, surname].filter(Boolean).join(" ").trim();
  if (!fullName && mrz?.fullName) fullName = mrz.fullName;
  if (mrz?.fullName && fullName && normStr(mrz.fullName) === normStr(fullName)) {
    reviewMetadata.fullName = { status: "extracted", source: "both", confidence: 0.98 };
  } else if (fullName) {
    reviewMetadata.fullName = {
      status: mrz?.fullName && normStr(mrz.fullName) !== normStr(fullName) ? "conflicting" : "extracted",
      source: mrz?.fullName ? "mrz" : "ocr",
      confidence: mrz?.fullName ? 0.9 : 0.72,
      note:
        mrz?.fullName && normStr(mrz.fullName) !== normStr(fullName)
          ? `MRZ name "${mrz.fullName}" vs OCR "${fullName}"`
          : undefined,
    };
  } else {
    reviewMetadata.fullName = { status: "not_detected", source: "none", confidence: 0 };
  }

  // Dates
  let dateOfBirth = "";
  if (mrz?.dateOfBirth && ocr.dob?.iso) {
    if (mrz.dateOfBirth === ocr.dob.iso) {
      dateOfBirth = mrz.dateOfBirth;
      reviewMetadata.dateOfBirth = { status: "extracted", source: "both", confidence: 0.99 };
    } else {
      dateOfBirth = mrz.checks.dobValid ? mrz.dateOfBirth : ocr.dob.iso;
      reviewMetadata.dateOfBirth = {
        status: "conflicting",
        source: "both",
        confidence: 0.4,
        note: `OCR DOB (${ocr.dob.iso}) differs from MRZ DOB (${mrz.dateOfBirth}).`,
      };
    }
  } else if (mrz?.dateOfBirth) {
    dateOfBirth = mrz.dateOfBirth;
    reviewMetadata.dateOfBirth = {
      status: mrz.checks.dobValid ? "extracted" : "needs_review",
      source: "mrz",
      confidence: mrz.checks.dobValid ? 0.95 : 0.55,
      note: mrz.checks.dobValid ? undefined : "DOB MRZ check digit invalid.",
    };
  } else if (ocr.dob) {
    if (ocr.dob.ambiguous) {
      // Do not silently auto-fill ambiguous DD/MM vs MM/DD without MRZ confirmation
      reviewMetadata.dateOfBirth = {
        status: "needs_review",
        source: "ocr",
        confidence: 0.4,
        note: `Ambiguous date format detected (${ocr.dob.iso}). Please enter manually.`,
      };
    } else {
      dateOfBirth = ocr.dob.iso;
      reviewMetadata.dateOfBirth = { status: "needs_review", source: "ocr", confidence: 0.78 };
    }
  } else {
    reviewMetadata.dateOfBirth = { status: "not_detected", source: "none", confidence: 0 };
  }

  let passportExpiryDate = "";
  if (mrz?.passportExpiryDate && ocr.expiryDate?.iso) {
    if (mrz.passportExpiryDate === ocr.expiryDate.iso) {
      passportExpiryDate = mrz.passportExpiryDate;
      reviewMetadata.passportExpiryDate = { status: "extracted", source: "both", confidence: 0.99 };
    } else {
      passportExpiryDate = mrz.checks.expiryValid ? mrz.passportExpiryDate : ocr.expiryDate.iso;
      reviewMetadata.passportExpiryDate = {
        status: "conflicting",
        source: "both",
        confidence: 0.4,
        note: `OCR Expiry (${ocr.expiryDate.iso}) differs from MRZ Expiry (${mrz.passportExpiryDate}).`,
      };
    }
  } else if (mrz?.passportExpiryDate) {
    passportExpiryDate = mrz.passportExpiryDate;
    reviewMetadata.passportExpiryDate = {
      status: mrz.checks.expiryValid ? "extracted" : "needs_review",
      source: "mrz",
      confidence: mrz.checks.expiryValid ? 0.95 : 0.55,
    };
  } else if (ocr.expiryDate && !ocr.expiryDate.ambiguous) {
    passportExpiryDate = ocr.expiryDate.iso;
    reviewMetadata.passportExpiryDate = { status: "needs_review", source: "ocr", confidence: 0.75 };
  } else {
    reviewMetadata.passportExpiryDate = { status: "not_detected", source: "none", confidence: 0 };
  }

  let passportIssueDate = "";
  if (ocr.issueDate && !ocr.issueDate.ambiguous) {
    passportIssueDate = ocr.issueDate.iso;
    reviewMetadata.passportIssueDate = { status: "extracted", source: "ocr", confidence: 0.8 };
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
      note: `MRZ sex (${mrz.gender}) differs from OCR (${ocr.gender}).`,
    };
  } else if (mrz?.gender || ocr.gender) {
    gender = (mrz?.gender || ocr.gender) as "male" | "female" | "other";
    reviewMetadata.gender = {
      status: "extracted",
      source: mrz?.gender && ocr.gender ? "both" : mrz?.gender ? "mrz" : "ocr",
      confidence: mrz?.gender ? 0.96 : 0.85,
    };
  } else {
    reviewMetadata.gender = { status: "not_detected", source: "none", confidence: 0 };
  }

  const issuingCountryCode = (ocr.issuingCountryCode || mrz?.issuingCountryCode || "").toUpperCase();
  const countryInfo = mapIsoCountryCode(issuingCountryCode);
  const issuingCountry = countryInfo.country || mrz?.issuingCountry || "";

  let nationality = ocr.nationality || mrz?.nationality || countryInfo.nationality || "";
  if (nationality.toUpperCase() === "BANGLADESHI") nationality = "Bangladeshi";
  if (nationality) {
    reviewMetadata.nationality = {
      status: "extracted",
      source: mrz?.nationality && ocr.nationality ? "both" : mrz?.nationality ? "mrz" : "ocr",
      confidence: 0.9,
    };
  } else {
    reviewMetadata.nationality = { status: "not_detected", source: "none", confidence: 0 };
  }

  const personalNumber = resolveText(
    "personalNumber",
    mrz?.personalNumber,
    ocr.personalNumber,
    mrz?.checks.personalNumberValid ?? false,
  );
  const nationalId = resolveText("nationalId", undefined, ocr.nationalId);
  const placeOfBirth = resolveText("placeOfBirth", undefined, ocr.placeOfBirth);
  const fatherName = resolveText("fatherName", undefined, ocr.fatherName);
  const motherName = resolveText("motherName", undefined, ocr.motherName);
  const spouseName = resolveText("spouseName", undefined, ocr.spouseName);
  const issuingAuthority = resolveText("issuingAuthority", undefined, ocr.issuingAuthority);
  const previousPassportNumber = resolveText("previousPassportNumber", undefined, ocr.previousPassportNumber);
  const passportType = resolveText("passportType", mrz?.passportType, ocr.passportType, true);
  const address = resolveText("address", undefined, ocr.permanentAddress);

  // Build structured Additional Passport Information rows for extras not dedicated or secondary details
  const additionalPassportData: AdditionalPassportItem[] = [];
  if (previousPassportNumber) {
    additionalPassportData.push({
      key: "previousPassportNumber",
      label: "Previous Passport Number",
      value: previousPassportNumber,
      page: 1,
      confidence: 0.82,
      status: "extracted",
    });
  }
  if (issuingAuthority) {
    additionalPassportData.push({
      key: "issuingAuthority",
      label: "Issuing Office / Authority",
      value: issuingAuthority,
      page: 1,
      confidence: 0.85,
      status: "extracted",
    });
  }
  if (ocr.emergencyName) {
    additionalPassportData.push({
      key: "emergencyContactName",
      label: "Emergency Contact Name",
      value: ocr.emergencyName,
      page: opts.pageCount > 1 ? 2 : 1,
      confidence: 0.78,
      status: "needs_review",
    });
  }
  if (ocr.emergencyRel) {
    additionalPassportData.push({
      key: "emergencyRelationship",
      label: "Emergency Contact Relationship",
      value: ocr.emergencyRel,
      page: opts.pageCount > 1 ? 2 : 1,
      confidence: 0.75,
      status: "needs_review",
    });
  }
  if (ocr.emergencyPhone) {
    additionalPassportData.push({
      key: "emergencyPhone",
      label: "Emergency Contact Telephone",
      value: ocr.emergencyPhone,
      page: opts.pageCount > 1 ? 2 : 1,
      confidence: 0.75,
      status: "needs_review",
    });
  }

  const coreHits = [passportNumber, fullName, dateOfBirth, passportExpiryDate].filter(Boolean).length;
  let extractionStatus: ExtractedPassportResult["extractionStatus"] = "failed";
  let statusMessage = "Unable to read this passport clearly. Upload a clearer image or enter the details manually.";

  if (coreHits === 4 && (!mrz || mrz.checks.allValid)) {
    extractionStatus = "success";
    statusMessage = "Passport scanned. Please review the extracted information.";
  } else if (coreHits >= 1 || ocrConfidence >= 35) {
    extractionStatus = "partial";
    statusMessage = "Some passport information could not be read. Please complete the highlighted fields.";
  }

  let validationStatus: ExtractedPassportResult["validationStatus"] = "failed";
  if (mrz?.checks.allValid) validationStatus = "mrz_validated";
  else if (mrz?.detected) validationStatus = "mrz_partial";
  else if (coreHits >= 1) validationStatus = "ocr_only";

  return {
    extractionStatus,
    validationStatus,
    statusMessage,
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
