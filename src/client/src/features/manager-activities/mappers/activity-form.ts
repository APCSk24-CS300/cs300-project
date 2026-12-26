import { msg } from "@/i18n/message";
import { z } from "zod";
import { isBlankDoc, type RichDoc } from "@/libs/rich-document";
import type { ManagerActivity, ManagerActivityInput, ManagerActivityPatch } from "@/features/manager-activities/types/manager-activities";

/** What the manager types, as strings the inputs hold. Times are Vietnam time in the `datetime-local` format `YYYY-MM-DDTHH:mm`. */
export interface SessionValues {
  sessionId?: string;
  startsAt: string;
  endsAt: string;
  accessMode: "online" | "offline" | "hybrid";
  location: string;
  /** specs/011: the chosen room (empty: none); the server then writes the room's label as the location. */
  roomId: string;
  /** UI-019, form only (never sent): the campus whose rooms the picker lists. */
  campusId: string;
  /** UI-019, form only (never sent): a room from the list, or "other" to type the place in `location`. */
  locationMode: "room" | "other";
  accessLink: string;
  capacity: string;
  mandatory: boolean;
}

export interface ActivityFormValues {
  title: string;
  /** The description as a rich document (D-046); null when empty. */
  descriptionDoc: RichDoc | null;
  organizationId: string;
  categoryId: string;
  topic: "a" | "b" | "neither";
  semesterId: string;
  secondSemesterId: string;
  scoringSemesterId: string;
  /** Enrollment years, comma separated, for example `2024, 2025` (D-017). */
  enrollmentYears: string;
  facultyIds: string[];
  /** specs/011: programs that may register; empty means every program. */
  programIds: string[];
  registrationOpensAt: string;
  registrationClosesAt: string;
  waitlistEnabled: boolean;
  unlimited: boolean;
  capacity: string;
  minAttendedSessions: string;
  sessions: SessionValues[];
  /** The training policy section the activity fits (spec 010); all three are empty when none is chosen. */
  trainingPolicyKey: string;
  trainingSectionKey: string;
  trainingSectionReason: string;
}

/** Longest reason the server keeps for a chosen section (spec 010 FR-009). */
export const MAX_SECTION_REASON = 500;

const VN_OFFSET_MS = 7 * 3_600_000;

/** An ISO instant as Vietnam wall time for a `datetime-local` input. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "" : new Date(t + VN_OFFSET_MS).toISOString().slice(0, 16);
}

/** A `datetime-local` value read as Vietnam time, as an ISO string with the offset; empty stays empty. */
export function fromLocalInput(value: string): string | null {
  const v = value.trim();
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00+07:00` : null;
}

export const EMPTY_SESSION: SessionValues = { startsAt: "", endsAt: "", accessMode: "offline", location: "", roomId: "", campusId: "", locationMode: "room", accessLink: "", capacity: "", mandatory: false };

export function emptyForm(organizationId = ""): ActivityFormValues {
  return {
    title: "", descriptionDoc: null, organizationId, categoryId: "", topic: "neither", semesterId: "", secondSemesterId: "", scoringSemesterId: "", enrollmentYears: "",
    facultyIds: [], programIds: [], registrationOpensAt: "", registrationClosesAt: "", waitlistEnabled: false, unlimited: false, capacity: "", minAttendedSessions: "", sessions: [],
    trainingPolicyKey: "", trainingSectionKey: "", trainingSectionReason: "",
  };
}

export function toFormValues(a: ManagerActivity): ActivityFormValues {
  return {
    title: a.title, descriptionDoc: (a.descriptionDoc as RichDoc | null | undefined) ?? null, organizationId: a.organizationId, categoryId: a.categoryId ?? "", topic: a.topic, semesterId: a.semesterId ?? "",
    secondSemesterId: a.secondSemesterId ?? "", scoringSemesterId: a.scoringSemesterId ?? "", enrollmentYears: a.eligibility.enrollmentYears.join(", "),
    facultyIds: [...a.eligibility.facultyIds], programIds: [...(a.eligibility.programIds ?? [])], registrationOpensAt: toLocalInput(a.registrationOpensAt), registrationClosesAt: toLocalInput(a.registrationClosesAt),
    waitlistEnabled: a.waitlistEnabled, unlimited: a.capacity === null, capacity: a.capacity === null ? "" : String(a.capacity),
    minAttendedSessions: a.minAttendedSessions === null || a.minAttendedSessions === undefined ? "" : String(a.minAttendedSessions),
    sessions: a.sessions.map((s) => ({
      sessionId: s.sessionId, startsAt: toLocalInput(s.startsAt), endsAt: toLocalInput(s.endsAt), accessMode: s.accessMode, location: s.location ?? "", roomId: s.roomId ?? "",
      // a saved room keeps its campus even when it is no longer listed; a typed place without a room reopens on "Other"
      campusId: s.room?.campusId ?? "", locationMode: !s.roomId && s.location?.trim() ? "other" : "room",
      accessLink: s.accessLink ?? "", capacity: s.capacity === null || s.capacity === undefined ? "" : String(s.capacity),
      mandatory: Boolean(s.mandatory),
    })),
    trainingPolicyKey: a.trainingSection?.policyKey ?? "",
    trainingSectionKey: a.trainingSection?.sectionKey ?? "",
    trainingSectionReason: a.trainingSection?.reason ?? "",
  };
}

const whole = (text: string): number | null => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : null);
const orNull = (text: string): string | null => (text.trim() === "" ? null : text.trim());

/**
 * The request body for a draft. Unlimited capacity sends `null` and drops any number typed (a note on screen says so); values the
 * server should judge (a bad number, an end before a start) are sent as typed where they can be, so the server's field errors come back.
 */
export function toPayload(v: ActivityFormValues): Omit<ManagerActivityPatch, "confirmCapacityReduction"> {
  const years = v.enrollmentYears.split(",").map((y) => y.trim()).filter(Boolean).map((y) => whole(y) ?? Number.NaN);
  return {
    title: v.title,
    descriptionDoc: isBlankDoc(v.descriptionDoc) ? null : v.descriptionDoc,
    categoryId: v.categoryId || undefined,
    topic: v.topic,
    semesterId: v.semesterId || undefined,
    secondSemesterId: orNull(v.secondSemesterId),
    scoringSemesterId: v.scoringSemesterId || undefined,
    eligibility: { enrollmentYears: years, facultyIds: v.facultyIds, programIds: v.programIds },
    registrationOpensAt: fromLocalInput(v.registrationOpensAt) ?? undefined,
    registrationClosesAt: fromLocalInput(v.registrationClosesAt) ?? undefined,
    waitlistEnabled: v.waitlistEnabled,
    capacity: null,
    minAttendedSessions: v.minAttendedSessions.trim() === "" ? null : whole(v.minAttendedSessions) ?? Number.NaN,
    sessions: v.sessions.map((s) => ({
      ...(s.sessionId ? { sessionId: s.sessionId } : {}),
      startsAt: fromLocalInput(s.startsAt) ?? s.startsAt,
      endsAt: fromLocalInput(s.endsAt) ?? s.endsAt,
      accessMode: s.accessMode,
      // an online session has neither room nor place; "Other" sends only the typed place, a room only the room
      location: s.accessMode === "online" || s.locationMode === "room" ? null : orNull(s.location),
      roomId: s.accessMode === "online" || s.locationMode === "other" ? null : orNull(s.roomId),
      accessLink: orNull(s.accessLink),
      capacity: s.capacity.trim() === "" ? null : whole(s.capacity) ?? Number.NaN,
      mandatory: s.mandatory,
    })),
    // no section clears it; the same section keeps a Student Affairs confirmation, a new one is saved as proposed (spec 010 D-006)
    trainingSection: v.trainingSectionKey
      ? { policyKey: v.trainingPolicyKey, sectionKey: v.trainingSectionKey, reason: v.trainingSectionReason.trim() }
      : null,
  } as Omit<ManagerActivityPatch, "confirmCapacityReduction">;
}

export function toCreateInput(v: ActivityFormValues): ManagerActivityInput {
  return { ...toPayload(v), organizationId: v.organizationId } as ManagerActivityInput;
}

/**
 * Light checks done before a request is sent; the server stays the authority and its field errors are shown for everything else.
 * Only what cannot be sent at all is caught here (a title, numbers that are not numbers, dates that are not dates).
 */
export const activityFormSchema = z
  .object({
    title: z.string().trim().min(1, msg("validation.enterTitle")),
    organizationId: z.string().min(1, msg("validation.chooseOrganization")),
    enrollmentYears: z.string().refine((s) => s.split(",").map((y) => y.trim()).filter(Boolean).every((y) => /^\d{4}$/.test(y)), msg("validation.enrollmentYears")),
    capacity: z.string(),
    unlimited: z.boolean(),
    minAttendedSessions: z.string().refine((s) => s.trim() === "" || /^\d+$/.test(s.trim()), msg("validation.wholeNumber")),
  })
  .passthrough()
  .superRefine((v, ctx) => {
    if (!v.unlimited && v.capacity.trim() !== "" && !/^\d+$/.test(v.capacity.trim())) ctx.addIssue({ code: "custom", path: ["capacity"], message: msg("validation.wholeNumberOrUnlimited") });
    // BR-REG-26, mirrored from the server so the manager reads it in their language before anything is sent.
    const shape = v as unknown as Pick<ActivityFormValues, "waitlistEnabled" | "sessions">;
    if (shape.waitlistEnabled === true && (shape.sessions?.length ?? 0) > 1) ctx.addIssue({ code: "custom", path: ["waitlistEnabled"], message: msg("managerActivities.form.waitlistOneSession") });
    // UI-019: the place rules of the server (an offline or hybrid session needs a room or a place, an online or hybrid one a link),
    // checked here so the message names the field the manager actually sees.
    (shape.sessions ?? []).forEach((s, i) => {
      if (s.accessMode !== "online") {
        if (s.locationMode === "other" && !s.location?.trim()) ctx.addIssue({ code: "custom", path: ["sessions", i, "location"], message: msg("managerActivities.form.locationRequired") });
        if (s.locationMode !== "other" && !s.roomId) ctx.addIssue({ code: "custom", path: ["sessions", i, "roomId"], message: msg("managerActivities.form.roomRequired") });
      }
      if (s.accessMode !== "offline" && !s.accessLink?.trim()) ctx.addIssue({ code: "custom", path: ["sessions", i, "accessLink"], message: msg("managerActivities.form.linkRequired") });
    });
    const section = v as unknown as Pick<ActivityFormValues, "trainingSectionKey" | "trainingSectionReason">;
    if (section.trainingSectionKey) {
      const reason = (section.trainingSectionReason ?? "").trim();
      if (reason === "") ctx.addIssue({ code: "custom", path: ["trainingSectionReason"], message: msg("validation.trainingSectionReason") });
      else if (reason.length > MAX_SECTION_REASON) ctx.addIssue({ code: "custom", path: ["trainingSectionReason"], message: msg("validation.maxChars", { count: MAX_SECTION_REASON }) });
    }
  });

/** A server problem path such as `sessions[1].endsAt` as the form's field name. */
export const fieldNameOf = (path: string): string => path.replace(/^eligibility\.facultyIds.*$/, "facultyIds").replace(/^eligibility\.programIds.*$/, "programIds").replace(/^eligibility.*$/, "enrollmentYears");
