import { msg } from "@/i18n/message";
/** Two-step CSV/XLSX import (UC-29, spec FR-009..FR-014): domain types of the screens. */

export type ImportResource = "users" | "user-role" | "activity-categories" | "score-criteria";

export const IMPORT_RESOURCE_LABEL: Record<ImportResource, string> = {
  users: msg("imports.resource.users"),
  "user-role": msg("imports.resource.userRole"),
  "activity-categories": msg("imports.resource.categories"),
  "score-criteria": msg("imports.resource.criteria"),
};

export const IMPORT_RESOURCE_HELP: Record<ImportResource, string> = {
  users: msg("imports.help.users"),
  "user-role": msg("imports.help.userRole"),
  "activity-categories": msg("imports.help.categories"),
  "score-criteria": msg("imports.help.criteria"),
};

export interface ImportRowError {
  field: string;
  code: string;
  message: string;
}

export interface ImportRow {
  rowNumber: number;
  status: "valid" | "invalid";
  action: "create" | "update" | "none" | null;
  errors: ImportRowError[];
  proposedValues: Record<string, unknown>;
}

export interface ImportCredential {
  rowNumber: number;
  userId: string;
  email: string;
  temporaryPassword: string;
}

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
  /** Only in the confirm response that created the accounts; never again. */
  credentials: ImportCredential[];
}

export interface ImportSession {
  id: string;
  resource: ImportResource;
  status: "validated" | "confirmed" | "cancelled" | "expired";
  fileName: string;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  rows: ImportRow[];
  result: ImportResult | null;
  /** Shown before confirming: affected semesters and how many existing records the change touches (UC-30 step 5). */
  impact: { affectedSemesters: string[]; affectedRecords: number };
  createdAt: Date;
  expiresAt: Date;
}
