"use client";

import { useAsyncResource, type ResourceStatus } from "@/hooks/useAsyncResource";
import { registrationService, type RegistrationService } from "@/features/registrations/services/registration.service";
import type { ActivityRegistrationList, ManagerRegistrationFilters } from "@/features/registrations/types/registration";

export interface ActivityRegistrationsState {
  status: ResourceStatus | "idle";
  list: ActivityRegistrationList | null;
  error: unknown;
  reload: () => void;
}

/**
 * UC-14 steps 2-4: registrations of the selected activity with the given filters. `idle` until an activity
 * is chosen. A new activity or filter set starts a new request; late answers are ignored.
 */
export function useActivityRegistrations(
  activityId: string | null,
  filters: ManagerRegistrationFilters,
  service: RegistrationService = registrationService,
): ActivityRegistrationsState {
  const resource = useAsyncResource(
    () => service.listActivityRegistrations(activityId ?? "", filters),
    ["activity-registrations", activityId, filters],
    activityId !== null,
  );
  if (activityId === null) return { status: "idle", list: null, error: null, reload: resource.retry };
  return { status: resource.status, list: resource.data, error: resource.error, reload: resource.retry };
}
