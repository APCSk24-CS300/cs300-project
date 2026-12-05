"use client";

import type { RoleCode } from "@/libs/roles";
import { adminUsersService } from "@/features/admin-users/services/admin-users.service";
import type { RolePermissionSet } from "@/features/admin-users/types/admin-users";
import { useAsyncResource } from "@/hooks/useAsyncResource";

/** The default and allowed set of one role. */
export function useRoleSet(role: RoleCode) {
  return useAsyncResource<RolePermissionSet | null>(() => adminUsersService.getRoleSet(role), [role]);
}
