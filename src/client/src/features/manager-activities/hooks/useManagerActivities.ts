"use client";

import { referenceDataService } from "@/features/reference-data/services/reference-data.service";
import { managerActivityService } from "@/features/manager-activities/services/manager-activity.service";
import type { ActivityListQuery, ManagerActivitySummary, Page, VersionedActivity } from "@/features/manager-activities/types/manager-activities";
import { useAsyncResource } from "@/hooks/useAsyncResource";

/** The manager's activities, one page (UC-18 step 7). `retry` reloads after a change. */
export function useActivityList(query: ActivityListQuery) {
  return useAsyncResource<Page<ManagerActivitySummary>>(() => managerActivityService.list(query), [query.page, query.limit, query.status, query.organizationId, query.q, query.manageable, query.createdByMe]);
}

/** One activity with its version. `retry` loads the latest copy (after a conflict, UC-18 A10). */
export function useActivity(activityId: string) {
  return useAsyncResource<VersionedActivity>(() => managerActivityService.get(activityId), [activityId]);
}

/** Everything the activity form selects from, loaded together so one error and one retry cover the form. */
export function useActivityLookups() {
  return useAsyncResource(async () => {
    // Rooms and programs (specs/011) are optional help: a failure leaves their pickers empty and does not block the form.
    const [organizations, faculties, categories, semesters, campuses, programs] = await Promise.all([
      managerActivityService.organizations(),
      managerActivityService.faculties(),
      managerActivityService.categories(),
      managerActivityService.semesters(),
      referenceDataService.lookupLocations().catch(() => []),
      referenceDataService.lookupPrograms().catch(() => []),
    ]);
    return { organizations, faculties, categories, semesters, campuses, programs };
  }, []);
}

/** The scope line of the activity list: the organizations the manager covers, read on every visit (the server derives it, D-055). */
export function useManagerScope() {
  return useAsyncResource(() => managerActivityService.scope(), []);
}
