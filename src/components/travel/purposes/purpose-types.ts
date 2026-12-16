import type { PurposeFieldDef } from "@/lib/travel/purpose-schema";

export type PurposeRow = {
  _id: string;
  code: string;
  name: string;
  nameBn?: string;
  category: string;
  description?: string;
  isActive: boolean;
  isSystem: boolean;
  usageCount: number;
  sortOrder?: number;
  icon?: string;
  color?: string;
  schemaVersion?: number;
  formFields: PurposeFieldDef[];
  createdAt?: string;
  updatedAt?: string;
};

export type PurposeSummary = {
  totalServices: number;
  activeServices: number;
  inactiveServices: number;
  categoryCount: number;
  systemServices: number;
  customServices: number;
  usedServices: number;
  unusedServices: number;
  totalUsageCount: number;
  uniqueInvoiceCount: number;
};

export type PurposeCapabilities = {
  canManage: boolean;
  canZkteco: boolean;
  canViewInvoices: boolean;
};

export type PurposeActivityRow = {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  actorName: string;
  meta: Record<string, unknown>;
  createdAt: string | null;
};

export const PURPOSE_ACTION_LABELS: Record<string, string> = {
  create: "Service Created",
  update: "Service Updated",
  activate: "Service Activated",
  deactivate: "Service Deactivated",
  delete: "Service Deleted",
  duplicate: "Configuration Duplicated",
  fields_updated: "Fields Updated",
  age_policy_update: "Age Policy Updated",
  device_config_updated: "Device Configuration Updated",
  device_connection_tested: "Device Connection Tested",
};
