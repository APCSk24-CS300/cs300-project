"use client";

import { adminUsersService } from "@/features/admin-users/services/admin-users.service";
import type { RolePermissionSet } from "@/features/admin-users/types/admin-users";
import { useAsyncResource } from "@/hooks/useAsyncResource";

/** Every role with its default, allowed set and version (UC-29 step 3). */
export function useRolePermissionEditor() {
  return useAsyncResource<RolePermissionSet[]>(() => adminUsersService.listRoleSets(), []);
}
