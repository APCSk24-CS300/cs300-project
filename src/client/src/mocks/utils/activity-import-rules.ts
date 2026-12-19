import { computeCancellationDeadline, validateDraft, type Draft, type FieldError, type SemesterRef } from "@/mocks/utils/activity-rules";

/**
 * Client copy of the activity-import row rules (spec 007 UC-18 A11, D-013), used by the MSW import handlers. A port of
 * `src/server/src/services/import/validators/activities.ts`; both are tested against `specs/007-activity-management/samples/`.
 */
export interface ImportLookups {
  memberOrganizationIds: string[];
  organizationIds: string[];
  categoryIds: string[];
  facultyIds: string[];
  semesters: SemesterRef[];
}

export interface ImportRowOut {
  rowNumber: number;
  status: "valid" | "invalid";
  errors: FieldError[];
  proposedValues: Record<string, unknown>;
}

export const ACTIVITY_COLUMNS = [
  "title", "organizationId", "categoryId", "topic", "semesterId", "secondSemesterId", "scoringSemesterId", "registrationOpensAt", "registrationClosesAt",
  "capacity", "waitlistEnabled", "sessionStartsAt", "sessionEndsAt", "accessMode", "location", "accessLink", "description", "eligibleEnrollmentYears",
  "eligibleFacultyIds", "minAttendedSessions",
];

const SESSION_FIELD: Record<string, string> = {
  "sessions[0].startsAt": "sessionStartsAt", "sessions[0].endsAt": "sessionEndsAt", "sessions[0].accessMode": "accessMode",
  "sessions[0].location": "location", "sessions[0].accessLink": "accessLink", "sessions[0].capacity": "sessionCapacity",
};

/** Reads `2026-12-01 08:00` as Vietnam time, or an ISO string as it is; null when it is not a date. */
export function parseActivityDate(text: string): string | null {
  const t = text.trim();
  const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2})?$/.exec(t);
  const candidate = local ? `${local[1]}T${local[2]}${local[3] ?? ":00"}+07:00` : /^\d{4}-\d{2}-\d{2}$/.test(t) ? `${t}T00:00:00+07:00` : t;
  const ms = Date.parse(candidate);
  return Number.isNaN(ms) || !/^\d{4}-\d{2}-\d{2}/.test(candidate) ? null : new Date(ms).toISOString();
}

const text = (r: Record<string, string>, column: string) => (r[column.toLowerCase()] ?? "").trim();
const list = (value: string) => value.split(";").map((v) => v.trim()).filter(Boolean);

export function validateActivityRows(records: Record<string, string>[], lookups: ImportLookups): ImportRowOut[] {
  const seen = new Set<string>();
  return records.map((record, index) => {
    const errors: FieldError[] = [];
    const problem = (field: string, code: string, message: string) => errors.push({ field, code, message });
    const date = (column: string): string | undefined => {
      const raw = text(record, column);
      if (raw === "") return undefined;
      const parsed = parseActivityDate(raw);
      if (parsed === null) problem(column, "INVALID_VALUE", "Enter a date and time such as 2026-12-15 09:00");
      return parsed ?? undefined;
    };
    const whole = (column: string): number | null | undefined => {
      const raw = text(record, column);
      if (raw === "") return null;
      if (!/^\d+$/.test(raw)) { problem(column, "INVALID_VALUE", "Enter a whole number"); return undefined; }
      return Number(raw);
    };

    const organizationId = text(record, "organizationId");
    if (organizationId === "") problem("organizationId", "REQUIRED", "Enter the organization id");
    else if (!lookups.organizationIds.includes(organizationId)) problem("organizationId", "UNKNOWN_ORGANIZATION", "This organization does not exist");
    else if (!lookups.memberOrganizationIds.includes(organizationId)) problem("organizationId", "ORGANIZATION_NOT_ALLOWED", "You are not a member of this organization");
    const categoryId = text(record, "categoryId");
    if (categoryId !== "" && !lookups.categoryIds.includes(categoryId)) problem("categoryId", "UNKNOWN_CATEGORY", "This category does not exist");
    for (const column of ["semesterId", "secondSemesterId", "scoringSemesterId"]) {
      const value = text(record, column);
      if (value !== "" && !lookups.semesters.some((s) => s.id === value)) problem(column, "UNKNOWN_SEMESTER", "This semester does not exist");
    }
    const waitlistRaw = text(record, "waitlistEnabled").toLowerCase();
    if (!["", "true", "false", "yes", "no"].includes(waitlistRaw)) problem("waitlistEnabled", "INVALID_VALUE", "Use true or false");
    const capacity = whole("capacity");
    const minimum = whole("minAttendedSessions");
    const years = list(text(record, "eligibleEnrollmentYears")).map((y) => (/^\d{4}$/.test(y) ? Number(y) : Number.NaN));
    if (years.some(Number.isNaN)) problem("eligibleEnrollmentYears", "INVALID_VALUE", "Use four-digit years such as 2024, separated by semicolons");
    const faculties = list(text(record, "eligibleFacultyIds"));
    if (faculties.some((f) => !lookups.facultyIds.includes(f))) problem("eligibleFacultyIds", "INVALID_VALUE", "A faculty id does not exist");

    const startsAt = date("sessionStartsAt");
    const endsAt = date("sessionEndsAt");
    const accessMode = text(record, "accessMode").toLowerCase();
    const hasSession = text(record, "sessionStartsAt") !== "" || text(record, "sessionEndsAt") !== "" || accessMode !== "";
    if (hasSession && accessMode === "") problem("accessMode", "REQUIRED", "Choose online, offline or hybrid");
    if (hasSession && text(record, "sessionStartsAt") === "") problem("sessionStartsAt", "REQUIRED", "Enter when the session starts");
    if (hasSession && text(record, "sessionEndsAt") === "") problem("sessionEndsAt", "REQUIRED", "Enter when the session ends");

    const draft: Draft = {
      title: text(record, "title"), description: text(record, "description") || null, organizationId, categoryId: categoryId || null, topic: text(record, "topic").toLowerCase() || "neither",
      semesterId: text(record, "semesterId") || null, secondSemesterId: text(record, "secondSemesterId") || null, scoringSemesterId: text(record, "scoringSemesterId") || null,
      eligibility: { enrollmentYears: years.filter((y) => !Number.isNaN(y)), facultyIds: faculties },
      registrationOpensAt: date("registrationOpensAt"), registrationClosesAt: date("registrationClosesAt"),
      waitlistEnabled: waitlistRaw === "true" || waitlistRaw === "yes", capacity: capacity === undefined ? null : capacity,
      minAttendedSessions: minimum === undefined ? null : minimum,
      sessions: hasSession ? [{ startsAt: startsAt ?? text(record, "sessionStartsAt"), endsAt: endsAt ?? text(record, "sessionEndsAt"), accessMode, location: text(record, "location") || null, accessLink: text(record, "accessLink") || null }] : [],
    };
    if (!draft.scoringSemesterId && draft.semesterId && !draft.secondSemesterId) draft.scoringSemesterId = draft.semesterId;
    for (const e of validateDraft(draft, lookups.semesters)) {
      const field = SESSION_FIELD[e.field] ?? e.field;
      if (errors.some((x) => x.field === field)) continue;
      problem(field, e.code, e.message);
    }
    const key = `${draft.title?.toLowerCase()}|${organizationId}|${startsAt ?? ""}`;
    if (errors.length === 0) {
      if (seen.has(key)) problem("title", "DUPLICATE_ROW", "Another row has the same title, organization and start");
      else seen.add(key);
    }
    return {
      rowNumber: index + 1,
      status: errors.length === 0 ? "valid" : "invalid",
      errors,
      proposedValues: { ...draft, cancellationDeadline: computeCancellationDeadline((draft.sessions ?? []) as { startsAt: string; endsAt: string }[]) },
    };
  });
}
