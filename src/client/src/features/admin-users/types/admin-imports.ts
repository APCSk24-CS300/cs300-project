/** Two-step CSV/XLSX import (UC-29, spec FR-009..FR-014): domain types of the screens. */

export type ImportResource = "users" | "user-role" | "activity-categories" | "score-criteria";

export const IMPORT_RESOURCE_LABEL: Record<ImportResource, string> = {
  users: "Create accounts",
  "user-role": "Change roles",
  "activity-categories": "Activity categories",
  "score-criteria": "Training-score criteria",
};

export const IMPORT_RESOURCE_HELP: Record<ImportResource, string> = {
  users: "Columns: email, fullName, role (required); studentNumber and facultyId (required for students); phoneNumber.",
  "user-role": "Columns: email, role. Each account has exactly one role, so list it once.",
  "activity-categories": "Columns: name (required); description; isActive. An existing name updates that category.",
  "score-criteria":
    "Columns: code, name (required); description; and, to add a rule version, all of semesterId, activationAt, weight, minPoints, maxPoints, semesterCap. Rule versions are created as drafts.",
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
