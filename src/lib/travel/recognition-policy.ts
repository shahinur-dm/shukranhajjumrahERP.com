/**
 * Revenue recognition policy helpers shared by invoice creation, the legacy
 * accounting mapping route and the Accounting Settings policy API.
 *
 * Effective policy resolution:
 * 1. No approved policy (`recognition.approvedAt` missing) -> always invoice_issue.
 * 2. Otherwise use the service's own mode when it is a valid enum value.
 * 3. Otherwise fall back to the legacy global `recognition.mode`.
 *
 * The global mode + approval fields are kept for backward compatibility with
 * configuration documents written before per-service recognition existed.
 */

export const RECOGNITION_MODES = ["invoice_issue", "completion"] as const;
export type RecognitionMode = (typeof RECOGNITION_MODES)[number];

export const RECOGNITION_SERVICE_KEYS = [
  "hajj",
  "umrah",
  "visa",
  "flight_ticketing",
  "medical",
  "visit_visa",
  "other",
] as const;
export type RecognitionServiceKey = (typeof RECOGNITION_SERVICE_KEYS)[number];

export type RecognitionServices = Record<RecognitionServiceKey, RecognitionMode>;

export type RecognitionServiceInfo = {
  key: RecognitionServiceKey;
  label: string;
  description: string;
};

export const RECOGNITION_SERVICE_INFO: ReadonlyArray<RecognitionServiceInfo> = [
  { key: "hajj", label: "Hajj", description: "Hajj registration, packages and installment billing" },
  { key: "umrah", label: "Umrah", description: "Umrah group and private packages" },
  { key: "visa", label: "Visa", description: "Visa stamping, e-visa and embassy processing" },
  { key: "flight_ticketing", label: "Flight Ticketing", description: "Air ticket invoicing" },
  { key: "medical", label: "Medical", description: "GAMCA and medical fitness services" },
  { key: "visit_visa", label: "Visit Visa", description: "Visit visa processing" },
  {
    key: "other",
    label: "Other",
    description: "Hotel, transport, BMET, TTC, fingerprint, clearance and any other service",
  },
];

export const RECOGNITION_SERVICE_LABELS = RECOGNITION_SERVICE_INFO.reduce(
  (labels, item) => {
    labels[item.key] = item.label;
    return labels;
  },
  {} as Record<RecognitionServiceKey, string>,
);

/** Shape of the legacy `recognition` sub-document as read from Mongo. */
export type RecognitionPolicyConfig = {
  mode?: string | null;
  services?: Partial<Record<RecognitionServiceKey, string | null>> | null;
  approvedAt?: Date | string | null;
  approvedBy?: unknown;
  approvalReference?: string | null;
  note?: string | null;
} | null | undefined;

/** One invoice purpose, or the code/name pair needed to classify it. */
export type RecognitionPurposeInput = {
  code?: unknown;
  name?: unknown;
};

export function isRecognitionMode(value: unknown): value is RecognitionMode {
  return value === "invoice_issue" || value === "completion";
}

export function isRecognitionServiceKey(value: unknown): value is RecognitionServiceKey {
  return typeof value === "string" && (RECOGNITION_SERVICE_KEYS as readonly string[]).includes(value);
}

export function normalizeRecognitionMode(value: unknown): RecognitionMode {
  return value === "completion" ? "completion" : "invoice_issue";
}

export function emptyRecognitionServices(): RecognitionServices {
  return {
    hajj: "invoice_issue",
    umrah: "invoice_issue",
    visa: "invoice_issue",
    flight_ticketing: "invoice_issue",
    medical: "invoice_issue",
    visit_visa: "invoice_issue",
    other: "invoice_issue",
  };
}

function normalizeIdentifier(value: unknown) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

/**
 * Maps an invoice purpose to one of the seven recognition service groups.
 * Only purpose codes are authoritative; the name is consulted solely to split
 * the visa family into visit visa vs. regular visa processing.
 */
export function recognitionServiceForPurpose(input: RecognitionPurposeInput): RecognitionServiceKey {
  const code = normalizeIdentifier(input.code);
  const name = String(input.name ?? "")
    .toLowerCase()
    .replace(/[\s_-]+/g, " ");

  if (code === "hajj") return "hajj";
  if (code === "umrah") return "umrah";
  if (code === "air_ticket" || code === "airticket") return "flight_ticketing";
  if (code === "medical") return "medical";

  const codeHasVisa = code === "visa" || /(^|_)visa($|_)/.test(code);
  if (codeHasVisa || code === "visit_visa") {
    const indicatesVisitVisa =
      code === "visit_visa" ||
      /(^|_)visit(_|$)visa($|_)/.test(code) ||
      /\bvisit\s*visa\b/.test(name);
    return indicatesVisitVisa ? "visit_visa" : "visa";
  }

  return "other";
}

/**
 * Configured per-service modes, ignoring approval. Missing service keys fall
 * back to the legacy global mode (which itself defaults to invoice_issue).
 */
export function configuredRecognitionServices(recognition: RecognitionPolicyConfig): RecognitionServices {
  const globalMode = normalizeRecognitionMode(recognition?.mode);
  const services = emptyRecognitionServices();
  for (const key of RECOGNITION_SERVICE_KEYS) {
    const stored = recognition?.services?.[key];
    services[key] = isRecognitionMode(stored) ? stored : globalMode;
  }
  return services;
}

export type RecognitionServicesValidation =
  | { ok: true; services: RecognitionServices }
  | {
      ok: false;
      error:
        | "invalid_recognition_services"
        | "invalid_recognition_service"
        | "invalid_recognition_mode";
      message: string;
    };

/**
 * Validates a request payload for per-service recognition settings.
 * Missing/empty input defaults every service to invoice_issue.
 */
export function validateRecognitionServices(raw: unknown): RecognitionServicesValidation {
  const services = emptyRecognitionServices();
  if (raw === undefined || raw === null) return { ok: true, services };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      error: "invalid_recognition_services",
      message: "Recognition services must be an object keyed by service.",
    };
  }
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isRecognitionServiceKey(key)) {
      return {
        ok: false,
        error: "invalid_recognition_service",
        message: `Unknown recognition service: ${key}.`,
      };
    }
    if (!isRecognitionMode(value)) {
      return {
        ok: false,
        error: "invalid_recognition_mode",
        message: `Invalid recognition mode for ${key}. Use invoice_issue or completion.`,
      };
    }
    services[key] = value;
  }
  return { ok: true, services };
}

/**
 * Effective mode for one service. An approved policy is mandatory: without
 * `approvedAt` every service is invoice_issue even if completion is stored.
 */
export function resolveRecognitionServiceMode(
  recognition: RecognitionPolicyConfig,
  service: RecognitionServiceKey,
): RecognitionMode {
  if (!recognition?.approvedAt) return "invoice_issue";
  const stored = recognition.services?.[service];
  if (isRecognitionMode(stored)) return stored;
  return normalizeRecognitionMode(recognition.mode);
}

/** Effective mode for an invoice purpose (code/name). */
export function resolveRecognitionModeForPurpose(
  recognition: RecognitionPolicyConfig,
  purpose: RecognitionPurposeInput,
): RecognitionMode {
  return resolveRecognitionServiceMode(recognition, recognitionServiceForPurpose(purpose));
}
