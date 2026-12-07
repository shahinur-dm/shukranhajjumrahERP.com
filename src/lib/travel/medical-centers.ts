import { MedicalCenter } from "@/models/travel";

const MAX_MEDICAL_NAME_LENGTH = 120;

/**
 * Collapses repeated whitespace and trims edges while preserving original meaningful casing.
 */
export function sanitizeMedicalCenterDisplayName(raw: unknown): string {
  const cleaned = String(raw || "")
    .trim()
    .replace(/\s+/g, " ");
  if (!cleaned) return "";
  return cleaned.slice(0, MAX_MEDICAL_NAME_LENGTH);
}

/**
 * Produces the canonical case-insensitive uniqueness key for a medical center name.
 */
export function normalizeMedicalCenterKey(raw: unknown): string {
  return sanitizeMedicalCenterDisplayName(raw).toLowerCase();
}

export type MedicalCenterRecord = {
  _id: string;
  name: string;
  normalizedName: string;
  createdAt?: string | Date;
  updatedAt?: string | Date;
};

/**
 * Finds an existing Medical Center by normalized name or inserts it atomically,
 * handling concurrent E11000 duplicate-key races without creating duplicate directory records.
 */
export async function upsertMedicalCenter(params: {
  name: string;
  userId?: string;
  userName?: string;
}): Promise<{ record: MedicalCenterRecord; created: boolean } | null> {
  const displayName = sanitizeMedicalCenterDisplayName(params.name);
  if (!displayName) return null;
  const normalizedName = normalizeMedicalCenterKey(displayName);

  const existing = (await MedicalCenter.findOne({ normalizedName })
    .select("_id name normalizedName createdAt updatedAt")
    .lean()) as {
    _id: unknown;
    name: string;
    normalizedName: string;
    createdAt?: Date;
    updatedAt?: Date;
  } | null;

  if (existing) {
    return {
      record: {
        _id: String(existing._id),
        name: existing.name,
        normalizedName: existing.normalizedName,
        createdAt: existing.createdAt,
        updatedAt: existing.updatedAt,
      },
      created: false,
    };
  }

  try {
    const doc = await MedicalCenter.findOneAndUpdate(
      { normalizedName },
      {
        $setOnInsert: {
          name: displayName,
          normalizedName,
          ...(params.userId ? { createdBy: params.userId, updatedBy: params.userId } : {}),
          createdByName: params.userName || "",
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean() as {
      _id: unknown;
      name: string;
      normalizedName: string;
      createdAt?: Date;
      updatedAt?: Date;
    };

    return {
      record: {
        _id: String(doc._id),
        name: doc.name,
        normalizedName: doc.normalizedName,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      },
      created: true,
    };
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code === 11000) {
      const winner = (await MedicalCenter.findOne({ normalizedName })
        .select("_id name normalizedName createdAt updatedAt")
        .lean()) as {
        _id: unknown;
        name: string;
        normalizedName: string;
        createdAt?: Date;
        updatedAt?: Date;
      } | null;
      if (winner) {
        return {
          record: {
            _id: String(winner._id),
            name: winner.name,
            normalizedName: winner.normalizedName,
            createdAt: winner.createdAt,
            updatedAt: winner.updatedAt,
          },
          created: false,
        };
      }
    }
    throw err;
  }
}

export async function listMedicalCenters(query = ""): Promise<MedicalCenterRecord[]> {
  const qNorm = normalizeMedicalCenterKey(query);
  const filter = qNorm
    ? { normalizedName: { $regex: qNorm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }
    : {};
  const docs = (await MedicalCenter.find(filter)
    .select("_id name normalizedName createdAt updatedAt")
    .sort({ name: 1 })
    .limit(200)
    .lean()) as Array<{
    _id: unknown;
    name: string;
    normalizedName: string;
    createdAt?: Date;
    updatedAt?: Date;
  }>;

  return docs.map((d) => ({
    _id: String(d._id),
    name: d.name,
    normalizedName: d.normalizedName,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  }));
}
