import type {
  ActivityDetailDTO,
  ActivityRegistrationListDTO,
  ActivitySessionDTO,
  ActivitySummaryDTO,
  ManagedActivityDTO,
  ManagerCancelResultDTO,
  ManagerRegistrationDTO,
  MyRegistrationDTO,
  RegisterRequestDTO,
  RegisterResultDTO,
  SelectedSessionDTO,
} from "@/features/registrations/types/registration.dto";
import type {
  ActivityRegistrationDetail,
  ActivityRegistrationList,
  ActivitySession,
  ManagedActivity,
  ManagerCancelResult,
  ManagerRegistration,
  ManagerRegistrationFilters,
  MyRegistration,
  OpenActivity,
  RegisterRequest,
  RegisterResult,
  RegistrationErrorCode,
  RegistrationProblem,
  SelectedSession,
} from "@/features/registrations/types/registration";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";

function toDate(value: string): Date {
  return new Date(value);
}

function toOptionalDate(value: string | null | undefined): Date | null {
  return value ? new Date(value) : null;
}

export function mapSelectedSession(dto: SelectedSessionDTO): SelectedSession {
  return { id: String(dto.id), startsAt: toDate(dto.startsAt), endsAt: toDate(dto.endsAt), location: dto.location };
}

export function mapActivitySession(dto: ActivitySessionDTO): ActivitySession {
  return {
    ...mapSelectedSession(dto),
    capacity: dto.capacity ?? null,
    confirmedCount: dto.confirmedCount,
    isFull: dto.capacity !== null && dto.confirmedCount >= dto.capacity,
    accessMode:dto.accessMode,accessLink:dto.accessLink,roomId:dto.roomId??null,room:dto.room??null,
  };
}

export function mapOpenActivity(dto: ActivitySummaryDTO): OpenActivity {
  return {
    id: dto.id,
    title: dto.title,
    category: dto.category,
    organization: dto.organization,
    startsAt: toOptionalDate(dto.startsAt),
    endsAt: toOptionalDate(dto.endsAt),
    location: dto.location ?? null,
    sessionCount: dto.sessionCount,
    capacity: dto.capacity,
    confirmedCount: dto.confirmedCount,
    availableSeats: dto.availableSeats === null ? null : Math.max(0, dto.availableSeats),
    waitlistEnabled: dto.waitlistEnabled,
    waitlistCount: dto.waitlistCount,
    registrationOpensAt: toDate(dto.registrationOpensAt),
    registrationClosesAt: toDate(dto.registrationClosesAt),
    registrationState: dto.registrationState,
    myRegistration: dto.myRegistration ? { ...dto.myRegistration } : null,
  };
}

export function mapOpenActivityList(data: unknown): OpenActivity[] {
  return Array.isArray(data) ? data.map((item) => mapOpenActivity(item as ActivitySummaryDTO)) : [];
}

export function mapActivityDetail(dto: ActivityDetailDTO): ActivityRegistrationDetail {
  return {
    ...mapOpenActivity(dto),
    description: dto.description ?? null,
    descriptionDoc: dto.descriptionDoc ?? null,
    eligibilityNotes: dto.eligibilityNotes ?? null,
    eligibleFaculties: (dto.eligibleFaculties ?? []).map((f) => ({ id: f.id, name: f.name })),
    eligible: dto.eligible,
    ineligibleReason: (dto as { ineligibleReason?: "TERM_NOT_IN_PROGRAM" | null }).ineligibleReason ?? null,
    sessions: (dto.sessions ?? []).map(mapActivitySession),
    hasSelectableSessions: (dto.sessions ?? []).length > 1,
    minSessionsRequired: dto.minAttendedSessions ?? dto.minSessionsRequired ?? null,
    minAttendedSessions: dto.minAttendedSessions ?? dto.minSessionsRequired ?? null,
    cancellationDeadline: toOptionalDate(dto.cancellationDeadline),
    waitlistAvailable: dto.waitlistAvailable,
    semester:dto.semester?{...dto.semester,startsAt:toDate(dto.semester.startsAt),endsAt:toDate(dto.semester.endsAt)}:undefined,
    activityStatus:dto.activityStatus,
    semesters:dto.semesters?.map(s=>({...s,startsAt:toDate(s.startsAt),endsAt:toDate(s.endsAt)})),
    scoringSemester:dto.scoringSemester,scoringTerm:dto.scoringTerm??null,scoringTermReason:dto.scoringTermReason??null,eligiblePrograms:dto.eligiblePrograms??[],topic:dto.topic,eligibleEnrollmentYears:dto.eligibleEnrollmentYears,score:dto.score,
    announcements:dto.announcements?.map(a=>({...a,publishedAt:toDate(a.publishedAt)})),isFollowed:dto.isFollowed,
    files:dto.files?.map(f=>({attachmentId:f.attachmentId,fileName:f.fileName,sizeBytes:f.sizeBytes})),
  };
}

export function mapMyRegistration(dto: MyRegistrationDTO): MyRegistration {
  return {
    id: String(dto.id),
    activityId: dto.activityId,
    activityTitle: dto.activityTitle,
    activityStatus: dto.activityStatus,
    status: dto.status,
    attemptNumber: dto.attemptNumber,
    registeredAt: toDate(dto.registeredAt),
    confirmedAt: toOptionalDate(dto.confirmedAt),
    waitlistedAt: toOptionalDate(dto.waitlistedAt),
    queuePosition: dto.status === "waitlisted" ? dto.queuePosition : null,
    sessions: (dto.sessions ?? []).map(mapSelectedSession),
    cancellationDeadline: toOptionalDate(dto.cancellationDeadline),
    canCancel: dto.canCancel,
    canLeaveWaitlist: dto.canLeaveWaitlist,
  };
}

export function mapMyRegistrationList(data: unknown): MyRegistration[] {
  return Array.isArray(data) ? data.map((item) => mapMyRegistration(item as MyRegistrationDTO)) : [];
}

export function mapRegisterResult(dto: RegisterResultDTO): RegisterResult {
  return {
    registration: mapMyRegistration(dto.registration),
    warnings: (dto.warnings ?? []).map((w) => ({ code: w.code, message: w.message })),
  };
}

/** Sends only the fields that are set. */
export function toRegisterRequestDTO(request: RegisterRequest): RegisterRequestDTO {
  const dto: RegisterRequestDTO = {};
  if (request.sessionIds && request.sessionIds.length > 0) dto.sessionIds = [...request.sessionIds];
  if (request.joinWaitlist) dto.joinWaitlist = true;
  if (request.acknowledgeConflicts) dto.acknowledgeConflicts = true;
  return dto;
}

export function mapManagedActivity(dto: ManagedActivityDTO): ManagedActivity {
  return {
    id: dto.id,
    title: dto.title,
    status: dto.status,
    startsAt: toOptionalDate(dto.startsAt),
    capacity: dto.capacity,
    confirmedCount: dto.confirmedCount,
    waitlistedCount: dto.waitlistedCount,
    cancelledCount: dto.cancelledCount,
    waitlistEnabled: dto.waitlistEnabled,
    registrationOpensAt: toDate(dto.registrationOpensAt),
    registrationClosesAt: toDate(dto.registrationClosesAt),
  };
}

export function mapManagedActivityList(data: unknown): ManagedActivity[] {
  return Array.isArray(data) ? data.map((item) => mapManagedActivity(item as ManagedActivityDTO)) : [];
}

export function mapManagerRegistration(dto: ManagerRegistrationDTO): ManagerRegistration {
  return {
    id: String(dto.id),
    status: dto.status,
    attemptNumber: dto.attemptNumber,
    registeredAt: toDate(dto.registeredAt),
    confirmedAt: toOptionalDate(dto.confirmedAt),
    queuePosition: dto.status === "waitlisted" ? dto.queuePosition : null,
    student: { ...dto.student },
    sessions: (dto.sessions ?? []).map(mapSelectedSession),
  };
}

export function mapActivityRegistrationList(dto: ActivityRegistrationListDTO): ActivityRegistrationList {
  return { activity: mapManagedActivity(dto.activity), items: (dto.items ?? []).map(mapManagerRegistration) };
}

export function mapManagerCancelResult(dto: ManagerCancelResultDTO): ManagerCancelResult {
  return { registrationId: String(dto.registrationId), outcome: dto.outcome, promotedCount: dto.promotedCount };
}

/** Query string for the manager list; empty filters are left out. */
export function toManagerFilterQuery(filters: ManagerRegistrationFilters): string {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.facultyId) params.set("facultyId", filters.facultyId);
  if (filters.enrollmentYear !== undefined) params.set("enrollmentYear", String(filters.enrollmentYear));
  const q = filters.q?.trim();
  if (q) params.set("q", q);
  const query = params.toString();
  return query ? `?${query}` : "";
}

const REGISTRATION_CODES = new Set<string>([
  "REGISTRATION_CLOSED", "NOT_ELIGIBLE", "ALREADY_REGISTERED", "WAITLIST_AVAILABLE", "ACTIVITY_FULL",
  "SESSION_FULL", "SCHEDULE_CONFLICT", "SESSION_REQUIRED", "INVALID_SESSION", "CANCELLATION_CLOSED",
  "INVALID_STATE", "REQUIRED",
]);

/**
 * Turns a failed registration call into something to show. Business rule failures (400/409 with a code)
 * use the API's display text; everything else uses the shared copy in `libs/error-messages`.
 */
export function toRegistrationProblem(error: unknown): RegistrationProblem {
  if (!isApiError(error)) {
    return { code: null, message: toUserMessage(error, "load"), details: [], forbidden: false };
  }
  const known = error.details.find((d) => d.code !== undefined && REGISTRATION_CODES.has(d.code));
  if (known && (error.status === 400 || error.status === 409)) {
    const code = known.code as RegistrationErrorCode;
    const details = error.details.length > 1 || code === "SCHEDULE_CONFLICT" || code === "INVALID_SESSION"
      ? error.details.map((d) => d.message)
      : [];
    return { code, message: error.message, details, forbidden: false };
  }
  return {
    code: null,
    message: error.status === 403 ? error.message || toUserMessage(error, "load") : toUserMessage(error, "load"),
    details: [],
    forbidden: error.status === 403,
  };
}
