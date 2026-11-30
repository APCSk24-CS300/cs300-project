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
}

/** data-model §2.7 — held only in the wizard's memory (FR-036c). */
export interface CreatedAccount {
  account: AccountSummary;
  temporaryPassword: string;
}

/** data-model §2.8 */
export interface RolePermissions {
  role: RoleCode;
  permissions: { code: string; description: string }[];
}

/** One permission of the system (contract `Permission`). */
export interface PermissionOption {
  id: string;
  code: string;
  description: string;
}

/** A role with its permissions and `version` (the ETag used as If-Match when they are replaced). */
export interface RolePermissionSet {
  roleId: string;
  role: RoleCode;
  permissions: PermissionOption[];
  version: number;
}

/** data-model §2.10 (analysis C3: components never see FacultySummary). */
export interface Faculty {
  id: string;
  code: string;
  name: string;
}
