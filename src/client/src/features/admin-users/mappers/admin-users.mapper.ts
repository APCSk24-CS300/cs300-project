import { isRoleCode, type RoleCode } from "@/libs/roles";
import type {
  AdminUserDTO,
  PermissionDTO,
  AccountPermissionsResponseDTO,
  DefaultApplicationPreviewResponseDTO,
  CreateUserRequestWithPassword,
  FacultySummaryDTO,
  RolePermissionsResponseDTO,
  UserListResponseDTO,
} from "@/features/admin-users/types/admin-users.dto";
import type {
  AccountDetails,
  AccountPermissions,
  DefaultApplicationPreview,
  PermissionOption,
  RolePermissionSet,
  AccountPage,
  AccountSummary,
  Faculty,
  NewAccountDraft,
} from "@/features/admin-users/types/admin-users";

export function toAccountSummary(dto: AdminUserDTO): AccountSummary {
  return {
    id: dto.id ?? "",
    fullName: dto.fullName ?? "",
    email: dto.email ?? "",
    role: isRoleCode(dto.role) ? dto.role : null,
    status: dto.status === "inactive" ? "inactive" : "active",
    studentNumber: dto.studentNumber ?? null,
    createdAt: new Date(dto.createdAt ?? 0),
  };
}

export function toAccountDetails(dto: AdminUserDTO): AccountDetails {
  const faculty = dto.faculty ? toFaculty(dto.faculty) : null;
  return {
    ...toAccountSummary(dto),
    phoneNumber: dto.phoneNumber ?? null,
    faculty,
    permissions: dto.permissions ?? [],
    version: dto.version ?? 1,
  };
}

export function toAccountPage(dto: UserListResponseDTO["data"]): AccountPage {
  return {
    items: (dto.items ?? []).map(toAccountSummary),
    page: dto.pagination.page,
    limit: dto.pagination.limit,
    totalItems: dto.pagination.totalItems,
    totalPages: Math.max(1, dto.pagination.totalPages),
  };
}

/** Drops student fields for non-students, '' → null, trims phone, temporaryPassword → initialPassword (GAP-C). */
export function toCreateUserRequest(draft: NewAccountDraft): CreateUserRequestWithPassword {
  const isStudent = draft.role === "student";
  const phone = draft.phoneNumber.trim();
  return {
    email: draft.email.trim().toLowerCase(),
    fullName: draft.fullName.trim(),
    role: draft.role,
    studentNumber: isStudent ? draft.studentNumber.trim() || null : null,
    facultyId: isStudent ? draft.facultyId || null : null,
    phoneNumber: phone || null,
    initialPassword: draft.temporaryPassword,
    ...(draft.permissionIds ? { permissionIds: draft.permissionIds } : {}),
  };
}

export function toPermissionOption(dto: PermissionDTO): PermissionOption | null {
  return dto.id && dto.code ? { id: dto.id, code: dto.code, description: dto.description ?? "" } : null;
}

const toPermissionOptions = (dtos: PermissionDTO[] | undefined): PermissionOption[] =>
  (dtos ?? [])
    .map(toPermissionOption)
    .filter((p): p is PermissionOption => p !== null)
    .sort((x, y) => x.code.localeCompare(y.code));

export function toRolePermissionSet(role: RoleCode, roleId: string, dto: RolePermissionsResponseDTO["data"]): RolePermissionSet {
  return {
    roleId,
    role,
    permissions: toPermissionOptions(dto.permissions),
    allowed: toPermissionOptions(dto.allowed as PermissionDTO[] | undefined),
    version: dto.version ?? 1,
  };
}

export function toAccountPermissions(dto: AccountPermissionsResponseDTO["data"]): AccountPermissions {
  return {
    userId: dto.userId,
    role: isRoleCode(dto.role) ? dto.role : "student",
    permissions: toPermissionOptions(dto.permissions),
    allowed: toPermissionOptions(dto.allowed),
    roleDefault: toPermissionOptions(dto.roleDefault),
    version: dto.version,
    readOnlyReason: dto.readOnlyReason ?? null,
  };
}

export function toDefaultApplicationPreview(dto: DefaultApplicationPreviewResponseDTO["data"]): DefaultApplicationPreview {
  return {
    version: dto.version,
    accounts: dto.accounts.map((a) => ({ ...a, status: a.status === "inactive" ? "inactive" : "active" })),
  };
}

export function toFaculty(dto: FacultySummaryDTO): Faculty | null {
  if (!dto.id || !dto.name) {
    return null;
  }
  return { id: dto.id, code: dto.code ?? "", name: dto.name };
}

export function toFaculties(dtos: FacultySummaryDTO[]): Faculty[] {
  return dtos
    .map(toFaculty)
    .filter((f): f is Faculty => f !== null)
    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
}
