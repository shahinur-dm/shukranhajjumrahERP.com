/**
 * ICAO Doc 9303 TD3 (Passport) MRZ Parser & Check-Digit Validator.
 * Confirms internal MRZ check-digit consistency — NOT document authenticity.
 */

const WEIGHTS = [7, 3, 1] as const;

export function mrzCharValue(ch: string): number {
  if (ch === "<") return 0;
  if (ch >= "0" && ch <= "9") return ch.charCodeAt(0) - 48;
  if (ch >= "A" && ch <= "Z") return ch.charCodeAt(0) - 55;
  return 0;
}

export function computeMrzCheckDigit(field: string): number {
  let sum = 0;
  for (let i = 0; i < field.length; i++) {
    sum += mrzCharValue(field[i]!) * WEIGHTS[i % 3]!;
  }
  return sum % 10;
}

function fixDigitsOnly(raw: string): string {
  return raw
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")
    .replace(/Z/g, "2")
    .replace(/S/g, "5")
    .replace(/B/g, "8")
    .replace(/G/g, "6");
}

function resolveDigitCheck(rawField: string, rawCheck: string, allowLetterSubstitution = false): {
  field: string;
  valid: boolean;
} {
  const chkChar = fixDigitsOnly(rawCheck).slice(0, 1);
  if (!/^\d$/.test(chkChar)) {
    return { field: rawField, valid: false };
  }
  const expected = Number(chkChar);
  if (computeMrzCheckDigit(rawField) === expected) {
    return { field: rawField, valid: true };
  }
  if (allowLetterSubstitution) {
    const fixed = fixDigitsOnly(rawField);
    if (computeMrzCheckDigit(fixed) === expected) {
      return { field: fixed, valid: true };
    }
  }
  return { field: rawField, valid: false };
}

const COUNTRY_ALPHA3: Record<string, { country: string; nationality: string }> = {
  BGD: { country: "Bangladesh", nationality: "Bangladeshi" },
  SAU: { country: "Saudi Arabia", nationality: "Saudi" },
  ARE: { country: "United Arab Emirates", nationality: "Emirati" },
  IND: { country: "India", nationality: "Indian" },
  PAK: { country: "Pakistan", nationality: "Pakistani" },
  GBR: { country: "United Kingdom", nationality: "British" },
  USA: { country: "United States", nationality: "American" },
  CAN: { country: "Canada", nationality: "Canadian" },
  MYS: { country: "Malaysia", nationality: "Malaysian" },
  SGP: { country: "Singapore", nationality: "Singaporean" },
  QAT: { country: "Qatar", nationality: "Qatari" },
  KWT: { country: "Kuwait", nationality: "Kuwaiti" },
  OMN: { country: "Oman", nationality: "Omani" },
  BHR: { country: "Bahrain", nationality: "Bahraini" },
  IDN: { country: "Indonesia", nationality: "Indonesian" },
  TUR: { country: "Turkey", nationality: "Turkish" },
  AUS: { country: "Australia", nationality: "Australian" },
};

export function mapIsoCountryCode(code: string) {
  const c = String(code || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);
  return COUNTRY_ALPHA3[c] || { country: c || "", nationality: c || "" };
}

function parseMrzDate(yymmdd: string, kind: "dob" | "expiry"): string | null {
  const clean = fixDigitsOnly(yymmdd);
  if (!/^\d{6}$/.test(clean)) return null;
  const yy = Number(clean.slice(0, 2));
  const mm = Number(clean.slice(2, 4));
  const dd = Number(clean.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;

  const curTwoDigit = new Date().getFullYear() % 100;
  let yyyy: number;
  if (kind === "dob") {
    yyyy = yy > curTwoDigit ? 1900 + yy : 2000 + yy;
  } else {
    yyyy = yy >= 80 ? 1900 + yy : 2000 + yy;
  }

  const d = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (
    Number.isNaN(d.getTime()) ||
    d.getUTCFullYear() !== yyyy ||
    d.getUTCMonth() !== mm - 1 ||
    d.getUTCDate() !== dd
  ) {
    return null;
  }
  return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

export type ParsedMrz = {
  detected: boolean;
  format: "TD3" | "none";
  rawLine1: string;
  rawLine2: string;
  passportType: string;
  issuingCountryCode: string;
  issuingCountry: string;
  surname: string;
  givenName: string;
  fullName: string;
  passportNumber: string;
  nationalityCode: string;
  nationality: string;
  dateOfBirth: string | null;
  gender: "male" | "female" | "other" | null;
  passportExpiryDate: string | null;
  personalNumber: string;
  checks: {
    passportNumberValid: boolean;
    dobValid: boolean;
    expiryValid: boolean;
    personalNumberValid: boolean;
    compositeValid: boolean;
    allValid: boolean;
  };
};

function cleanMrzLine(line: string): string {
  return line
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9<]/g, "");
}

function padOrTrim44(line: string): string {
  if (line.length >= 44) return line.slice(0, 44);
  return line.padEnd(44, "<");
}

function normalizeFillerTail(line1: string): string {
  // Common OCR noise in trailing '<' padding: K/L sequences after <<
  return line1.replace(/<<[KL<]{4,}$/, (m) => "<".repeat(m.length));
}

export function extractMrzCandidates(rawText: string): Array<[string, string]> {
  const lines = rawText
    .split(/\r?\n/)
    .map(cleanMrzLine)
    .filter((l) => l.length >= 28);

  const pairs: Array<[string, string]> = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const l1 = lines[i]!;
    const l2 = lines[i + 1]!;
    // TD3 line 1 starts with P< / PA / PB / PD / PE / PO / PM / PR / PT / etc. and contains <<
    const looksLikeLine1 =
      /^P[<A-Z][A-Z]{3}[A-Z<]{4,}/.test(l1) && (l1.includes("<<") || l1.length >= 36);
    const looksLikeLine2 =
      l2.length >= 34 && /\d{6}[0-9OILSBZG][MFX<]\d{6}[0-9OILSBZG]/.test(l2);
    if (looksLikeLine1 && looksLikeLine2) {
      pairs.push([padOrTrim44(normalizeFillerTail(l1)), padOrTrim44(l2)]);
    }
  }
  return pairs;
}

export function parseTd3Mrz(line1Input: string, line2Input: string): ParsedMrz {
  const l1 = padOrTrim44(normalizeFillerTail(cleanMrzLine(line1Input)));
  const l2 = padOrTrim44(cleanMrzLine(line2Input));

  const passportType = l1.slice(0, 2).replace(/<+$/g, "") || "P";
  const issuingCountryCode = l1.slice(2, 5).replace(/[^A-Z]/g, "");
  const nameSection = l1.slice(5, 44);
  const nameParts = nameSection.split("<<");
  const surname = (nameParts[0] || "").replace(/</g, " ").replace(/\s+/g, " ").trim();
  const givenName = nameParts
    .slice(1)
    .join(" ")
    .replace(/</g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const fullName = [givenName, surname].filter(Boolean).join(" ").trim();

  const rawPp = l2.slice(0, 9);
  const ppCheck = l2.slice(9, 10);
  const ppResolved = resolveDigitCheck(rawPp, ppCheck, false);
  const passportNumber = ppResolved.field.replace(/</g, "").trim();

  const nationalityCode = l2.slice(10, 13).replace(/[^A-Z]/g, "");
  const rawDob = l2.slice(13, 19);
  const dobCheck = l2.slice(19, 20);
  const dobResolved = resolveDigitCheck(rawDob, dobCheck, true);
  const dateOfBirth = parseMrzDate(dobResolved.field, "dob");

  const sexChar = l2.slice(20, 21);
  const gender: "male" | "female" | "other" | null =
    sexChar === "M" ? "male" : sexChar === "F" ? "female" : sexChar === "<" || sexChar === "X" ? "other" : null;

  const rawExp = l2.slice(21, 27);
  const expCheck = l2.slice(27, 28);
  const expResolved = resolveDigitCheck(rawExp, expCheck, true);
  const passportExpiryDate = parseMrzDate(expResolved.field, "expiry");

  const rawPersonal = l2.slice(28, 42);
  const personalCheck = l2.slice(42, 43);
  // Check digit on optional field: if entirely '<', check digit '<' or '0' is valid
  const personalAllEmpty = /^<+$/.test(rawPersonal);
  const personalResolved =
    personalAllEmpty && (personalCheck === "<" || personalCheck === "0")
      ? { field: rawPersonal, valid: true }
      : resolveDigitCheck(rawPersonal, personalCheck, false);
  const personalNumber = personalResolved.field.replace(/</g, "").trim();

  const compositeStr =
    ppResolved.field +
    fixDigitsOnly(ppCheck).slice(0, 1) +
    dobResolved.field +
    fixDigitsOnly(dobCheck).slice(0, 1) +
    expResolved.field +
    fixDigitsOnly(expCheck).slice(0, 1) +
    personalResolved.field +
    (personalCheck === "<" ? "<" : fixDigitsOnly(personalCheck).slice(0, 1));
  const compositeChk = fixDigitsOnly(l2.slice(43, 44)).slice(0, 1);
  const compositeValid =
    /^\d$/.test(compositeChk) && computeMrzCheckDigit(compositeStr) === Number(compositeChk);

  const countryInfo = mapIsoCountryCode(issuingCountryCode);
  const natInfo = mapIsoCountryCode(nationalityCode);

  const checks = {
    passportNumberValid: ppResolved.valid,
    dobValid: dobResolved.valid && Boolean(dateOfBirth),
    expiryValid: expResolved.valid && Boolean(passportExpiryDate),
    personalNumberValid: personalResolved.valid,
    compositeValid,
    allValid: ppResolved.valid && dobResolved.valid && Boolean(dateOfBirth) && expResolved.valid && Boolean(passportExpiryDate),
  };

  return {
    detected: true,
    format: "TD3",
    rawLine1: l1,
    rawLine2: l2,
    passportType,
    issuingCountryCode,
    issuingCountry: countryInfo.country,
    surname,
    givenName,
    fullName,
    passportNumber,
    nationalityCode,
    nationality: natInfo.nationality || nationalityCode,
    dateOfBirth,
    gender,
    passportExpiryDate,
    personalNumber,
    checks,
  };
}
