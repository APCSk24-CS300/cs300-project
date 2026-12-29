/** Domain types of Activity Registration (UC-10..UC-14). Components and hooks use these, never the DTOs. */

export type RegistrationStatus = "confirmed" | "waitlisted" | "cancelled" | "pending_approval" | "rejected";
/** Whether a student can register for an activity right now. */
export type RegistrationState = "upcoming" | "open" | "closed" | "full";
export type ActivityStatus = "draft" | "published" | "ongoing" | "completed" | "cancelled";

export interface SelectedSession {
  id: string;
  startsAt: Date;
  endsAt: Date;
  location: string | null;
}

export interface ActivitySession extends SelectedSession {
  /** Null when only the activity capacity applies. */
  capacity: number | null;
  confirmedCount: number;
  isFull: boolean;
  accessMode?: "online"|"offline"|"hybrid"; accessLink?: string|null;
  /** specs/011: the structured room; `location` stays the composed label. */
  roomId?: string|null; room?: import("@/features/reference-data/types/reference-data").SessionRoom|null;
}

export interface MyRegistrationRef {
  id: string;
  status: RegistrationStatus;
  queuePosition: number | null;
}

export interface OpenActivity {
  id: string;
  title: string;
  category: string;
  organization: string;
  startsAt: Date | null;
  endsAt: Date | null;
  location: string | null;
  sessionCount: number;
  capacity: number | null;
  confirmedCount: number;
  availableSeats: number | null;
  waitlistEnabled: boolean;
  waitlistCount: number;
  registrationOpensAt: Date;
  registrationClosesAt: Date;
  registrationState: RegistrationState;
  myRegistration: MyRegistrationRef | null;
}

export interface ActivityRegistrationDetail extends OpenActivity {
  description: string | null;
  descriptionDoc?: import('@/libs/rich-document').RichDoc | null;
  eligibilityNotes: string | null;
  /** Empty means every faculty may register. */
  eligibleFaculties: { id: string; name: string }[];
  eligible: boolean | null;
  /** UI-009: why `eligible` is false when it is not a participation filter of the activity. */
  ineligibleReason?: "TERM_NOT_IN_PROGRAM" | null;
  sessions: ActivitySession[];
  /** Sessions can be chosen when there is more than one. */
  hasSelectableSessions: boolean;
  minSessionsRequired: number | null;
  cancellationDeadline: Date | null;
  waitlistAvailable: boolean;
  activityStatus?: ActivityStatus;
  semester?: {id:number;name:string;startsAt:Date;endsAt:Date};
  semesters?: {id:number;name:string;startsAt:Date;endsAt:Date}[];
  scoringSemester?: {id:number;name:string}|null;
  /** specs/011: empty or absent = every program; the scoring term of the signed-in student, or why it is unknown. */
  eligiblePrograms?: { id: string; name: string }[];
  scoringTerm?: import("@/features/reference-data/types/reference-data").ResolvedTerm|null;
  scoringTermReason?: import("@/features/reference-data/types/reference-data").ScoringTermReason|null;
  topic?: "a"|"b"|"neither"; eligibleEnrollmentYears?: number[];
  minAttendedSessions?: number|null;
  score?: {basePoints:number;criterionId:string;criterion:string}|null;
  announcements?: {id:string;title:string;body:string;publishedAt:Date}[]; isFollowed?: boolean|null;
  files?: {attachmentId:string;fileName:string;sizeBytes:number}[];
}

export interface MyRegistration {
  id: string;
  activityId: string;
  activityTitle: string;
  activityStatus: ActivityStatus;
  status: RegistrationStatus;
  attemptNumber: number;
  registeredAt: Date;
  confirmedAt: Date | null;
  waitlistedAt: Date | null;
  queuePosition: number | null;
  sessions: SelectedSession[];
  cancellationDeadline: Date | null;
  canCancel: boolean;
  canLeaveWaitlist: boolean;
}

export type RegistrationWarningCode = "BELOW_MIN_SESSIONS" | "SCHEDULE_CONFLICT";

export interface RegistrationWarning {
  code: RegistrationWarningCode;
  message: string;
}

export interface RegisterResult {
  registration: MyRegistration;
  warnings: RegistrationWarning[];
}

export interface RegisterRequest {
  sessionIds?: string[];
  joinWaitlist?: boolean;
  acknowledgeConflicts?: boolean;
}

export interface ManagedActivity {
  id: string;
  title: string;
  status: ActivityStatus;
  startsAt: Date | null;
  capacity: number | null;
  confirmedCount: number;
  waitlistedCount: number;
  cancelledCount: number;
  waitlistEnabled: boolean;
  registrationOpensAt: Date;
  registrationClosesAt: Date;
}

export interface ManagerRegistration {
  id: string;
  status: RegistrationStatus;
  attemptNumber: number;
  registeredAt: Date;
  confirmedAt: Date | null;
  queuePosition: number | null;
  student: { id: string; fullName: string; email: string; facultyId: string; facultyName: string; enrollmentYear: number };
  sessions: SelectedSession[];
}

export interface ActivityRegistrationList {
  activity: ManagedActivity;
  items: ManagerRegistration[];
}

export type ManagerStatusFilter = "confirmed" | "waitlisted" | "cancelled";

export interface ManagerRegistrationFilters {
  status?: ManagerStatusFilter;
  facultyId?: string;
  enrollmentYear?: number;
  q?: string;
}

export interface ManagerCancelResult {
  registrationId: string;
  outcome: "cancelled" | "removed";
  promotedCount: number;
}

/** Machine codes the API sends in `payload.data.details[].code` (contracts/registration-api.md). */
export type RegistrationErrorCode =
  | "REGISTRATION_CLOSED"
  | "NOT_ELIGIBLE"
  | "ALREADY_REGISTERED"
  | "WAITLIST_AVAILABLE"
  | "ACTIVITY_FULL"
  | "SESSION_FULL"
  | "SCHEDULE_CONFLICT"
  | "SESSION_REQUIRED"
  | "INVALID_SESSION"
  | "CANCELLATION_CLOSED"
  | "INVALID_STATE"
  | "REQUIRED";

/** A failed registration action, ready to show: the code to branch on and display-ready text. */
export interface RegistrationProblem {
  code: RegistrationErrorCode | null;
  message: string;
  /** One line per detail (e.g. each overlapping activity). */
  details: string[];
  /** The caller lacks permission or does not own the record. */
  forbidden: boolean;
}
