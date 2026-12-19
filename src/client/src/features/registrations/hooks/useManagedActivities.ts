"use client";

import { useAsyncResource, type ResourceStatus } from "@/hooks/useAsyncResource";
import { registrationService, type RegistrationService } from "@/features/registrations/services/registration.service";
import type { ManagedActivity } from "@/features/registrations/types/registration";

export interface ManagedActivitiesState {
  status: ResourceStatus | "empty";
  activities: ManagedActivity[];
  error: unknown;
  reload: () => void;
}

/** UC-14 step 1: activities assigned to the calling manager. */
export function useManagedActivities(service: RegistrationService = registrationService): ManagedActivitiesState {
  const resource = useAsyncResource(() => service.listManagedActivities(), ["managed-activities"]);
  const activities = resource.data ?? [];
  const status = resource.status === "success" && activities.length === 0 ? "empty" : resource.status;
  return { status, activities, error: resource.error, reload: resource.retry };
}
