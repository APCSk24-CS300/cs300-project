import {
  mapActivityDetail,
  mapActivityRegistrationList,
  mapManagedActivityList,
  mapManagerCancelResult,
  mapMyRegistration,
  mapMyRegistrationList,
  mapOpenActivityList,
  mapRegisterResult,
  toManagerFilterQuery,
  toRegisterRequestDTO,
} from "@/features/registrations/mappers/registration.mapper";
import type {
  ActivityRegistrationDetail,
  ActivityRegistrationList,
  ManagedActivity,
  ManagerCancelResult,
  ManagerRegistrationFilters,
  MyRegistration,
  OpenActivity,
  RegisterRequest,
  RegisterResult,
} from "@/features/registrations/types/registration";
import type {
  ActivityDetailDTO,
  ActivityRegistrationListDTO,
  ActivitySummaryDTO,
  ManagedActivityDTO,
  ManagerCancelResultDTO,
  MyRegistrationDTO,
  RegisterResultDTO,
} from "@/features/registrations/types/registration.dto";
import { api, unwrapServiceResponse, type ServiceResponseEnvelope } from "@/libs/api-client";

/**
 * Activity Registration operations (UC-10..UC-14). Errors are `ApiError`s; registration rule failures
 * carry their code in `details[].code` (see `toRegistrationProblem`).
 */
export interface RegistrationService {
  /** UC-10: published activities whose registration has not closed. */
  listOpenActivities(): Promise<OpenActivity[]>;
  /** UC-10 step 2: one activity with sessions, capacity, eligibility and the caller's entry. */
  getActivity(activityId: string): Promise<ActivityRegistrationDetail>;
  /** UC-10 / UC-13: register, join the waiting list, or confirm despite a schedule conflict. */
  register(activityId: string, request: RegisterRequest): Promise<RegisterResult>;
  /** UC-12: the caller's registrations, newest first. */
  listMyRegistrations(): Promise<MyRegistration[]>;
  /** UC-11: cancel a Confirmed registration before its deadline. */
  cancelRegistration(registrationId: string): Promise<MyRegistration>;
  /** UC-13 A7: leave a waiting list (the entry is removed). */
  leaveWaitlist(registrationId: string): Promise<void>;
  /** UC-14 step 1: activities assigned to the calling manager. */
  listManagedActivities(): Promise<ManagedActivity[]>;
  /** UC-14 steps 2-4: registrations of one assigned activity. */
  listActivityRegistrations(activityId: string, filters: ManagerRegistrationFilters): Promise<ActivityRegistrationList>;
  /** UC-14 A10: cancel a registration (or remove a waiting entry) with a reason. */
  cancelAsManager(registrationId: string, reason: string): Promise<ManagerCancelResult>;
}

const path = encodeURIComponent;

/**
 * Calls the registration endpoints through the single API client. Mock mode: the MSW handlers in
 * `src/mocks/handlers/registrations.ts` answer; real mode: the backend, through the /api/backend forwarder.
 */
export class RealRegistrationService implements RegistrationService {
  async listOpenActivities(): Promise<OpenActivity[]> {
    const envelope = await api.get<ServiceResponseEnvelope<ActivitySummaryDTO[]>>("/activities/open");
    return mapOpenActivityList(unwrapServiceResponse(envelope));
  }

  async getActivity(activityId: string): Promise<ActivityRegistrationDetail> {
    const envelope = await api.get<ServiceResponseEnvelope<ActivityDetailDTO>>(`/activities/${path(activityId)}`);
    return mapActivityDetail(unwrapServiceResponse(envelope));
  }

  async register(activityId: string, request: RegisterRequest): Promise<RegisterResult> {
    const envelope = await api.post<ServiceResponseEnvelope<RegisterResultDTO>>(
      `/activities/${path(activityId)}/registrations`,
      toRegisterRequestDTO(request),
    );
    return mapRegisterResult(unwrapServiceResponse(envelope));
  }

  async listMyRegistrations(): Promise<MyRegistration[]> {
    const envelope = await api.get<ServiceResponseEnvelope<MyRegistrationDTO[]>>("/registrations/me");
    return mapMyRegistrationList(unwrapServiceResponse(envelope));
  }

  async cancelRegistration(registrationId: string): Promise<MyRegistration> {
    const envelope = await api.post<ServiceResponseEnvelope<MyRegistrationDTO>>(`/registrations/${path(registrationId)}/cancel`);
    return mapMyRegistration(unwrapServiceResponse(envelope));
  }

  async leaveWaitlist(registrationId: string): Promise<void> {
    await api.delete<void>(`/registrations/${path(registrationId)}`);
  }

  async listManagedActivities(): Promise<ManagedActivity[]> {
    const envelope = await api.get<ServiceResponseEnvelope<ManagedActivityDTO[]>>("/manager/registrations/activities");
    return mapManagedActivityList(unwrapServiceResponse(envelope));
  }

  async listActivityRegistrations(activityId: string, filters: ManagerRegistrationFilters): Promise<ActivityRegistrationList> {
    const envelope = await api.get<ServiceResponseEnvelope<ActivityRegistrationListDTO>>(
      `/manager/activities/${path(activityId)}/registrations${toManagerFilterQuery(filters)}`,
    );
    return mapActivityRegistrationList(unwrapServiceResponse(envelope));
  }

  async cancelAsManager(registrationId: string, reason: string): Promise<ManagerCancelResult> {
    const envelope = await api.post<ServiceResponseEnvelope<ManagerCancelResultDTO>>(
      `/manager/registrations/${path(registrationId)}/cancel`,
      { reason },
    );
    return mapManagerCancelResult(unwrapServiceResponse(envelope));
  }
}

export const registrationService: RegistrationService = new RealRegistrationService();
