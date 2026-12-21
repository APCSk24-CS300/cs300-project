/**
 * Client copy of the manager's activity rules (spec 007, UC-18), used by the MSW handlers so mock and real mode answer the same way
 * (constitution VIII). It is a port of `src/server/src/helper/activityRules.ts`; both are tested against the same cases in
 * `specs/007-activity-management/samples/rule-cases.json`, so they cannot drift.
 */
export interface FieldError {
  field: string;
  code: string;
  message: string;
}

export interface SessionIn {
  sessionId?: string;
  startsAt: string;
  endsAt: string;
  accessMode: string;
  location?: string | null;
  roomId?: string | null;
  accessLink?: string | null;
  capacity?: number | null;
}

export type Draft = Record<string, unknown> & {
  title?: string;
  description?: string | null;
  organizationId?: string;
  categoryId?: string | null;
  topic?: string;
  semesterId?: string | null;
  secondSemesterId?: string | null;
  scoringSemesterId?: string | null;
  registrationOpensAt?: string | null;
  registrationClosesAt?: string | null;
  waitlistEnabled?: boolean;
  capacity?: number | null;
  minAttendedSessions?: number | null;
  sessions?: SessionIn[];
};

export interface SemesterRef {
  id: string;
  startsAt: string;
}

export const DRAFT_FIELDS = [
  "title", "description", "descriptionDoc", "organizationId", "categoryId", "topic", "semesterId", "secondSemesterId", "scoringSemesterId",
  "eligibility", "registrationOpensAt", "registrationClosesAt", "waitlistEnabled", "capacity", "minAttendedSessions", "sessions", "trainingSection",
];

const err = (field: string, code: string, message: string): FieldError => ({ field, code, message });
const blank = (v: unknown) => typeof v !== "string" || v.trim() === "";
const time = (v: unknown) => (typeof v === "string" ? Date.parse(v) : Number.NaN);

const SECTION_KEY = /^[1-6][.][0-9]+([.][0-9]+)?$/;
const MAX_SECTION_REASON = 500;

/** The shape of `trainingSection`, as the server's trainingSectionErrors (spec 010 FR-009): absent or null is fine. */
export function trainingSectionErrors(value: unknown): FieldError[] {
  if (value === undefined || value === null) return [];
  if (typeof value !== "object" || Array.isArray(value)) return [err("trainingSection", "INVALID_VALUE", "Choose a training policy section or clear it")];
  const v = value as Record<string, unknown>;
  const out: FieldError[] = [];
  for (const key of Object.keys(v)) if (!["policyKey", "sectionKey", "reason"].includes(key)) out.push(err(`trainingSection.${key}`, "INVALID_VALUE", `${key} cannot be set`));
  if (typeof v.policyKey !== "string" || v.policyKey.trim() === "") out.push(err("trainingSection.policyKey", "REQUIRED", "Choose a training policy section"));
  if (typeof v.sectionKey !== "string" || !SECTION_KEY.test(v.sectionKey)) out.push(err("trainingSection.sectionKey", "INVALID_VALUE", "Choose a training policy section"));
  if (typeof v.reason !== "string" || v.reason.trim() === "") out.push(err("trainingSection.reason", "REQUIRED", "Say why the activity fits this section"));
  else if (v.reason.trim().length > MAX_SECTION_REASON) out.push(err("trainingSection.reason", "INVALID_RANGE", `Use at most ${MAX_SECTION_REASON} characters`));
  return out;
}

export function nextConsecutiveSemester(semesters: SemesterRef[], firstId: string): SemesterRef | null {
  const ordered = [...semesters].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const at = ordered.findIndex((s) => s.id === firstId);
  return at >= 0 && at + 1 < ordered.length ? ordered[at + 1]! : null;
}

function sessionErrors(sessions: SessionIn[]): FieldError[] {
  const out: FieldError[] = [];
  sessions.forEach((s, i) => {
    const at = `sessions[${i}]`;
    const start = time(s.startsAt);
    const end = time(s.endsAt);
    if (Number.isNaN(start)) out.push(err(`${at}.startsAt`, "INVALID_VALUE", "Enter a valid start time"));
    if (Number.isNaN(end)) out.push(err(`${at}.endsAt`, "INVALID_VALUE", "Enter a valid end time"));
    if (!Number.isNaN(start) && !Number.isNaN(end) && start >= end) out.push(err(`${at}.endsAt`, "INVALID_RANGE", "The end must be after the start"));
    if (!["online", "offline", "hybrid"].includes(s.accessMode)) {
      out.push(err(`${at}.accessMode`, "INVALID_VALUE", "Choose online, offline or hybrid"));
    } else {
      if ((s.accessMode === "online" || s.accessMode === "hybrid") && blank(s.accessLink)) out.push(err(`${at}.accessLink`, "RULE_VIOLATION", "An online or hybrid session needs an access link"));
      if ((s.accessMode === "offline" || s.accessMode === "hybrid") && blank(s.location) && blank(s.roomId)) out.push(err(`${at}.location`, "RULE_VIOLATION", "An offline or hybrid session needs a location"));
    }
    if (s.capacity !== undefined && s.capacity !== null && (!Number.isInteger(s.capacity) || s.capacity <= 0)) out.push(err(`${at}.capacity`, "INVALID_VALUE", "A session capacity must be a positive whole number"));
  });
  return out;
}

export function validateDraft(draft: Draft, semesters: SemesterRef[]): FieldError[] {
  const out: FieldError[] = [];
  for (const key of Object.keys(draft)) if (!DRAFT_FIELDS.includes(key)) out.push(err(key, "INVALID_VALUE", `${key} cannot be set`));
  if (blank(draft.title)) out.push(err("title", "REQUIRED", "Enter a title"));
  out.push(...trainingSectionErrors(draft.trainingSection));
  if (draft.topic !== undefined && !["a", "b", "neither"].includes(draft.topic)) out.push(err("topic", "INVALID_VALUE", "Choose topic A, B or Neither"));
  const opens = time(draft.registrationOpensAt);
  const closes = time(draft.registrationClosesAt);
  if (draft.registrationOpensAt != null && Number.isNaN(opens)) out.push(err("registrationOpensAt", "INVALID_VALUE", "Enter a valid opening time"));
  if (draft.registrationClosesAt != null && Number.isNaN(closes)) out.push(err("registrationClosesAt", "INVALID_VALUE", "Enter a valid closing time"));
  if (!Number.isNaN(opens) && !Number.isNaN(closes) && opens >= closes) out.push(err("registrationClosesAt", "INVALID_RANGE", "Registration must close after it opens"));
  if (draft.capacity !== undefined && draft.capacity !== null && (!Number.isInteger(draft.capacity) || draft.capacity <= 0)) {
    out.push(err("capacity", "INVALID_VALUE", "Enter a positive whole number, or leave it empty for unlimited"));
  }
  const sessions = draft.sessions ?? [];
  if (draft.sessions !== undefined) out.push(...sessionErrors(sessions));
  if (draft.waitlistEnabled === true && sessions.length > 1) out.push(err("waitlistEnabled", "RULE_VIOLATION", "A waiting list is only available when the activity has one session"));
  if (draft.minAttendedSessions !== undefined && draft.minAttendedSessions !== null) {
    const m = draft.minAttendedSessions;
    if (!Number.isInteger(m) || m < 1 || m > sessions.length) out.push(err("minAttendedSessions", "RULE_VIOLATION", `Minimum attended sessions must be between 1 and the number of sessions (${sessions.length})`));
  }
  if (draft.secondSemesterId) {
    if (!draft.semesterId) out.push(err("semesterId", "REQUIRED", "Choose the first semester"));
    else if (nextConsecutiveSemester(semesters, draft.semesterId)?.id !== draft.secondSemesterId) out.push(err("secondSemesterId", "RULE_VIOLATION", "An activity may span at most two consecutive semesters"));
  }
  if (draft.scoringSemesterId) {
    const allowed = [draft.semesterId, draft.secondSemesterId].filter(Boolean);
    if (!allowed.includes(draft.scoringSemesterId)) out.push(err("scoringSemesterId", "RULE_VIOLATION", "The scoring semester must be one of the activity semesters"));
  }
  return out;
}

export function publishReadiness(draft: Draft, semesters: SemesterRef[]): FieldError[] {
  const out = validateDraft(draft, semesters);
  const need = (field: string, value: unknown, message: string) => {
    const missing = value === undefined || value === null || (typeof value === "string" && value.trim() === "");
    if (missing && !out.some((e) => e.field === field)) out.push(err(field, "REQUIRED", message));
  };
  need("description", draft.description, "Enter a description");
  need("categoryId", draft.categoryId, "Choose a category");
  need("semesterId", draft.semesterId, "Choose a semester");
  need("scoringSemesterId", draft.scoringSemesterId, "Choose the scoring semester");
  need("registrationOpensAt", draft.registrationOpensAt, "Enter when registration opens");
  need("registrationClosesAt", draft.registrationClosesAt, "Enter when registration closes");
  if (!draft.sessions || draft.sessions.length === 0) out.push(err("sessions", "REQUIRED", "Add at least one session"));
  return out;
}

const NEXT: Record<string, string[]> = {
  draft: ["published", "cancelled"],
  published: ["ongoing", "cancelled"],
  ongoing: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export const allowedTransitions = (from: string): string[] => [...(NEXT[from] ?? [])];
export const canTransition = (from: string, to: string): boolean => (NEXT[from] ?? []).includes(to);

/** 72 hours before the earliest start, never after the latest end (BR-REG-19); null without a session. */
export function computeCancellationDeadline(sessions: { startsAt: string; endsAt: string }[]): string | null {
  const starts = sessions.map((s) => Date.parse(s.startsAt)).filter((n) => !Number.isNaN(n));
  const ends = sessions.map((s) => Date.parse(s.endsAt)).filter((n) => !Number.isNaN(n));
  if (starts.length === 0 || ends.length === 0) return null;
  return new Date(Math.min(Math.min(...starts) - 72 * 3_600_000, Math.max(...ends))).toISOString();
}
