"use client";

import { adminOrganizationsService } from "@/features/admin-organizations/services/admin-organizations.service";
import type { MemberPage } from "@/features/admin-organizations/types/admin-organizations";
import { useAsyncResource } from "@/hooks/useAsyncResource";

/** The memberships of one organization, one page. `enabled=false` waits until an organization is chosen. */
export function useOrganizationMembers(organizationId: string, includeEnded: boolean, page: number) {
  return useAsyncResource<MemberPage>(() => adminOrganizationsService.list(organizationId, includeEnded, page), [organizationId, includeEnded, page], organizationId !== "");
}
