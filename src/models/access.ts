import { Schema, models, model } from "mongoose";

/** Configurable role (built-in roles are seeded with isSystem=true). */
const AccessRoleSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    isSystem: { type: Boolean, default: false },
    /** Legacy compatibility level used by existing role helper functions. */
    compatRole: { type: String, enum: ["viewer", "cashier", "accountant", "manager", "admin"], default: "viewer" },
    grants: { type: Schema.Types.Mixed, default: {} },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    createdByName: { type: String, default: "" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedByName: { type: String, default: "" },
  },
  { timestamps: true, collection: "access_roles" },
);

/** Authorised user-specific permission overrides. */
const AccessOverrideSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    overrides: { type: [Schema.Types.Mixed], default: [] },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedByName: { type: String, default: "" },
  },
  { timestamps: true, collection: "access_overrides" },
);

/** Global permission metadata (version for optimistic concurrency / sync). */
const AccessMetaSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true, collection: "access_meta" },
);

/** Company default and per-user appearance (theme/motion/glass). */
const AppearanceSettingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    theme: { type: String, default: "shukran" },
    motion: { type: Boolean, default: false },
    glass: { type: Boolean, default: false },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedByName: { type: String, default: "" },
  },
  { timestamps: true, collection: "appearance_settings" },
);

export const AccessRole = models.AccessRole || model("AccessRole", AccessRoleSchema);
export const AccessOverride = models.AccessOverride || model("AccessOverride", AccessOverrideSchema);
export const AccessMeta = models.AccessMeta || model("AccessMeta", AccessMetaSchema);
export const AppearanceSetting = models.AppearanceSetting || model("AppearanceSetting", AppearanceSettingSchema);
