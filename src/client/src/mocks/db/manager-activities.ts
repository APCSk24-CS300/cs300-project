import type { MockDb } from "@/mocks/db/types";
import type { RichDoc } from "@/libs/rich-document";
import type { VerificationDemo } from "@/mocks/db/function7-verification";

/** Activity Management data of the mock (specs/007-activity-management): the manager's activities, registrations, memberships and notices. */

export interface MockSession {
  sessionId: string;
  startsAt: string;
  endsAt: string;
  accessMode: "online" | "offline" | "hybrid";
  location: string | null;
  /** specs/011: the room; `location` then holds its composed label. */
  roomId?: string | null;
  accessLink: string | null;
  capacity: number | null;
}

export interface MockActivity {
  activityId: string;
  title: string;
  description: string | null;
  status: "draft" | "published" | "ongoing" | "completed" | "cancelled";
  organizationId: string;
  categoryId: string | null;
  topic: "a" | "b" | "neither";
  semesterId: string | null;
  secondSemesterId: string | null;
  scoringSemesterId: string | null;
  eligibility: { enrollmentYears: number[]; facultyIds: string[]; programIds?: string[] };
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
  cancellationDeadline: string | null;
  waitlistEnabled: boolean;
  capacity: number | null;
  minAttendedSessions: number | null;
  sessions: MockSession[];
  version: number;
  createdAt: string;
  updatedAt: string;
  /** The description as a rich document (D-046); absent on older rows, which read as paragraphs of `description`. */
  descriptionDoc?: RichDoc | null;
  /** True once the activity was published; a cancelled activity that never was stays hidden from students. */
  wasPublished: boolean;
  /** The account that created it (`Activity.created_by_user_id`); absent for rows someone else made. */
  createdBy?: string;
  /** The training policy section (spec 010); absent or null while unclassified. */
  trainingSection?: { policyKey: string; sectionKey: string; classification: "proposed" | "confirmed"; reason: string } | null;
}

export interface MockRegistration {
  id: string;
  activityId: string;
  userId: string;
  status: "confirmed" | "waitlisted" | "cancelled" | "pending_approval" | "rejected";
  registeredAt: number;
  queue: number | null;
  /** Set when the registrant attended or was verified (reports, spec 007 US3). */
  /** `true` attended, `false` absent, absent value not recorded. */
  attended?: boolean;
  verified?: boolean;
  /** Points of the verified award (the training-score report). */
  points?: number;
}

export interface MockAnnouncement {
  announcementId: string;
  activityId: string;
  title: string;
  message: string;
  publishedAt: string;
  authorId: string;
  bodyDoc?: RichDoc | null;
}

export interface MockAttachment {
  attachmentId: string;
  activityId: string;
  fileName: string;
  mimeType: "application/pdf" | "image/png" | "image/jpeg" | "image/webp";
  sizeBytes: number;
  isInline: boolean;
  createdAt: string;
  uploadedBy: string;
  uploadedByName: string | null;
  /** A soft delete (D-051): the record stays, the file is never served. */
  deleted: boolean;
}

export interface MockNotice {
  userId: string;
  activityId: string;
  announcementId: string | null;
  type: string;
  message: string;
}

export type ScopeLevel = "club" | "faculty" | "office";

/** The organization tree of the mock (D-053): office 4 > faculty 1 > Old Debate Club 3, and the office > Chess club 2. The ids are those of `MOCK_ORGANIZATIONS`. */
export const ORGANIZATION_PARENT: Record<string, string | null> = { "4": null, "1": "4", "2": "4", "3": "1" };

const childrenOf = (id: string): string[] => Object.keys(ORGANIZATION_PARENT).filter((k) => ORGANIZATION_PARENT[k] === id);

/** The organization and everything below it. */
export function subtree(id: string): string[] {
  return [id, ...childrenOf(id).flatMap(subtree)];
}

/**
 * What a manager may reach (D-055), read from the memberships on every call: `club` covers its organization, `faculty` the organization and
 * everything below it, `office` every organization. Same rule as the server's `scopeFor`.
 */
export function scopeOf(m: MockManager, userId: string): { organizationIds: string[]; office: boolean } {
  const mine = m.members.filter((x) => x.userId === userId && x.scopeLevel && isActiveMember(x));
  if (mine.some((x) => x.scopeLevel === "office")) return { organizationIds: Object.keys(ORGANIZATION_PARENT).sort(), office: true };
  const ids = new Set<string>();
  for (const x of mine) for (const id of x.scopeLevel === "faculty" ? subtree(x.organizationId) : [x.organizationId]) ids.add(id);
  return { organizationIds: [...ids].sort(), office: false };
}

export interface MockMember {
  membershipId?: string;
  userId: string;
  organizationId: string;
  scopeLevel?: ScopeLevel | null;
  responsibility?: string;
  startsAt?: string;
  /** Null or absent while the membership is active. */
  endsAt?: string | null;
}

/** A membership that grants scope now: it has started and has not ended. */
export function isActiveMember(m: MockMember, now = Date.now()): boolean {
  return (!m.startsAt || Date.parse(m.startsAt) <= now) && (!m.endsAt || Date.parse(m.endsAt) > now);
}

/** The one scope level an organization of this type may carry (D-054); the same mapping as the server and the database back-fill. */
export function expectedScopeLevel(type: string): ScopeLevel {
  return type === "club" ? "club" : type === "student_affairs_office" ? "office" : "faculty";
}

export interface MockManager {
  activities: MockActivity[];
  registrations: MockRegistration[];
  verificationDemo?: VerificationDemo;
  /**
   * Memberships with their scope level (OrganizationMember, D-055). A membership without a level, or one that has ended, grants no scope.
   * The administrator's assign and end operations (UC-29) write here, so the manager's scope follows on the next request.
   */
  members: MockMember[];
  /** `userId|activityId`: the write grant (ActivityManage). */
  links: string[];
  announcements: MockAnnouncement[];
  notices: MockNotice[];
  follows: { userId: string; activityId: string }[];
  /** Test switch: the notice step of an announcement fails (the announcement itself is still published). */
  failNotices?: boolean;
  /** Enrollment year of each student, for the eligibility rule of the student read. */
  enrollmentYears: Record<string, number>;
  /** Attachments of activities (spec 007); the bytes are kept in memory by the attachment handlers. */
  attachments?: MockAttachment[];
  /** Extra inline image ids per activity, for tests that need an image without uploading one. */
  inlineImages?: Record<string, string[]>;
  seq: number;
}

const at = (day: number, hour = 9) => `2026-12-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00+07:00`;
const iso = (s: string) => new Date(s).toISOString();

function session(id: string, day: number): MockSession {
  return { sessionId: id, startsAt: iso(at(day)), endsAt: iso(at(day, 12)), accessMode: "offline", location: "Hall A", accessLink: null, capacity: null };
}

/** The mock starts with `manager1` in organization 1 and linked to the first activities; `user-001` (student1) is registered. */
export function createManagerSeed(): MockManager {
  const base = {
    description: "Open to every student", categoryId: "1", topic: "neither" as const, semesterId: "20261", secondSemesterId: null, scoringSemesterId: "20261",
    eligibility: { enrollmentYears: [], facultyIds: [] }, registrationOpensAt: iso(at(1, 8)), registrationClosesAt: iso(at(10, 8)), waitlistEnabled: true, capacity: 3,
    minAttendedSessions: null, version: 1, createdAt: iso("2026-11-20T08:00:00+07:00"), updatedAt: iso("2026-11-20T08:00:00+07:00"),
  };
  const mk = (activityId: string, organizationId: string, title: string, status: MockActivity["status"], extra: Partial<MockActivity> = {}): MockActivity => ({
    ...base, activityId, organizationId, title, status, sessions: [session(`s-${activityId}`, 15)], cancellationDeadline: iso(at(12)), wasPublished: status !== "draft", ...extra,
  });
  let n = 0;
  const reg = (activityId: string, userId: string, status: MockRegistration["status"], extra: Partial<MockRegistration> = {}): MockRegistration => {
    n += 1;
    return { id: `R${n}`, activityId, userId, status, registeredAt: n, queue: status === "waitlisted" ? 10 + n : null, ...extra };
  };
  return {
    activities: [
      mk("ACT-1", "1", "Open Day", "published", { createdBy: "user-002" }),
      mk("ACT-2", "1", "Research Skills Bootcamp", "published", { waitlistEnabled: false, capacity: 2 }),
      mk("ACT-DRAFT", "1", "Draft workshop", "draft", { createdBy: "user-002", description: null, categoryId: null, semesterId: null, scoringSemesterId: null, registrationOpensAt: null, registrationClosesAt: null, sessions: [], cancellationDeadline: null }),
      mk("ACT-DONE", "1", "Finished event", "completed"),
      mk("ACT-RESTRICTED", "1", "IT year 2024 only", "published", { eligibility: { enrollmentYears: [2024], facultyIds: ["120"] } }),
      mk("ACT-OTHER", "2", "Other department event", "published"),
    ],
    registrations: [
      reg("ACT-1", "user-001", "confirmed", { attended: true, verified: true, points: 85 }), reg("ACT-1", "user-s2", "confirmed", { attended: true }), reg("ACT-1", "user-s3", "confirmed", { attended: false }),
      reg("ACT-1", "user-s4", "waitlisted"), reg("ACT-1", "user-s5", "cancelled"),
      reg("ACT-2", "user-001", "confirmed"), reg("ACT-2", "user-s2", "confirmed"),
    ],
    members: [{ membershipId: "m-1", userId: "user-002", organizationId: "1", scopeLevel: "faculty", responsibility: "Faculty activities", startsAt: "2026-09-01T00:00:00.000Z", endsAt: null }],
    links: ["user-002|ACT-1", "user-002|ACT-2", "user-002|ACT-DRAFT", "user-002|ACT-RESTRICTED"],
    announcements: [],
    notices: [],
    follows: [{ userId: "user-001", activityId: "ACT-1" }],
    enrollmentYears: { "user-001": 2024 },
    seq: 100,
  };
}

/** Stores written before this feature have no manager data: add it once. */
export function ensureManager(db: MockDb): MockManager {
  db.manager ??= createManagerSeed();
  return db.manager;
}

export interface ScopeRow {
  organizationId: string;
  name: string;
  type: string;
  scopeLevel: ScopeLevel | null;
  parentOrganizationId: string | null;
  via: "membership" | "descendant";
}

/** The scope line and the counts by type (D-081): the same wording as the server's `scopeSummary`. */
export function scopeSummary(items: ScopeRow[]): { label: string; childCounts: Record<"club" | "faculty" | "department" | "student_affairs_office", number> } {
  const childCounts = { club: 0, faculty: 0, department: 0, student_affairs_office: 0 };
  for (const o of items) if (o.type in childCounts) childCounts[o.type as keyof typeof childCounts] += 1;
  const roots = items.filter((o) => o.via === "membership" && o.scopeLevel).sort((a, b) => a.name.localeCompare(b.name));
  if (roots.length === 0) return { label: "Managing: no organizations", childCounts };
  if (roots.some((o) => o.scopeLevel === "office")) return { label: "Managing: all organizations", childCounts };
  const below = (rootId: string): ScopeRow[] => items.filter((o) => o.parentOrganizationId === rootId).flatMap((o) => [o, ...below(o.organizationId)]);
  const plural = (n: number) => `${n} club${n === 1 ? "" : "s"}`;
  const parts = roots.map((o) => (o.scopeLevel === "faculty" ? `${o.name} (includes ${plural(below(o.organizationId).filter((c) => c.type === "club").length)})` : `${o.name} (1 club)`));
  return { label: `Managing: ${parts.join("; ")}`, childCounts };
}

const liveAttachments = (m: MockManager, activityId: string) => (m.attachments ?? []).filter((a) => a.activityId === activityId && !a.deleted);
const attachmentView = (a: MockAttachment) => ({ attachmentId: a.attachmentId, fileName: a.fileName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, isInline: a.isInline, createdAt: a.createdAt, uploadedByName: a.uploadedByName });

/** The downloadable files and the inline images of an activity, apart (D-073). */
export function attachmentLists(m: MockManager, activityId: string) {
  const rows = liveAttachments(m, activityId);
  return { files: rows.filter((a) => !a.isInline).map(attachmentView), inlineImages: rows.filter((a) => a.isInline).map(attachmentView) };
}

/** The ids of the non-deleted inline images of an activity: what an `image` node of its documents may use (D-048). */
export function inlineImageIdsOf(m: MockManager, activityId: string): string[] {
  return [...new Set([...(m.inlineImages?.[activityId] ?? []), ...liveAttachments(m, activityId).filter((a) => a.isInline).map((a) => a.attachmentId)])];
}
