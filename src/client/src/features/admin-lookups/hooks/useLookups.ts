"use client";

import { adminLookupsService } from "@/features/admin-lookups/services/admin-lookups.service";
import type { OrganizationOption, SemesterOption } from "@/features/admin-lookups/types/admin-lookups";
import { useAsyncResource } from "@/hooks/useAsyncResource";

/** Semesters for a select. `enabled=false` waits (for example until a form is opened). */
export function useSemesters(enabled = true) {
  return useAsyncResource<SemesterOption[]>(() => adminLookupsService.listSemesters(), ["admin-semesters"], enabled);
}

/** Organizations for a select. */
export function useOrganizations(enabled = true) {
  return useAsyncResource<OrganizationOption[]>(() => adminLookupsService.listOrganizations(), ["admin-organizations"], enabled);
}
