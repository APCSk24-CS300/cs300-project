"use client";

import { useAsyncResource, type ResourceStatus } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { registrationService, type RegistrationService } from "@/features/registrations/services/registration.service";
import type { ActivityRegistrationDetail } from "@/features/registrations/types/registration";

export interface ActivityDetailState {
  status: ResourceStatus | "not-found";
  activity: ActivityRegistrationDetail | null;
  error: unknown;
  /** Reloads after a registration change so counts and the caller's entry are current. */
  reload: () => void;
}

/** UC-10 step 2: one activity for the registration screen. A 404 is its own state (hidden or unknown activity). */
export function useActivityDetail(activityId: string, service: RegistrationService = registrationService): ActivityDetailState {
  const resource = useAsyncResource(() => service.getActivity(activityId), ["activity-detail", activityId]);
  const notFound = resource.status === "error" && isApiError(resource.error) && resource.error.status === 404;
  return {
    status: notFound ? "not-found" : resource.status,
    activity: resource.data,
    error: resource.error,
    reload: resource.retry,
  };
}
