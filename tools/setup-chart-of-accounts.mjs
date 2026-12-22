#!/usr/bin/env node
/**
 * Create missing default Chart of Accounts system accounts on STAGING only.
 *
 * Safety rules:
 *  - Reads MONGODB_URI from the environment or .env.local READ-ONLY. It never edits env files.
 *  - Refuses to write unless the database name contains "staging" and does not contain "prod".
 *  - Dry-run by default. Pass --apply to create missing accounts.
 *  - Never renames, remaps, updates or deactivates existing accounts.
 *  - Idempotent: accounts are matched by code first, then by type + case-insensitive name.
 *  - Creates an audit row per account (collection travelauditlogs, same as TravelAuditLog).
 *
 * Usage:
 *   node tools/setup-chart-of-accounts.mjs
 *   node tools/setup-chart-of-accounts.mjs --apply
 *   node tools/setup-chart-of-accounts.mjs --apply --actor-id <24-hex-user-id> --actor-name "Admin"
 *   node tools/setup-chart-of-accounts.mjs --json
 *
 * Do not run against production. Production activation requires the normal change-approval process.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const TEMPLATE_FILE = path.join(ROOT, "src", "lib", "travel", "chart-of-accounts-template.json");

function loadEnvFileReadOnly() {
  for (const name of [".env.local", ".env"]) {
    const file = path.join(ROOT, name);
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
      if (!match) continue;
      if (process.env[match[1]] !== undefined) continue;
      let value = match[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[match[1]] = value;
    }
  }
}

function argValue(name) {
  const index = process.argv.indexOf(name);
  if (index === -1 || index === process.argv.length - 1) return "";
  return process.argv[index + 1];
}

function databaseNameFromUri(uri) {
  const withoutQuery = String(uri).split("?")[0];
  const slash = withoutQuery.lastIndexOf("/");
  if (slash === -1) return "";
  return decodeURIComponent(withoutQuery.slice(slash + 1));
}

function normalizeName(value) {
  return String(value || "").trim().toLowerCase();
}

function toAudit(account) {
  if (!account) return null;
  return {
    id: String(account._id),
    code: account.code,
    name: account.name,
    nameBn: account.nameBn || "",
    type: account.type,
    openingBalance: Number(account.openingBalance || 0),
    openingBalanceDate: account.openingBalanceDate ? new Date(account.openingBalanceDate).toISOString() : null,
    balance: Number(account.balance || 0),
    parentId: account.parentId ? String(account.parentId) : null,
    description: account.description || "",
    isSystem: Boolean(account.isSystem),
    allowPosting: account.allowPosting !== false,
    protectedAccount: Boolean(account.protectedAccount),
    isActive: account.isActive !== false,
  };
}

function evaluateTemplate(accounts, template) {
  const byCode = new Map(accounts.map((account) => [String(account.code).trim(), account]));
  const byTypeName = new Map(
    accounts.map((account) => [`${String(account.type)}:${normalizeName(account.name)}`, account]),
  );
  const missing = [];
  const conflicts = [];
  const presentByCode = [];
  const presentByName = [];
  for (const entry of template) {
    const codeMatch = byCode.get(entry.code);
    if (codeMatch) {
      if (String(codeMatch.type) === entry.type) presentByCode.push(entry);
      else {
        conflicts.push({
          entry,
          existing: {
            _id: String(codeMatch._id),
            code: String(codeMatch.code),
            name: String(codeMatch.name),
            type: String(codeMatch.type),
          },
        });
      }
      continue;
    }
    const nameMatch = byTypeName.get(`${entry.type}:${normalizeName(entry.name)}`);
    if (nameMatch) {
      presentByName.push(entry);
      continue;
    }
    missing.push(entry);
  }
  return { missing, conflicts, presentByCode, presentByName };
}

const LedgerAccountSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    nameBn: String,
    type: { type: String, enum: ["asset", "liability", "equity", "income", "expense"], required: true },
    openingBalance: { type: Number, default: 0 },
    openingBalanceDate: { type: Date, default: null },
    balance: { type: Number, default: 0 },
    parentId: { type: mongoose.Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
    description: { type: String, default: "" },
    isSystem: { type: Boolean, default: false },
    allowPosting: { type: Boolean, default: true },
    protectedAccount: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, collection: "ledgeraccounts" },
);

const TravelAuditLogSchema = new mongoose.Schema(
  {
    module: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: String, required: true },
    action: { type: String, required: true },
    summary: { type: String, required: true },
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    actorName: { type: String, default: "" },
  },
  { timestamps: true, collection: "travelauditlogs" },
);

const LedgerAccount =
  mongoose.models.SetupLedgerAccount || mongoose.model("SetupLedgerAccount", LedgerAccountSchema);
const TravelAuditLog =
  mongoose.models.SetupTravelAuditLog || mongoose.model("SetupTravelAuditLog", TravelAuditLogSchema);

async function main() {
  loadEnvFileReadOnly();

  const hasApply = process.argv.includes("--apply");
  const hasDryRun = process.argv.includes("--dry-run");
  const jsonOutput = process.argv.includes("--json");
  if (hasApply && hasDryRun) {
    throw new Error("Use either --apply or --dry-run, not both.");
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run with NODE_ENV=production. This setup script is staging-only.");
  }
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set and .env.local was not found.");
  const dbName = databaseNameFromUri(uri);
  if (!/staging/i.test(dbName) || /prod/i.test(dbName)) {
    throw new Error(
      `Refusing to run: database "${dbName || "(none)"}" does not look like a staging database. ` +
        "This script only runs against a database whose name contains \"staging\".",
    );
  }

  const template = JSON.parse(fs.readFileSync(TEMPLATE_FILE, "utf8"));
  if (!Array.isArray(template) || template.length === 0) {
    throw new Error("Chart of accounts template is empty or invalid.");
  }

  const actorIdArg = argValue("--actor-id");
  let actorId;
  if (actorIdArg) {
    if (!/^[a-fA-F0-9]{24}$/.test(actorIdArg)) throw new Error("--actor-id must be a 24-character hex ObjectId.");
    actorId = new mongoose.Types.ObjectId(actorIdArg);
  }
  const actorName = argValue("--actor-name") || process.env.SETUP_ACTOR_NAME || "setup-chart-of-accounts";
  const apply = hasApply;

  if (!jsonOutput) {
    console.log("Shukran Travel Chart of Accounts setup");
    console.log(`Database: ${dbName} (staging-only guard passed)`);
    console.log(`Mode: ${apply ? "APPLY (writes missing accounts)" : "DRY RUN (no writes)"}`);
    console.log(`Template entries: ${template.length}`);
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15_000, autoIndex: false, family: 4 });
  try {
    const accounts = await LedgerAccount.find({}).sort({ code: 1 }).lean();
    const evaluation = evaluateTemplate(accounts, template);
    const result = {
      database: dbName,
      mode: apply ? "apply" : "dry-run",
      templateEntries: template.length,
      existingMatchedByCode: evaluation.presentByCode.length,
      existingMatchedByName: evaluation.presentByName.length,
      missing: evaluation.missing.map((entry) => ({
        code: entry.code,
        name: entry.name,
        type: entry.type,
        category: entry.category,
      })),
      conflicts: evaluation.conflicts.map((conflict) => ({
        code: conflict.entry.code,
        name: conflict.entry.name,
        type: conflict.entry.type,
        existingCode: conflict.existing.code,
        existingName: conflict.existing.name,
        existingType: conflict.existing.type,
      })),
      created: [],
    };

    if (apply) {
      for (const entry of evaluation.missing) {
        try {
          const created = await LedgerAccount.create({
            code: entry.code,
            name: entry.name,
            nameBn: entry.nameBn || "",
            type: entry.type,
            openingBalance: 0,
            openingBalanceDate: null,
            balance: 0,
            parentId: null,
            description: entry.description || "",
            isSystem: true,
            allowPosting: entry.allowPosting !== false,
            protectedAccount: true,
            isActive: true,
            ...(actorId ? { createdBy: actorId, updatedBy: actorId } : {}),
          });
          const lean = created.toObject();
          result.created.push({ id: String(lean._id), code: entry.code, name: entry.name, type: entry.type });
          await TravelAuditLog.create({
            module: "accounting",
            entityType: "LedgerAccount",
            entityId: String(lean._id),
            action: "create_default_account",
            summary: `Created default system ledger account ${entry.code} ${entry.name}`,
            meta: {
              template: "Default Shukran Travel Chart of Accounts",
              category: entry.category,
              source: "tools/setup-chart-of-accounts.mjs",
              before: null,
              after: toAudit(lean),
            },
            ...(actorId ? { actorId } : {}),
            actorName,
          });
        } catch (err) {
          if (err && typeof err === "object" && "code" in err && err.code === 11000) continue;
          throw err;
        }
      }
      if (result.created.length > 0) {
        await TravelAuditLog.create({
          module: "accounting",
          entityType: "LedgerAccount",
          entityId: "default-chart-of-accounts-template",
          action: "initialize_default_template",
          summary: `Initialized default chart of accounts template via setup script (${result.created.length} account(s) created)`,
          meta: {
            source: "tools/setup-chart-of-accounts.mjs",
            database: dbName,
            created: result.created.map((row) => ({ id: row.id, code: row.code, name: row.name })),
            skippedExistingByCode: evaluation.presentByCode.length,
            skippedExistingByName: evaluation.presentByName.length,
            conflicts: result.conflicts,
          },
          ...(actorId ? { actorId } : {}),
          actorName,
        });
      }
    }

    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Matched existing by code: ${result.existingMatchedByCode}`);
      console.log(`Matched existing by type+name: ${result.existingMatchedByName}`);
      console.log(`Missing: ${result.missing.length}`);
      for (const entry of result.missing) {
        console.log(`  ${apply && result.created.some((row) => row.id && row.code === entry.code) ? "created" : "create "} ${entry.code} ${entry.name} (${entry.type}, ${entry.category})`);
      }
      if (result.conflicts.length > 0) {
        console.log(`Code conflicts left unchanged: ${result.conflicts.length}`);
        for (const conflict of result.conflicts) {
          console.log(`  ${conflict.code} ${conflict.name}: code already used by ${conflict.existingCode} ${conflict.existingName} (${conflict.existingType})`);
        }
      }
      if (apply) {
        console.log(`Created: ${result.created.length}`);
        console.log("Existing accounts were not renamed, remapped, updated or deactivated.");
      } else {
        console.log("Dry run complete. Nothing was written. Re-run with --apply to create the missing accounts.");
      }
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
