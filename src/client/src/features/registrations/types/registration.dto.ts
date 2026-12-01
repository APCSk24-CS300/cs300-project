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
  location: string;
  capacity: number | null;
  confirmedCount: number;
  format?: "online"|"offline"|"hybrid"; campus?: string|null; room?: string|null; onlineAccessUrl?: string|null;
};

export type SelectedSessionDTO = {
  id: string;
  startsAt: string;
  endsAt: string;
  location: string;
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
  capacity: number;
  confirmedCount: number;
  availableSeats: number;
  waitlistEnabled: boolean;
  waitlistCount: number;
  registrationOpensAt: string;
  registrationClosesAt: string;
  registrationState: RegistrationStateDTO;
  myRegistration: { id: string; status: RegistrationStatusDTO; queuePosition: number | null } | null;
};

export type ActivityDetailDTO = ActivitySummaryDTO & {
  description: string | null;
  eligibilityNotes: string | null;
  eligibleFaculties: { id: string; name: string }[];
  eligible: boolean;
  sessions: ActivitySessionDTO[];
  minSessionsRequired: number | null;
  cancellationDeadline: string | null;
  waitlistAvailable: boolean;
  semester?: {id:number;name:string;startsAt:string;endsAt:string};
  topic?: "A"|"B"|"neither"; eligibilityYears?: {from:number|null;through:number|null};
  score?: {basePoints:number;criterionId:string;criterion:string}|null;
  announcements?: {id:string;title:string;body:string;publishedAt:string}[]; isFollowed?: boolean|null;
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
  capacity: number;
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
