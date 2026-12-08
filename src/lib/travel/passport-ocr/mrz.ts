/**
 * ICAO Doc 9303 TD3 (Passport) MRZ Parser & Check-Digit Validator.
 * Strictly validates permitted characters, [7, 3, 1] check digits,
 * and ICAO ISO-3166-1 alpha-3 country codes.
 * NOTE: Internal check-digit validation does NOT certify physical authenticity.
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

const DIGIT_SUBSTITUTIONS: Record<string, string> = {
  O: "0",
  Q: "0",
  D: "0",
  I: "1",
  L: "1",
  Z: "2",
  S: "5",
  G: "6",
  B: "8",
};

const LETTER_SUBSTITUTIONS: Record<string, string> = {
  "0": "O",
  "1": "I",
  "2": "Z",
  "5": "S",
  "6": "G",
  "8": "B",
};

function fixDigitsOnly(raw: string): string {
  return raw
    .split("")
    .map((c) => DIGIT_SUBSTITUTIONS[c] || c)
    .join("");
}

function fixAlphaOnly(raw: string): string {
  return raw
    .split("")
    .map((c) => LETTER_SUBSTITUTIONS[c] || c)
    .join("");
}

function resolveDigitCheck(
  rawField: string,
  rawCheck: string,
  allowLetterSubstitution = false,
): {
  field: string;
  valid: boolean;
  corrected: boolean;
} {
  const chkChar = fixDigitsOnly(rawCheck).slice(0, 1);
  if (!/^\d$/.test(chkChar)) {
    return { field: rawField, valid: false, corrected: false };
  }
  const expected = Number(chkChar);
  if (computeMrzCheckDigit(rawField) === expected) {
    return { field: rawField, valid: true, corrected: false };
  }
  if (allowLetterSubstitution) {
    const fixed = fixDigitsOnly(rawField);
    if (computeMrzCheckDigit(fixed) === expected) {
      return { field: fixed, valid: true, corrected: true };
    }
  }
  return { field: rawField, valid: false, corrected: false };
}

// Issuing countries whose passports strictly start with [A-Z]{1,2} followed by digits
const ALPHA_PREFIX_PASSPORT_COUNTRIES = new Set(["BGD", "IND", "PAK"]);

function resolvePassportNumberCheck(
  rawPp: string,
  rawCheck: string,
  issuingCountryCode: string,
): {
  field: string;
  valid: boolean;
  corrected: boolean;
} {
  const base = resolveDigitCheck(rawPp, rawCheck, false);
  if (base.valid) return base;

  const chkChar = fixDigitsOnly(rawCheck).slice(0, 1);
  if (!/^\d$/.test(chkChar)) return base;
  const expected = Number(chkChar);

  // Repair OCR digit->letter confusion at leading prefix (e.g. '2' -> 'Z') ONLY for strictly alpha-prefixed passports
  if (ALPHA_PREFIX_PASSPORT_COUNTRIES.has(issuingCountryCode) && /^[0-9]/.test(rawPp)) {
    const leadSub = LETTER_SUBSTITUTIONS[rawPp[0]!];
    if (leadSub) {
      const candidate = leadSub + rawPp.slice(1);
      if (computeMrzCheckDigit(candidate) === expected) {
        return { field: candidate, valid: true, corrected: true };
      }
    }
  }
  return base;
}

/**
 * ICAO / ISO 3166-1 alpha-3 + standard ICAO 9303 travel document issuing codes.
 */
const COUNTRY_ALPHA3: Record<string, { country: string; nationality: string }> = {
  AFG: { country: "Afghanistan", nationality: "Afghan" },
  ALB: { country: "Albania", nationality: "Albanian" },
  DZA: { country: "Algeria", nationality: "Algerian" },
  AND: { country: "Andorra", nationality: "Andorran" },
  AGO: { country: "Angola", nationality: "Angolan" },
  ARG: { country: "Argentina", nationality: "Argentine" },
  ARM: { country: "Armenia", nationality: "Armenian" },
  AUS: { country: "Australia", nationality: "Australian" },
  AUT: { country: "Austria", nationality: "Austrian" },
  AZE: { country: "Azerbaijan", nationality: "Azerbaijani" },
  BHR: { country: "Bahrain", nationality: "Bahraini" },
  BGD: { country: "Bangladesh", nationality: "Bangladeshi" },
  BLR: { country: "Belarus", nationality: "Belarusian" },
  BEL: { country: "Belgium", nationality: "Belgian" },
  BTN: { country: "Bhutan", nationality: "Bhutanese" },
  BOL: { country: "Bolivia", nationality: "Bolivian" },
  BIH: { country: "Bosnia and Herzegovina", nationality: "Bosnian" },
  BRA: { country: "Brazil", nationality: "Brazilian" },
  BRN: { country: "Brunei", nationality: "Bruneian" },
  BGR: { country: "Bulgaria", nationality: "Bulgarian" },
  KHM: { country: "Cambodia", nationality: "Cambodian" },
  CMR: { country: "Cameroon", nationality: "Cameroonian" },
  CAN: { country: "Canada", nationality: "Canadian" },
  CHL: { country: "Chile", nationality: "Chilean" },
  CHN: { country: "China", nationality: "Chinese" },
  COL: { country: "Colombia", nationality: "Colombian" },
  HRV: { country: "Croatia", nationality: "Croatian" },
  CUB: { country: "Cuba", nationality: "Cuban" },
  CYP: { country: "Cyprus", nationality: "Cypriot" },
  CZE: { country: "Czechia", nationality: "Czech" },
  DNK: { country: "Denmark", nationality: "Danish" },
  DJI: { country: "Djibouti", nationality: "Djiboutian" },
  EGY: { country: "Egypt", nationality: "Egyptian" },
  EST: { country: "Estonia", nationality: "Estonian" },
  ETH: { country: "Ethiopia", nationality: "Ethiopian" },
  FIN: { country: "Finland", nationality: "Finnish" },
  FRA: { country: "France", nationality: "French" },
  GEO: { country: "Georgia", nationality: "Georgian" },
  DEU: { country: "Germany", nationality: "German" },
  "D<<": { country: "Germany", nationality: "German" },
  GHA: { country: "Ghana", nationality: "Ghanaian" },
  GRC: { country: "Greece", nationality: "Greek" },
  HKG: { country: "Hong Kong", nationality: "Hong Kong" },
  HUN: { country: "Hungary", nationality: "Hungarian" },
  ISL: { country: "Iceland", nationality: "Icelandic" },
  IND: { country: "India", nationality: "Indian" },
  IDN: { country: "Indonesia", nationality: "Indonesian" },
  IRN: { country: "Iran", nationality: "Iranian" },
  IRQ: { country: "Iraq", nationality: "Iraqi" },
  IRL: { country: "Ireland", nationality: "Irish" },
  ISR: { country: "Israel", nationality: "Israeli" },
  ITA: { country: "Italy", nationality: "Italian" },
  JPN: { country: "Japan", nationality: "Japanese" },
  JOR: { country: "Jordan", nationality: "Jordanian" },
  KAZ: { country: "Kazakhstan", nationality: "Kazakhstani" },
  KEN: { country: "Kenya", nationality: "Kenyan" },
  KOR: { country: "South Korea", nationality: "South Korean" },
  PRK: { country: "North Korea", nationality: "North Korean" },
  KWT: { country: "Kuwait", nationality: "Kuwaiti" },
  KGZ: { country: "Kyrgyzstan", nationality: "Kyrgyz" },
  LAO: { country: "Laos", nationality: "Lao" },
  LVA: { country: "Latvia", nationality: "Latvian" },
  LBN: { country: "Lebanon", nationality: "Lebanese" },
  LBY: { country: "Libya", nationality: "Libyan" },
  LTU: { country: "Lithuania", nationality: "Lithuanian" },
  LUX: { country: "Luxembourg", nationality: "Luxembourgish" },
  MYS: { country: "Malaysia", nationality: "Malaysian" },
  MDV: { country: "Maldives", nationality: "Maldivian" },
  MLT: { country: "Malta", nationality: "Maltese" },
  MEX: { country: "Mexico", nationality: "Mexican" },
  MDA: { country: "Moldova", nationality: "Moldovan" },
  MNG: { country: "Mongolia", nationality: "Mongolian" },
  MAR: { country: "Morocco", nationality: "Moroccan" },
  MMR: { country: "Myanmar", nationality: "Burmese" },
  NPL: { country: "Nepal", nationality: "Nepali" },
  NLD: { country: "Netherlands", nationality: "Dutch" },
  NZL: { country: "New Zealand", nationality: "New Zealander" },
  NGA: { country: "Nigeria", nationality: "Nigerian" },
  NOR: { country: "Norway", nationality: "Norwegian" },
  OMN: { country: "Oman", nationality: "Omani" },
  PAK: { country: "Pakistan", nationality: "Pakistani" },
  PSE: { country: "Palestine", nationality: "Palestinian" },
  PAN: { country: "Panama", nationality: "Panamanian" },
  PER: { country: "Peru", nationality: "Peruvian" },
  PHL: { country: "Philippines", nationality: "Filipino" },
  POL: { country: "Poland", nationality: "Polish" },
  PRT: { country: "Portugal", nationality: "Portuguese" },
  QAT: { country: "Qatar", nationality: "Qatari" },
  ROU: { country: "Romania", nationality: "Romanian" },
  RUS: { country: "Russia", nationality: "Russian" },
  SAU: { country: "Saudi Arabia", nationality: "Saudi" },
  SEN: { country: "Senegal", nationality: "Senegalese" },
  SRB: { country: "Serbia", nationality: "Serbian" },
  SGP: { country: "Singapore", nationality: "Singaporean" },
  SVK: { country: "Slovakia", nationality: "Slovak" },
  SVN: { country: "Slovenia", nationality: "Slovenian" },
  SOM: { country: "Somalia", nationality: "Somali" },
  ZAF: { country: "South Africa", nationality: "South African" },
  ESP: { country: "Spain", nationality: "Spanish" },
  LKA: { country: "Sri Lanka", nationality: "Sri Lankan" },
  SDN: { country: "Sudan", nationality: "Sudanese" },
  SWE: { country: "Sweden", nationality: "Swedish" },
  CHE: { country: "Switzerland", nationality: "Swiss" },
  SYR: { country: "Syria", nationality: "Syrian" },
  TWN: { country: "Taiwan", nationality: "Taiwanese" },
  TJK: { country: "Tajikistan", nationality: "Tajik" },
  TZA: { country: "Tanzania", nationality: "Tanzanian" },
  THA: { country: "Thailand", nationality: "Thai" },
  TUN: { country: "Tunisia", nationality: "Tunisian" },
  TUR: { country: "Turkey", nationality: "Turkish" },
  TKM: { country: "Turkmenistan", nationality: "Turkmen" },
  UGA: { country: "Uganda", nationality: "Ugandan" },
  UKR: { country: "Ukraine", nationality: "Ukrainian" },
  ARE: { country: "United Arab Emirates", nationality: "Emirati" },
  GBR: { country: "United Kingdom", nationality: "British" },
  GBD: { country: "United Kingdom", nationality: "British" },
  GBN: { country: "United Kingdom", nationality: "British" },
  GBO: { country: "United Kingdom", nationality: "British" },
  GBP: { country: "United Kingdom", nationality: "British" },
  USA: { country: "United States", nationality: "American" },
  UZB: { country: "Uzbekistan", nationality: "Uzbek" },
  VEN: { country: "Venezuela", nationality: "Venezuelan" },
  VNM: { country: "Vietnam", nationality: "Vietnamese" },
  YEM: { country: "Yemen", nationality: "Yemeni" },
  ZMB: { country: "Zambia", nationality: "Zambian" },
  ZWE: { country: "Zimbabwe", nationality: "Zimbabwean" },
};

const ISO_LETTER_CANDIDATES: Record<string, string[]> = {
  "0": ["D", "O", "Q"],
  "1": ["I", "L"],
  "2": ["Z"],
  "3": ["B", "E"],
  "4": ["A"],
  "5": ["S"],
  "6": ["G", "C"],
  "8": ["B"],
  "9": ["G"],
};

export function fuzzyMatchIsoCountryCode(rawCode: string): string {
  const clean = String(rawCode || "").toUpperCase().replace(/[^A-Z0-9<]/g, "").slice(0, 3);
  if (clean.length !== 3) return "";
  if (COUNTRY_ALPHA3[clean]) return clean;

  // Only attempt OCR digit-to-letter substitutions when input contains at least one digit (never remap valid wrong 3-letter words like HAC)
  if (!/\d/.test(clean)) return "";

  const perChar: string[][] = clean.split("").map((ch) =>
    /[A-Z<]/.test(ch) ? [ch] : ISO_LETTER_CANDIDATES[ch] || [ch],
  );
  for (const a of perChar[0]!) {
    for (const b of perChar[1]!) {
      for (const c of perChar[2]!) {
        const cand = `${a}${b}${c}`;
        if (COUNTRY_ALPHA3[cand]) return cand;
      }
    }
  }
  return "";
}

export function isValidIsoCountryCode(code: string): boolean {
  const c = String(code || "").toUpperCase().replace(/[^A-Z<]/g, "").slice(0, 3);
  return Boolean(COUNTRY_ALPHA3[c]);
}

export function mapIsoCountryCode(code: string): {
  valid: boolean;
  code: string;
  country: string;
  nationality: string;
} {
  const rawUpper = String(code || "").toUpperCase().replace(/[^A-Z0-9<]/g, "").slice(0, 3);
  const direct = COUNTRY_ALPHA3[rawUpper];
  if (direct) {
    return { valid: true, code: rawUpper, country: direct.country, nationality: direct.nationality };
  }
  const fuzzy = fuzzyMatchIsoCountryCode(rawUpper);
  if (fuzzy && COUNTRY_ALPHA3[fuzzy]) {
    const found = COUNTRY_ALPHA3[fuzzy]!;
    return { valid: true, code: fuzzy, country: found.country, nationality: found.nationality };
  }
  return { valid: false, code: "", country: "", nationality: "" };
}

export function lookupCountryFromNationalityText(text: string): {
  valid: boolean;
  code: string;
  country: string;
  nationality: string;
} {
  const norm = String(text || "").toUpperCase().replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
  if (!norm || norm.length < 3) return { valid: false, code: "", country: "", nationality: "" };
  for (const [code, info] of Object.entries(COUNTRY_ALPHA3)) {
    if (
      norm === info.nationality.toUpperCase() ||
      norm === info.country.toUpperCase() ||
      (info.nationality.length >= 5 && norm.includes(info.nationality.toUpperCase()))
    ) {
      return { valid: true, code, country: info.country, nationality: info.nationality };
    }
  }
  if (/BRITISH\s+CITIZEN/.test(norm)) {
    return { valid: true, code: "GBR", country: "United Kingdom", nationality: "British" };
  }
  const code = canonicalNationalityCode(text);
  if (code && COUNTRY_ALPHA3[code]) {
    const found = COUNTRY_ALPHA3[code]!;
    return { valid: true, code, country: found.country, nationality: found.nationality };
  }
  return { valid: false, code: "", country: "", nationality: "" };
}

/**
 * Map equivalent passport nationality strings (BGD, Bangladesh, Bangladeshi)
 * to one ISO code. Longest country or demonym match wins so INDIA does not
 * swallow INDONESIA.
 */
export function canonicalNationalityCode(text: string): string {
  const direct = String(text || "").toUpperCase().replace(/[^A-Z]/g, "");
  if (direct.length === 3 && COUNTRY_ALPHA3[direct]) return direct;
  const folded = direct;
  if (folded.length < 4) return "";
  let best = "";
  let bestLen = 0;
  for (const [code, info] of Object.entries(COUNTRY_ALPHA3)) {
    const country = info.country.toUpperCase().replace(/[^A-Z]/g, "");
    const nationality = info.nationality.toUpperCase().replace(/[^A-Z]/g, "");
    if (country.length >= 5 && folded.includes(country) && country.length > bestLen) {
      best = code;
      bestLen = country.length;
    }
    if (nationality.length >= 5 && folded.includes(nationality) && nationality.length > bestLen) {
      best = code;
      bestLen = nationality.length;
    }
  }
  return best;
}

export function nationalitiesEquivalent(a: string, b: string): boolean {
  const left = String(a || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const right = String(b || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!left || !right) return false;
  if (left === right) return true;
  const ca = canonicalNationalityCode(a);
  const cb = canonicalNationalityCode(b);
  return Boolean(ca && cb && ca === cb);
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
  nameHasNoise: boolean;
  checks: {
    passportNumberValid: boolean;
    dobValid: boolean;
    expiryValid: boolean;
    personalNumberValid: boolean;
    compositeValid: boolean;
    issuingCountryValid: boolean;
    nationalityValid: boolean;
    nameClean: boolean;
    allValid: boolean;
  };
};

function cleanMrzLine(line: string): string {
  return line
    .toUpperCase()
    .replace(/[«‹]/g, "<")
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9<]/g, "");
}

function padOrTrim44(line: string): string {
  if (line.length >= 44) return line.slice(0, 44);
  return line.padEnd(44, "<");
}

function normalizeFillerTail(line1: string): string {
  // Common OCR noise in trailing '<' padding: K/L/C runs after <<, <, or attached to final letter
  return line1
    .replace(/<<[KLCE<]{3,}$/, (m) => "<".repeat(m.length))
    .replace(/<[KLC<]*(?:KK|LL|<K|<L)[KLC<]*$/, (m) => "<".repeat(m.length))
    .replace(/(?:K{5,}|L{5,}|[KL]{6,})[<KL]*$/, (m) => "<".repeat(m.length));
}

function normalizeMrzNameRaw(raw: string): string {
  return raw
    .replace(/<+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractMrzCandidates(rawText: string): Array<[string, string]> {
  const lines = rawText
    .split(/\r?\n/)
    .map(cleanMrzLine)
    .filter((l) => l.length >= 22);

  // Locate YYMMDD + chk + sex([A-Z0-9<] handles noisy M/F glyphs) + YYMMDD + chk
  const DOB_EXP_ANCHOR = /[0-9OILSBZG]{6}[0-9OILSBZG][A-Z0-9<][0-9OILSBZG]{6}[0-9OILSBZG]/;
  const pairs: Array<[string, string]> = [];
  const pairedLine2Indices = new Set<number>();

  const alignLine2 = (raw2: string): { aligned: string; matched: boolean } => {
    const m = raw2.match(DOB_EXP_ANCHOR);
    if (!m || typeof m.index !== "number") return { aligned: raw2, matched: false };
    let aligned = raw2;
    if (m.index > 13 && m.index <= 21) {
      aligned = raw2.slice(m.index - 13);
    } else if (m.index >= 10 && m.index < 13) {
      aligned = "<".repeat(13 - m.index) + raw2;
    }
    return { aligned, matched: aligned.length >= 30 };
  };

  for (let i = 0; i < lines.length - 1; i++) {
    const raw1 = lines[i]!;
    const raw2 = lines[i + 1]!;
    const { aligned: l2Aligned, matched: looksLikeLine2 } = alignLine2(raw2);
    if (!looksLikeLine2) continue;

    // Align Line 1: standard 'P<ISO...', noisy 'P[KL<]ISO...', or dropped leading 'P' -> '<ISO...'
    let l1Aligned = raw1;
    const pIdx = raw1.search(/P[<A-Z][A-Z0-9]{3}[A-Z<]{3,}/);
    if (pIdx > 0 && pIdx <= 6) {
      l1Aligned = raw1.slice(pIdx);
    } else if (/^<[A-Z0-9]{3}[A-Z<]{5,}/.test(raw1)) {
      l1Aligned = `P${raw1}`;
    } else if (
      !/^P/.test(raw1) &&
      raw1.includes("<<") &&
      fuzzyMatchIsoCountryCode(raw1.slice(0, 3))
    ) {
      l1Aligned = `P<${raw1}`;
    } else {
      // Check if an ISO country code starts at position 1..3 inside Line 1 (corrupted leading 'P<')
      const isoPos2 = l2Aligned.slice(10, 13);
      const l2Nat = fuzzyMatchIsoCountryCode(isoPos2) || (COUNTRY_ALPHA3[isoPos2] ? isoPos2 : "");
      if (l2Nat && raw1.includes("<<")) {
        const hitIdx = raw1.indexOf(l2Nat);
        if (hitIdx >= 0 && hitIdx <= 4) {
          l1Aligned = `P<${raw1.slice(hitIdx)}`;
        }
      }
    }

    const looksLikeLine1 =
      l1Aligned.length >= 24 &&
      (/^[A-Z<][<A-Z][A-Z0-9]{3}[A-Z0-9<]{5,}/.test(l1Aligned) ||
        (l1Aligned.includes("<<") && l1Aligned.replace(/[^A-Z<]/g, "").length >= 22));

    if (looksLikeLine1) {
      pairs.push([padOrTrim44(normalizeFillerTail(l1Aligned)), padOrTrim44(l2Aligned)]);
      pairedLine2Indices.add(i + 1);
    }
  }

  // Standalone Line 2 recovery: NEVER discard valid Passport/DOB/Expiry/Country solely because Line 1 missed
  for (let i = 0; i < lines.length; i++) {
    if (pairedLine2Indices.has(i)) continue;
    const { aligned: l2Aligned, matched } = alignLine2(lines[i]!);
    if (matched) {
      pairs.push(["", padOrTrim44(l2Aligned)]);
    }
  }

  return pairs;
}

export function parseTd3Mrz(line1Input: string, line2Input: string): ParsedMrz {
  const hasLine1 = cleanMrzLine(line1Input).length >= 16;
  const l1 = hasLine1 ? padOrTrim44(normalizeFillerTail(cleanMrzLine(line1Input))) : "<".repeat(44);
  const l2 = padOrTrim44(cleanMrzLine(line2Input));

  const passportTypeRaw = hasLine1 ? l1.slice(0, 2).replace(/<+$/g, "") : "P";
  const passportType = /^[A-Z]{1,2}$/.test(passportTypeRaw) ? passportTypeRaw : "P";

  // Position 2..5: Issuing country code (only accept valid ISO-3166 alpha-3 codes)
  const rawIssuingSlice = hasLine1 ? l1.slice(2, 5) : "";
  const issuingInfo = mapIsoCountryCode(rawIssuingSlice);

  const nameSection = hasLine1 ? l1.slice(5, 44) : "";
  const trimmedNameSection = nameSection.replace(/<+$/, "");
  // Normalize chevron misreads ('<K<', '<K<K', '<L<', '<L<L') to ICAO '<<' before splitting surname & givenName
  const normalizedNameSection = trimmedNameSection.includes("<<")
    ? trimmedNameSection.replace(/<[KL]<[KL]?/g, "<<")
    : trimmedNameSection.replace(/<[KL]<[KL]?/g, "<<");
  const nameParts = normalizedNameSection.split("<<");
  const rawSurname = normalizeMrzNameRaw(nameParts[0] || "");
  const rawGiven = normalizeMrzNameRaw(nameParts.slice(1).join(" "));

  // Reject digit-polluted names instead of marking garbled OCR strings as verified
  const nameHasNoise =
    !hasLine1 ||
    /\d/.test(rawSurname) ||
    /\d/.test(rawGiven) ||
    /^[KL]{4,}$/.test(rawGiven.replace(/\s+/g, "")) ||
    (!rawSurname && !rawGiven);

  const surname = nameHasNoise ? "" : rawSurname;
  const givenName = nameHasNoise ? "" : rawGiven;
  const fullName = [givenName, surname].filter(Boolean).join(" ").trim();

  // Line 2 parsing (read raw 10..13 for fuzzy ISO country check before fixAlphaOnly destroys 8/6/0)
  const rawNatSlice = l2.slice(10, 13);
  const natInfo = mapIsoCountryCode(rawNatSlice);
  // If Line 1 issuing code had noise while Line 2 nationality ISO code is valid (or vice versa), cross-confirm issuing country
  const finalIssuingInfo = issuingInfo.valid ? issuingInfo : hasLine1 && natInfo.valid ? mapIsoCountryCode(natInfo.code) : issuingInfo;

  const rawPp = l2.slice(0, 9);
  const ppCheck = l2.slice(9, 10);
  const ppResolved = resolvePassportNumberCheck(rawPp, ppCheck, finalIssuingInfo.code || natInfo.code);
  const passportNumber = ppResolved.field.replace(/</g, "").trim();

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
  const personalAllEmpty = /^<+$/.test(rawPersonal);
  const personalResolved =
    personalAllEmpty && (personalCheck === "<" || personalCheck === "0")
      ? { field: rawPersonal, valid: true, corrected: false }
      : resolveDigitCheck(rawPersonal, personalCheck, true);
  const rawPersonalNumber = personalResolved.field.replace(/</g, "").trim();
  // Discard single/double chevron misreads ('L', 'K', 'I') in otherwise empty optional data filler
  const personalNumber =
    rawPersonalNumber.length < 5 && !/\d/.test(rawPersonalNumber) ? "" : rawPersonalNumber;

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

  const checks = {
    passportNumberValid: ppResolved.valid && /^[A-Z0-9]{6,9}$/.test(passportNumber),
    dobValid: dobResolved.valid && Boolean(dateOfBirth),
    expiryValid: expResolved.valid && Boolean(passportExpiryDate),
    personalNumberValid: personalResolved.valid,
    compositeValid,
    issuingCountryValid: finalIssuingInfo.valid,
    nationalityValid: natInfo.valid,
    nameClean: !nameHasNoise && Boolean(fullName) && normalizedNameSection.includes("<<"),
    allValid: false,
  };
  checks.allValid =
    checks.passportNumberValid &&
    checks.dobValid &&
    checks.expiryValid &&
    checks.issuingCountryValid &&
    checks.nationalityValid &&
    checks.nameClean;

  return {
    detected: true,
    format: "TD3",
    rawLine1: l1,
    rawLine2: l2,
    passportType,
    issuingCountryCode: finalIssuingInfo.code,
    issuingCountry: finalIssuingInfo.country,
    surname,
    givenName,
    fullName,
    passportNumber,
    nationalityCode: natInfo.code,
    nationality: natInfo.nationality,
    dateOfBirth,
    gender,
    passportExpiryDate,
    personalNumber,
    nameHasNoise,
    checks,
  };
}
