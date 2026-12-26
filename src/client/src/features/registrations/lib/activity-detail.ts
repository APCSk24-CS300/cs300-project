import type { DetailStatusKey } from "@/features/activity-discovery/config/statusConfig";
import { FEW_PLACES_MIN, FEW_PLACES_SHARE } from "@/features/activity-discovery/lib/card-model";
import { dayKeyOf, daysBetween } from "@/features/calendar/lib/dates";
import type { ActivityRegistrationDetail, ActivityStatus, RegistrationState } from "@/features/registrations/types/registration";
import { isBlankDoc, isHttpsUrl, textToDoc, type RichDoc } from "@/libs/rich-document";
import { formatQuarterName } from "@/libs/semester";

/**
 * The activity detail page reads only this model (built from the detail response alone, never from a list card, whose
 * registration state can differ). Components never see the domain type or the DTO.
 */

export type ActiveRegistrationStatus = "confirmed" | "waitlisted" | "pending_approval";
export type AccessMode = "online" | "offline" | "hybrid";

export interface DetailSession {
  id: string;
  /** 1-based, in start order. */
  number: number;
  start: Date;
  end: Date;
  location: string | null;
  accessMode: AccessMode;
  /** Only an https address is kept; anything else is never shown as a link. */
  accessLink: string | null;
  /** specs/011: the campus map link of the room (https only); null for online sessions and legacy free text. */
  mapUrl?: string | null;
  /** null: only the activity capacity applies. */
  capacity: number | null;
  confirmedCount: number;
  isFull: boolean;
}

export interface ActivityDetailPageModel {
  id: string;
  title: string;
  organizer: string;
  /** Display names of the semesters ("Q1/2026–2027"), the raw codes formatted. */
  semesters: string[];
  scoringSemester: string | null;
  /** specs/011: the term that counts this activity for the signed-in student ("Semester 1 · 2026-2027"), or null. */
  scoringTerm: string | null;
  /** A student whose term cannot be determined (no program, no calendar, a gap, an unknown end date). */
  scoringTermUnknown: boolean;
  /** Names of the programs that may register; empty: every program. */
  eligiblePrograms: string[];
  category: string;
  /** First session start and last session end; both null when there are no sessions. */
  start: Date | null;
  end: Date | null;
  sessions: DetailSession[];
  hasSelectableSessions: boolean;
  minSessionsRequired: number | null;
  /** null: no seat limit (the contract says integer, the server sends null). */
  capacity: number | null;
  registeredCount: number;
  waitlistCount: number;
  /** null when there is no limit. */
  placesLeft: number | null;
  waitlistEnabled: boolean;
  waitlistAvailable: boolean;
  registrationState: RegistrationState;
  opensAt: Date;
  closesAt: Date;
  cancellationDeadline: Date | null;
  myRegistration: { id: string; status: ActiveRegistrationStatus; queuePosition: number | null } | null;
  isFollowing: boolean;
  /** False for viewers who are not students (the server sends isFollowed: null). */
  canFollow: boolean;
  /** Following can no longer be started once registration has closed. */
  followLocked: boolean;
  /** null: unknown (no student record). Only false means "not eligible". */
  eligible: boolean | null;
  /** UI-009: the student's program has no semester 3, and the activity runs only in one. */
  termNotInProgram: boolean;
  eligibilityNotes: string | null;
  eligibleFaculties: string[];
  /** Empty: every year. */
  eligibleYears: number[];
  activityStatus: ActivityStatus;
  /** null when there is nothing to show. */
  description: RichDoc | null;
  topic: "a" | "b" | "neither" | null;
  score: { basePoints: number; criterion: string } | null;
  announcements: { id: string; title: string; body: string; publishedAt: Date }[];
  files: { id: string; name: string; sizeBytes: number }[];
}

const ACTIVE: readonly string[] = ["confirmed", "waitlisted", "pending_approval"];

function description(detail: ActivityRegistrationDetail): RichDoc | null {
  if (detail.descriptionDoc && !isBlankDoc(detail.descriptionDoc)) return detail.descriptionDoc;
  return detail.description?.trim() ? textToDoc(detail.description) : null;
}

export function toActivityDetailModel(detail: ActivityRegistrationDetail): ActivityDetailPageModel {
  const capacity = detail.capacity ?? null;
  const semesters = (detail.semesters?.length ? detail.semesters : detail.semester ? [detail.semester] : []).map((s) => formatQuarterName(s.name));
  const mine = detail.myRegistration && ACTIVE.includes(detail.myRegistration.status) ? detail.myRegistration : null;
  const sessions = [...detail.sessions]
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .map((s, i): DetailSession => ({
      id: s.id,
      number: i + 1,
      start: s.startsAt,
      end: s.endsAt,
      location: s.location?.trim() ? s.location : null,
      accessMode: s.accessMode ?? "offline",
      accessLink: isHttpsUrl(s.accessLink) ? s.accessLink : null,
      mapUrl: isHttpsUrl(s.room?.mapUrl) ? s.room!.mapUrl : null,
      capacity: s.capacity,
      confirmedCount: s.confirmedCount,
      isFull: s.isFull,
    }));
  return {
    id: detail.id,
    title: detail.title,
    organizer: detail.organization,
    semesters,
    scoringSemester: detail.scoringSemester ? formatQuarterName(detail.scoringSemester.name) : null,
    scoringTerm: detail.scoringTerm ? `${detail.scoringTerm.name} · ${detail.scoringTerm.academicYearCode}` : null,
    scoringTermUnknown: detail.eligible !== null && !detail.scoringTerm && Boolean(detail.scoringTermReason),
    eligiblePrograms: (detail.eligiblePrograms ?? []).map((p) => p.name),
    category: detail.category ?? "",
    start: detail.startsAt,
    end: detail.endsAt,
    sessions,
    hasSelectableSessions: sessions.length > 1,
    minSessionsRequired: detail.minAttendedSessions ?? detail.minSessionsRequired ?? null,
    capacity,
    registeredCount: detail.confirmedCount,
    waitlistCount: detail.waitlistCount,
    placesLeft: capacity === null ? null : Math.max(0, detail.availableSeats ?? capacity - detail.confirmedCount),
    waitlistEnabled: detail.waitlistEnabled,
    waitlistAvailable: detail.waitlistAvailable,
    registrationState: detail.registrationState,
    opensAt: detail.registrationOpensAt,
    closesAt: detail.registrationClosesAt,
    cancellationDeadline: detail.cancellationDeadline,
    myRegistration: mine ? { id: mine.id, status: mine.status as ActiveRegistrationStatus, queuePosition: mine.queuePosition } : null,
    isFollowing: detail.isFollowed === true,
    canFollow: detail.isFollowed !== null && detail.isFollowed !== undefined,
    followLocked: detail.registrationState === "closed" && detail.isFollowed !== true,
    eligible: detail.eligible ?? null,
    termNotInProgram: detail.eligible === false && detail.ineligibleReason === "TERM_NOT_IN_PROGRAM",
    eligibilityNotes: detail.eligibilityNotes?.trim() ? detail.eligibilityNotes : null,
    eligibleFaculties: detail.eligibleFaculties.map((f) => f.name),
    eligibleYears: detail.eligibleEnrollmentYears ?? [],
    activityStatus: detail.activityStatus ?? "published",
    description: description(detail),
    topic: detail.topic ?? null,
    score: detail.score ? { basePoints: detail.score.basePoints, criterion: detail.score.criterion } : null,
    announcements: detail.announcements ?? [],
    files: (detail.files ?? []).map((f) => ({ id: f.attachmentId, name: f.fileName, sizeBytes: f.sizeBytes })),
  };
}

/** The activity is over: Completed, or its last session (else its only start) is in the past. */
export function isEnded(model: Pick<ActivityDetailPageModel, "activityStatus" | "start" | "end">, now: Date): boolean {
  if (model.activityStatus === "completed") return true;
  const last = model.end ?? model.start;
  return last !== null && last.getTime() < now.getTime();
}

/** "Few places": at most max(3, 10% of the capacity) left, and only when there is a limit. */
export function isFewPlaces(model: Pick<ActivityDetailPageModel, "capacity" | "placesLeft">): boolean {
  return model.capacity !== null && model.placesLeft !== null && model.placesLeft > 0 && model.placesLeft <= Math.max(FEW_PLACES_MIN, model.capacity * FEW_PLACES_SHARE);
}

/** The first match wins: cancelled, past, the caller's own registration, upcoming, full, closed, few, open. Following is not a status. */
export function deriveDetailStatus(model: ActivityDetailPageModel, now: Date): DetailStatusKey {
  if (model.activityStatus === "cancelled") return "cancelled";
  if (isEnded(model, now)) return "past";
  if (model.myRegistration) return model.myRegistration.status === "confirmed" ? "registered" : model.myRegistration.status;
  if (model.registrationState === "upcoming") return "upcoming";
  if (model.registrationState === "full") return "full";
  if (model.registrationState === "closed") return "closed";
  if (isFewPlaces(model)) return "few";
  return "open";
}

export type RegistrationDecision =
  /** No panel: not a student, or the activity is cancelled. */
  | { kind: "none" }
  | { kind: "mine"; status: ActiveRegistrationStatus; queuePosition: number | null }
  | { kind: "ended" }
  | { kind: "upcoming"; opensAt: Date }
  | { kind: "closed" }
  | { kind: "ineligible" }
  | { kind: "full" }
  | { kind: "waitlist" }
  | { kind: "register"; chooseSessions: boolean };

/**
 * What the registration panel offers. After the caller's own entry and the end of the activity, the checks follow the server's
 * `registerLocked` order (window, eligibility, duplicate, sessions, capacity and waiting list), so the page never offers an action
 * the server would refuse. Schedule conflicts are only known after a request and are handled then.
 */
export function decideRegistration(model: ActivityDetailPageModel, now: Date, viewer: { isStudent: boolean }): RegistrationDecision {
  if (!viewer.isStudent || model.activityStatus === "cancelled") return { kind: "none" };
  if (model.myRegistration) return { kind: "mine", status: model.myRegistration.status, queuePosition: model.myRegistration.queuePosition };
  if (isEnded(model, now)) return { kind: "ended" };
  if (model.registrationState === "upcoming") return { kind: "upcoming", opensAt: model.opensAt };
  if (model.registrationState === "closed") return { kind: "closed" };
  // eligible null is "unknown", not "no": the server decides when the student registers.
  if (model.eligible === false) return { kind: "ineligible" };
  if (model.registrationState === "full") return model.waitlistAvailable ? { kind: "waitlist" } : { kind: "full" };
  return { kind: "register", chooseSessions: model.hasSelectableSessions };
}

/** Whether the primary action can be sent now. A multi-session activity needs at least one session (A11, SESSION_REQUIRED). */
export function canSubmit(decision: RegistrationDecision, selectedSessions: number): boolean {
  if (decision.kind === "waitlist") return true;
  if (decision.kind !== "register") return false;
  return !decision.chooseSessions || selectedSessions >= 1;
}

/**
 * Fewer sessions than the minimum for training-score credit: a warning only. UC-10 A12 and BR-REG-21 let the registration proceed,
 * and the server accepts it with a BELOW_MIN_SESSIONS warning.
 */
export function isBelowMinimum(model: Pick<ActivityDetailPageModel, "hasSelectableSessions" | "minSessionsRequired">, selectedSessions: number): boolean {
  return model.hasSelectableSessions && model.minSessionsRequired !== null && selectedSessions > 0 && selectedSessions < model.minSessionsRequired;
}

/** Whole calendar days (Ho Chi Minh City) from now until the given moment; negative once it has passed. */
export function daysUntil(moment: Date, now: Date): number {
  return daysBetween(dayKeyOf(now), dayKeyOf(moment));
}

/** "Closes in N days" shows only while registration is open and closes within three days. */
export const CLOSING_SOON_DAYS = 3;

export function closingSoonDays(model: ActivityDetailPageModel, now: Date): number | null {
  const status = deriveDetailStatus(model, now);
  if (status !== "open" && status !== "few") return null;
  if (model.closesAt.getTime() <= now.getTime()) return null;
  const days = daysUntil(model.closesAt, now);
  return days <= CLOSING_SOON_DAYS ? Math.max(0, days) : null;
}

/** A search link for a free-text location; the text is encoded, never trusted as a URL. */
export function mapsUrl(location: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`;
}
