"use client";

import { useAsyncResource, type ResourceStatus } from "@/hooks/useAsyncResource";
import { registrationService, type RegistrationService } from "@/features/registrations/services/registration.service";
import type { OpenActivity } from "@/features/registrations/types/registration";

export interface OpenActivitiesState {
  status: ResourceStatus | "empty";
  activities: OpenActivity[];
  error: unknown;
  retry: () => void;
}

/** UC-10 step 1: activities open (or opening soon) for registration; loading / empty / error / forbidden / success. */
export function useOpenActivities(service: RegistrationService = registrationService): OpenActivitiesState {
  const resource = useAsyncResource(() => service.listOpenActivities(), ["open-activities"]);
  const activities = resource.data ?? [];
  const status = resource.status === "success" && activities.length === 0 ? "empty" : resource.status;
  return { status, activities, error: resource.error, retry: resource.retry };
}
