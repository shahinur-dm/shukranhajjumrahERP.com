export type NormalizedCountry = {
  countryKey: string;
  countryName: string;
  isoCode: string;
  isKnown: boolean;
};

const UNKNOWN_COUNTRY: NormalizedCountry = {
  countryKey: "unknown",
  countryName: "Unknown / Not Assigned",
  isoCode: "UN",
  isKnown: false,
};

const CANONICAL_COUNTRIES: { isoCode: string; countryName: string; aliases: string[] }[] = [
  {
    isoCode: "SA",
    countryName: "Saudi Arabia",
    aliases: [
      "sa",
      "sau",
      "ksa",
      "saudi",
      "saudi arabia",
      "kingdom of saudi arabia",
      "riyadh",
      "jeddah",
      "makkah",
      "mecca",
      "madinah",
      "medina",
      "dammam",
      "সৌদি আরব",
    ],
  },
  {
    isoCode: "AE",
    countryName: "United Arab Emirates",
    aliases: [
      "ae",
      "are",
      "uae",
      "u.a.e",
      "united arab emirates",
      "dubai",
      "abu dhabi",
      "sharjah",
      "ajman",
      "সংযুক্ত আরব আমিরাত",
      "দুবাই",
    ],
  },
  {
    isoCode: "QA",
    countryName: "Qatar",
    aliases: ["qa", "qat", "qatar", "doha", "কাতার"],
  },
  {
    isoCode: "OM",
    countryName: "Oman",
    aliases: ["om", "omn", "oman", "muscat", "salalah", "ওমান"],
  },
  {
    isoCode: "KW",
    countryName: "Kuwait",
    aliases: ["kw", "kwt", "kuwait", "kuwait city", "কুয়েত"],
  },
  {
    isoCode: "BH",
    countryName: "Bahrain",
    aliases: ["bh", "bhr", "bahrain", "manama", "বাহরাইন"],
  },
  {
    isoCode: "MY",
    countryName: "Malaysia",
    aliases: ["my", "mys", "malaysia", "kuala lumpur", "kl", "মালয়েশিয়া"],
  },
  {
    isoCode: "SG",
    countryName: "Singapore",
    aliases: ["sg", "sgp", "singapore", "সিঙ্গাপুর"],
  },
  {
    isoCode: "JO",
    countryName: "Jordan",
    aliases: ["jo", "jor", "jordan", "amman"],
  },
  {
    isoCode: "IQ",
    countryName: "Iraq",
    aliases: ["iq", "irq", "iraq", "baghdad", "karbala", "najaf"],
  },
  {
    isoCode: "EG",
    countryName: "Egypt",
    aliases: ["eg", "egy", "egypt", "cairo"],
  },
  {
    isoCode: "TR",
    countryName: "Turkey",
    aliases: ["tr", "tur", "turkey", "turkiye", "türkiye", "istanbul"],
  },
  {
    isoCode: "GB",
    countryName: "United Kingdom",
    aliases: ["gb", "gbr", "uk", "u.k", "united kingdom", "england", "britain", "london"],
  },
  {
    isoCode: "US",
    countryName: "United States",
    aliases: ["us", "usa", "u.s.a", "united states", "united states of america", "america", "new york"],
  },
  {
    isoCode: "CA",
    countryName: "Canada",
    aliases: ["ca", "can", "canada", "toronto", "vancouver"],
  },
  {
    isoCode: "AU",
    countryName: "Australia",
    aliases: ["au", "aus", "australia", "sydney", "melbourne"],
  },
  {
    isoCode: "IT",
    countryName: "Italy",
    aliases: ["it", "ita", "italy", "rome", "milan"],
  },
  {
    isoCode: "PT",
    countryName: "Portugal",
    aliases: ["pt", "prt", "portugal", "lisbon"],
  },
  {
    isoCode: "ES",
    countryName: "Spain",
    aliases: ["es", "esp", "spain", "madrid", "barcelona"],
  },
  {
    isoCode: "FR",
    countryName: "France",
    aliases: ["fr", "fra", "france", "paris"],
  },
  {
    isoCode: "DE",
    countryName: "Germany",
    aliases: ["de", "deu", "germany", "berlin", "frankfurt"],
  },
  {
    isoCode: "RO",
    countryName: "Romania",
    aliases: ["ro", "rou", "romania", "bucharest"],
  },
  {
    isoCode: "PL",
    countryName: "Poland",
    aliases: ["pl", "pol", "poland", "warsaw"],
  },
  {
    isoCode: "KR",
    countryName: "South Korea",
    aliases: ["kr", "kor", "south korea", "korea", "seoul"],
  },
  {
    isoCode: "JP",
    countryName: "Japan",
    aliases: ["jp", "jpn", "japan", "tokyo"],
  },
  {
    isoCode: "MV",
    countryName: "Maldives",
    aliases: ["mv", "mdv", "maldives", "male"],
  },
  {
    isoCode: "TH",
    countryName: "Thailand",
    aliases: ["th", "tha", "thailand", "bangkok"],
  },
  {
    isoCode: "ID",
    countryName: "Indonesia",
    aliases: ["id", "idn", "indonesia", "jakarta"],
  },
  {
    isoCode: "IN",
    countryName: "India",
    aliases: ["in", "ind", "india", "delhi", "mumbai", "kolkata"],
  },
  {
    isoCode: "BN",
    countryName: "Brunei",
    aliases: ["bn", "brn", "brunei", "brunei darussalam"],
  },
];

const ALIAS_LOOKUP = new Map<string, NormalizedCountry>();
for (const entry of CANONICAL_COUNTRIES) {
  const norm: NormalizedCountry = {
    countryKey: entry.countryName.toLowerCase(),
    countryName: entry.countryName,
    isoCode: entry.isoCode,
    isKnown: true,
  };
  ALIAS_LOOKUP.set(entry.countryName.toLowerCase(), norm);
  for (const alias of entry.aliases) {
    ALIAS_LOOKUP.set(alias.toLowerCase(), norm);
  }
}

/** Unambiguous international destination airport codes (excluding home airports). */
const AIRPORT_TO_ISO: Record<string, string> = {
  JED: "Saudi Arabia",
  MED: "Saudi Arabia",
  RUH: "Saudi Arabia",
  DMM: "Saudi Arabia",
  TIF: "Saudi Arabia",
  AHB: "Saudi Arabia",
  ELQ: "Saudi Arabia",
  DXB: "United Arab Emirates",
  AUH: "United Arab Emirates",
  SHJ: "United Arab Emirates",
  DWC: "United Arab Emirates",
  DOH: "Qatar",
  MCT: "Oman",
  SLL: "Oman",
  KWI: "Kuwait",
  BAH: "Bahrain",
  KUL: "Malaysia",
  PEN: "Malaysia",
  SIN: "Singapore",
  AMM: "Jordan",
  BGW: "Iraq",
  NJF: "Iraq",
  CAI: "Egypt",
  IST: "Turkey",
  SAW: "Turkey",
  LHR: "United Kingdom",
  LGW: "United Kingdom",
  MAN: "United Kingdom",
  JFK: "United States",
  YYZ: "Canada",
  FCO: "Italy",
  MXP: "Italy",
  LIS: "Portugal",
  MAD: "Spain",
  CDG: "France",
  FRA: "Germany",
  OTP: "Romania",
  WAW: "Poland",
  ICN: "South Korea",
  NRT: "Japan",
  HND: "Japan",
  MLE: "Maldives",
  BKK: "Thailand",
  CGK: "Indonesia",
  DEL: "India",
  BOM: "India",
  CCU: "India",
  BWN: "Brunei",
};

const HOME_AIRPORTS = new Set(["DAC", "CGP", "ZYL", "CXB", "RJH", "SPD", "JSR", "BZL"]);

function titleCase(str: string): string {
  return str
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ""))
    .join(" ");
}

export function normalizeCountryName(raw?: string | null): NormalizedCountry {
  const val = String(raw || "").trim();
  if (!val) return UNKNOWN_COUNTRY;
  const cleaned = val
    .replace(/[()]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  if (
    !cleaned ||
    cleaned === "unknown" ||
    cleaned === "n/a" ||
    cleaned === "na" ||
    cleaned === "none" ||
    cleaned === "-" ||
    cleaned === "—" ||
    cleaned === "not assigned" ||
    cleaned === "unknown / not assigned"
  ) {
    return UNKNOWN_COUNTRY;
  }

  const direct = ALIAS_LOOKUP.get(cleaned);
  if (direct) return direct;

  // Check if the cleaned string contains a city/code suffix like "Saudi Arabia (KSA)" or "Dubai - UAE"
  for (const [alias, norm] of ALIAS_LOOKUP.entries()) {
    if (alias.length >= 3 && new RegExp(`(^|\\b)${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\b|$)`, "i").test(cleaned)) {
      return norm;
    }
  }

  const titled = titleCase(val);
  return {
    countryKey: titled.toLowerCase(),
    countryName: titled,
    isoCode: titled.slice(0, 2).toUpperCase(),
    isKnown: true,
  };
}

export function countryFromAirport(airport?: string | null): NormalizedCountry | null {
  const code = String(airport || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 3);
  if (!code || code.length !== 3 || HOME_AIRPORTS.has(code)) return null;
  const name = AIRPORT_TO_ISO[code];
  if (!name) return null;
  return normalizeCountryName(name);
}

export function countryFromRoute(route?: string | null): NormalizedCountry | null {
  const text = String(route || "").trim().toUpperCase();
  if (!text) return null;
  const parts = text.split(/[-–—>/\s,]+/).filter((p) => /^[A-Z]{3}$/.test(p));
  for (let i = parts.length - 1; i >= 0; i--) {
    const resolved = countryFromAirport(parts[i]);
    if (resolved) return resolved;
  }
  return null;
}

export function listCanonicalCountries(): NormalizedCountry[] {
  return CANONICAL_COUNTRIES.map((entry) => ({
    countryKey: entry.countryName.toLowerCase(),
    countryName: entry.countryName,
    isoCode: entry.isoCode,
    isKnown: true,
  }));
}

/** Filter the shared destination list by name, ISO code, or existing alias. */
export function searchCanonicalCountries(query: string): NormalizedCountry[] {
  const q = query.trim().toLowerCase();
  if (!q) return listCanonicalCountries();
  const hits: NormalizedCountry[] = [];
  for (const entry of CANONICAL_COUNTRIES) {
    const haystack = [entry.countryName, entry.isoCode, ...entry.aliases];
    if (haystack.some((part) => part.toLowerCase().includes(q))) {
      hits.push({
        countryKey: entry.countryName.toLowerCase(),
        countryName: entry.countryName,
        isoCode: entry.isoCode,
        isKnown: true,
      });
    }
  }
  return hits;
}

/** Accept only a country already in the shared destination list. */
export function canonicalDestination(raw?: string | null): NormalizedCountry | null {
  const norm = normalizeCountryName(raw);
  if (!norm.isKnown) return null;
  const listed = CANONICAL_COUNTRIES.some((entry) => entry.countryName === norm.countryName);
  return listed ? norm : null;
}

export function unknownDestinationCountry(): NormalizedCountry {
  return UNKNOWN_COUNTRY;
}

export function saudiArabiaDestination(): NormalizedCountry {
  return normalizeCountryName("Saudi Arabia");
}
