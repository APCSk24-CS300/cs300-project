import { api, unwrap } from "@/libs/api-client";
import { isRoleCode, type RoleCode } from "@/libs/roles";
import {
  toAccountDetails,
  toAccountPermissions,
  toDefaultApplicationPreview,
  toRolePermissionSet,
  toAccountPage,
  toAccountSummary,
  toCreateUserRequest,
  toFaculties,
} from "@/features/admin-users/mappers/admin-users.mapper";
import type {
  AdminUserResponseDTO,
  AccountPermissionsResponseDTO,
  DefaultApplicationPreviewResponseDTO,
  FacultyListResponseDTO,
  RoleListResponseDTO,
  RolePermissionsResponseDTO,
  UserListResponseDTO,
} from "@/features/admin-users/types/admin-users.dto";
import type {
  AccountDetails,
  AccountEdit,
  AccountListQuery,
  AccountPage,
  AccountPermissions,
  AccountSummary,
  DefaultApplicationPreview,
  Faculty,
  NewAccountDraft,
  RolePermissionSet,
} from "@/features/admin-users/types/admin-users";

/** UC-29 service contract (C-IV v1.1.0): one HTTP implementation, mocked by MSW. Domain types only (C-V). */
export interface AdminUsersService {
  listUsers(query: AccountListQuery, signal?: AbortSignal): Promise<AccountPage>;
  createUser(draft: NewAccountDraft): Promise<AccountSummary>;
  /** One account with its permissions and `version` (the ETag). */
  getUser(id: string): Promise<AccountDetails>;
  /** Edit name or phone. `version` is sent as If-Match; a stale value fails with `PRECONDITION_FAILED`. */
  updateUser(id: string, edit: AccountEdit, version: number): Promise<AccountDetails>;
  /** Replace the single role (UC-29, BR-ADM-12). The account gets `permissionIds`, or the default of the new role. */
  changeRole(id: string, role: RoleCode, reason: string, version: number, permissionIds?: string[]): Promise<AccountDetails>;
  /** One account's own permission set with the allowed set and the role default. */
  getAccountPermissions(id: string): Promise<AccountPermissions>;
  /** Replaces the set of one account. `version` is sent as If-Match. */
  replaceAccountPermissions(id: string, permissionIds: string[], reason: string, version: number): Promise<AccountPermissions>;
  /** A new temporary password for one account, shown once (recovery after a lost import confirmation). */
  reissueTemporaryPassword(id: string, reason: string): Promise<string>;
  /** Enable or disable the account; accounts are never deleted. */
  changeStatus(id: string, status: "active" | "inactive", reason: string, version: number): Promise<AccountDetails>;
  listFaculties(): Promise<Faculty[]>;
  /** The default and allowed set of one role; null when the server does not list the role. */
  getRoleSet(role: RoleCode): Promise<RolePermissionSet | null>;
  /** Every role with its default, allowed set and version. */
  listRoleSets(): Promise<RolePermissionSet[]>;
  /** The accounts that applying the role default would change. */
  previewDefaultApplication(roleId: string): Promise<DefaultApplicationPreview>;
  /** Applies the default to exactly the listed accounts. Resolves with how many changed. */
  applyDefault(roleId: string, userIds: string[], reason: string, version: number): Promise<number>;
  /** Replaces the default of a role (new accounts only). `version` is sent as If-Match. */
  replaceRolePermissions(roleId: string, permissionIds: string[], reason: string, version: number): Promise<RolePermissionSet>;
}

export const ACCOUNT_PAGE_SIZE = 10;

const userPath = (id: string) => `/admin/users/${encodeURIComponent(id)}`;
const applicationPath = (roleId: string) => `/admin/roles/${encodeURIComponent(roleId)}/default-application`;
const ifMatch = (version: number) => ({ "If-Match": `"${version}"` });

class HttpAdminUsersService implements AdminUsersService {
  async listUsers(query: AccountListQuery, signal?: AbortSignal) {
    const params = new URLSearchParams({
      page: String(query.page),
      limit: String(ACCOUNT_PAGE_SIZE),
      sortBy: "createdAt",
      sortOrder: "desc",
    });
    if (query.search?.trim()) params.set("search", query.search.trim());
    if (query.role) params.set("role", query.role);
    const response = await api.get<UserListResponseDTO>(`/admin/users?${params.toString()}`, { signal });
    return toAccountPage(response.data);
  }

  async createUser(draft: NewAccountDraft) {
    const response = await api.post<AdminUserResponseDTO>("/admin/users", toCreateUserRequest(draft));
    return toAccountSummary(unwrap(response));
  }

  async getUser(id: string) {
    return toAccountDetails(unwrap(await api.get<AdminUserResponseDTO>(userPath(id))));
  }

  async updateUser(id: string, edit: AccountEdit, version: number) {
    const body: Record<string, unknown> = { reason: edit.reason.trim() };
    if (edit.fullName !== undefined) body.fullName = edit.fullName.trim();
    if (edit.phoneNumber !== undefined) body.phoneNumber = edit.phoneNumber === null ? null : edit.phoneNumber.trim() || null;
    const response = await api.patch<AdminUserResponseDTO>(userPath(id), body, { headers: ifMatch(version) });
    return toAccountDetails(unwrap(response));
  }

  async changeRole(id: string, role: RoleCode, reason: string, version: number, permissionIds?: string[]) {
    const body = { role, reason: reason.trim(), ...(permissionIds ? { permissionIds } : {}) };
    const response = await api.put<AdminUserResponseDTO>(`${userPath(id)}/role`, body, { headers: ifMatch(version) });
    return toAccountDetails(unwrap(response));
  }

  async getAccountPermissions(id: string) {
    return toAccountPermissions(unwrap(await api.get<AccountPermissionsResponseDTO>(`${userPath(id)}/permissions`)));
  }

  async replaceAccountPermissions(id: string, permissionIds: string[], reason: string, version: number) {
    const response = await api.put<AccountPermissionsResponseDTO>(
      `${userPath(id)}/permissions`,
      { permissionIds, reason: reason.trim() },
      { headers: ifMatch(version) },
    );
    return toAccountPermissions(unwrap(response));
  }

  async previewDefaultApplication(roleId: string) {
    return toDefaultApplicationPreview(unwrap(await api.get<DefaultApplicationPreviewResponseDTO>(applicationPath(roleId))));
  }

  async applyDefault(roleId: string, userIds: string[], reason: string, version: number) {
    const response = await api.post<{ success: boolean; data: { updated: number } }>(
      applicationPath(roleId),
      { userIds, reason: reason.trim() },
      { headers: ifMatch(version) },
    );
    return unwrap(response).updated;
  }

  async changeStatus(id: string, status: "active" | "inactive", reason: string, version: number) {
    const response = await api.patch<AdminUserResponseDTO>(`${userPath(id)}/status`, { status, reason: reason.trim() }, { headers: ifMatch(version) });
    return toAccountDetails(unwrap(response));
  }

  async reissueTemporaryPassword(id: string, reason: string) {
    const response = await api.post<{ success: boolean; data: { temporaryPassword: string } }>(`${userPath(id)}/temporary-password`, { reason: reason.trim() });
    return unwrap(response).temporaryPassword;
  }

  async listFaculties() {
    const response = await api.get<FacultyListResponseDTO>("/admin/faculties");
    return toFaculties(response.data ?? []);
  }

  async listRoleSets() {
    const roles = unwrap(await api.get<RoleListResponseDTO>("/admin/roles"));
    const sets: RolePermissionSet[] = [];
    for (const r of roles) {
      if (!r.id || !isRoleCode(r.code)) continue;
      const response = await api.get<RolePermissionsResponseDTO>(`/admin/roles/${encodeURIComponent(r.id)}/permissions`);
      sets.push(toRolePermissionSet(r.code, r.id, unwrap(response)));
    }
    return sets;
  }

  async replaceRolePermissions(roleId: string, permissionIds: string[], reason: string, version: number) {
    const response = await api.put<RolePermissionsResponseDTO>(
      `/admin/roles/${encodeURIComponent(roleId)}/permissions`,
      { permissionIds, reason: reason.trim() },
      { headers: ifMatch(version) },
    );
    const data = unwrap(response);
    const role = data.role?.code;
    return toRolePermissionSet(isRoleCode(role) ? role : "student", roleId, data);
  }

  async getRoleSet(role: RoleCode) {
    const roles = unwrap(await api.get<RoleListResponseDTO>("/admin/roles"));
    const match = roles.find((r) => r.code === role);
    if (!match?.id) return null;
    const response = await api.get<RolePermissionsResponseDTO>(`/admin/roles/${encodeURIComponent(match.id)}/permissions`);
    return toRolePermissionSet(role, match.id, unwrap(response));
  }
}

export const adminUsersService: AdminUsersService = new HttpAdminUsersService();
