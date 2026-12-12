import type { RoleCode } from "@/libs/roles";

export type AccountStatus = "active" | "inactive";

/** data-model §2.5 */
export interface AccountSummary {
  id: string;
  fullName: string;
  email: string;
  /** null only for a broken account (no valid role) coming from the server. */
  role: RoleCode | null;
  status: AccountStatus;
  studentNumber: string | null;
  createdAt: Date;
}

export interface AccountPage {
  items: AccountSummary[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface AccountListQuery {
  search?: string;
  role?: RoleCode;
  page: number;
}

/** One account with everything the details screen shows (UC-29). `version` is the ETag used as If-Match. */
export interface AccountDetails extends AccountSummary {
  phoneNumber: string | null;
  faculty: Faculty | null;
  permissions: string[];
  version: number;
}

/** What an administrator may change on an account, with the audit reason. */
export interface AccountEdit {
  fullName?: string;
  phoneNumber?: string | null;
  reason: string;
}

/** data-model §2.6 — wizard form state. */
export interface NewAccountDraft {
  email: string;
  fullName: string;
  role: RoleCode;
  phoneNumber: string;
  studentNumber: string;
  facultyId: string;
  temporaryPassword: string;
  passwordOverridden: boolean;
  /** The reviewed permission set (spec 008 FR-008). Absent: the server gives the role default. */
  permissionIds?: string[];
}

/** data-model §2.7 — held only in the wizard's memory (FR-036c). */
export interface CreatedAccount {
  account: AccountSummary;
  temporaryPassword: string;
}

/** One permission of the system (contract `Permission`). */
export interface PermissionOption {
  id: string;
  code: string;
  description: string;
}

/**
 * A role: its default `permissions` (copied to new accounts), the fixed `allowed` set it can never exceed, and
 * `version` (the ETag used as If-Match when the default is replaced or applied).
 */
export interface RolePermissionSet {
  roleId: string;
  role: RoleCode;
  permissions: PermissionOption[];
  allowed: PermissionOption[];
  version: number;
}

/** Why the signed-in administrator cannot change an account's permissions. */
export type PermissionReadOnlyReason = "self" | "administrators_manage_required" | "roles_manage_required";

/** The permission set of one account (spec 008). */
export interface AccountPermissions {
  userId: string;
  role: RoleCode;
  permissions: PermissionOption[];
  allowed: PermissionOption[];
  roleDefault: PermissionOption[];
  version: number;
  readOnlyReason: PermissionReadOnlyReason | null;
}

/** One account that applying a role default would change. */
export interface DefaultApplicationAccount {
  userId: string;
  fullName: string;
  email: string;
  status: AccountStatus;
  added: string[];
  removed: string[];
}

export interface DefaultApplicationPreview {
  version: number;
  accounts: DefaultApplicationAccount[];
}

/** data-model §2.10 (analysis C3: components never see FacultySummary). */
export interface Faculty {
  id: string;
  code: string;
  name: string;
}
