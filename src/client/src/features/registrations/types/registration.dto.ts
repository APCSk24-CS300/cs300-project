/**
 * Wire shapes of the Activity Registration API, exactly as the backend sends them inside the
 * `ServiceResponse` envelope (src/specs/006-activity-registration/contracts/registration-api.md).
 */

export type RegistrationStatusDTO = "confirmed" | "waitlisted" | "cancelled" | "pending_approval" | "rejected";
export type RegistrationStateDTO = "upcoming" | "open" | "closed" | "full";
export type ActivityStatusDTO = "draft" | "published" | "ongoing" | "completed" | "cancelled";

export type ActivitySessionDTO = {
  id: string;
  startsAt: string;
  endsAt: string;
  location: string | null;
  capacity: number | null;
  confirmedCount: number;
  accessMode?: "online"|"offline"|"hybrid"; accessLink?: string|null;
  /** specs/011: the room of the session (null for online sessions and legacy free text). */
  roomId?: string|null; room?: import("@/features/reference-data/types/reference-data").SessionRoom|null;
};

export type SelectedSessionDTO = {
  id: string;
  startsAt: string;
  endsAt: string;
  location: string | null;
};

export type ActivitySummaryDTO = {
  id: string;
  title: string;
  category: string;
  organization: string;
  startsAt: string | null;
  endsAt: string | null;
  location: string | null;
  sessionCount: number;
  capacity: number | null;
  confirmedCount: number;
  availableSeats: number | null;
  waitlistEnabled: boolean;
  waitlistCount: number;
  registrationOpensAt: string;
  registrationClosesAt: string;
  registrationState: RegistrationStateDTO;
  myRegistration: { id: string; status: RegistrationStatusDTO; queuePosition: number | null } | null;
};

export type ActivityDetailDTO = ActivitySummaryDTO & {
  description: string | null;
  descriptionDoc?: import('@/libs/rich-document').RichDoc | null;
  eligibilityNotes: string | null;
  eligibleFaculties: { id: string; name: string }[];
  eligible: boolean | null;
  sessions: ActivitySessionDTO[];
  minSessionsRequired: number | null;
  cancellationDeadline: string | null;
  waitlistAvailable: boolean;
  activityStatus?: ActivityStatusDTO;
  semester?: {id:number;name:string;startsAt:string;endsAt:string};
  semesters?: {id:number;name:string;startsAt:string;endsAt:string}[];
  scoringSemester?: {id:number;name:string}|null;
  /** specs/011: programs that may register (empty = all) and the scoring term of the signed-in student. */
  eligiblePrograms?: { id: string; name: string }[];
  scoringTerm?: import("@/features/reference-data/types/reference-data").ResolvedTerm|null;
  scoringTermReason?: import("@/features/reference-data/types/reference-data").ScoringTermReason|null;
  topic?: "a"|"b"|"neither"; eligibleEnrollmentYears?: number[];
  minAttendedSessions?: number|null;
  score?: {basePoints:number;criterionId:string;criterion:string}|null;
  announcements?: {id:string;title:string;body:string;publishedAt:string}[]; isFollowed?: boolean|null;
  files?: {attachmentId:string;fileName:string;sizeBytes:number}[];
};

export type MyRegistrationDTO = {
  id: string;
  activityId: string;
  activityTitle: string;
  activityStatus: ActivityStatusDTO;
  status: RegistrationStatusDTO;
  attemptNumber: number;
  registeredAt: string;
  confirmedAt: string | null;
  waitlistedAt: string | null;
  queuePosition: number | null;
  sessions: SelectedSessionDTO[];
  cancellationDeadline: string | null;
  canCancel: boolean;
  canLeaveWaitlist: boolean;
};

export type RegistrationWarningCodeDTO = "BELOW_MIN_SESSIONS" | "SCHEDULE_CONFLICT";

export type RegisterResultDTO = {
  registration: MyRegistrationDTO;
  warnings: { code: RegistrationWarningCodeDTO; message: string }[];
};

/** Body of POST /activities/{activityId}/registrations. */
export type RegisterRequestDTO = {
  sessionIds?: string[];
  joinWaitlist?: boolean;
  acknowledgeConflicts?: boolean;
};

export type ManagedActivityDTO = {
  id: string;
  title: string;
  status: ActivityStatusDTO;
  startsAt: string | null;
  capacity: number | null;
  confirmedCount: number;
  waitlistedCount: number;
  cancelledCount: number;
  waitlistEnabled: boolean;
  registrationOpensAt: string;
  registrationClosesAt: string;
};

export type ManagerRegistrationDTO = {
  id: string;
  status: RegistrationStatusDTO;
  attemptNumber: number;
  registeredAt: string;
  confirmedAt: string | null;
  queuePosition: number | null;
  student: { id: string; fullName: string; email: string; facultyId: string; facultyName: string; enrollmentYear: number };
  sessions: SelectedSessionDTO[];
};

export type ActivityRegistrationListDTO = {
  activity: ManagedActivityDTO;
  items: ManagerRegistrationDTO[];
};

export type ManagerCancelResultDTO = {
  registrationId: string;
  outcome: "cancelled" | "removed";
  promotedCount: number;
};
