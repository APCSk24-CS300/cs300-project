"use client";

import { useAsyncResource, type ResourceStatus } from "@/hooks/useAsyncResource";
import { registrationService, type RegistrationService } from "@/features/registrations/services/registration.service";
import type { MyRegistration } from "@/features/registrations/types/registration";

export interface MyRegistrationsState {
  status: ResourceStatus | "empty";
  registrations: MyRegistration[];
  error: unknown;
  reload: () => void;
}

/** UC-12: the caller's registrations (A1 empty, A4 retryable error). */
export function useMyRegistrations(service: RegistrationService = registrationService): MyRegistrationsState {
  const resource = useAsyncResource(() => service.listMyRegistrations(), ["my-registrations"]);
  const registrations = resource.data ?? [];
  const status = resource.status === "success" && registrations.length === 0 ? "empty" : resource.status;
  return { status, registrations, error: resource.error, reload: resource.retry };
}
