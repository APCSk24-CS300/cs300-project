"use client";

import { adminUsersService } from "@/features/admin-users/services/admin-users.service";
import type { PermissionOption, RolePermissionSet } from "@/features/admin-users/types/admin-users";
import { useAsyncResource } from "@/hooks/useAsyncResource";

export interface RolePermissionEditorData {
  roles: RolePermissionSet[];
  permissions: PermissionOption[];
}

/** Every role with its permissions and version, and the list of all permissions (UC-29 step 3). */
export function useRolePermissionEditor() {
  return useAsyncResource<RolePermissionEditorData>(async () => {
    const [roles, permissions] = await Promise.all([adminUsersService.listRoleSets(), adminUsersService.listPermissions()]);
    return { roles, permissions };
  }, []);
}
