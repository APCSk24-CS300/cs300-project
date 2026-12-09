import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { msg } from "@/i18n/message";
import { vnDateTime } from "@/features/manager-activities/mappers/format";
import { ACCESS_LABEL, STATUS_LABEL, TOPIC_LABEL, type ActivityHistoryEntry } from "@/features/manager-activities/types/manager-activities";

const ACTION_LABEL: Record<string, string> = {
  "activity.create": msg("managerActivities.action.create"),
  "activity.import_create": msg("managerActivities.action.importCreate"),
  "activity.update": msg("managerActivities.action.update"),
  "activity.publish": msg("managerActivities.action.publish"),
  "activity.transition": msg("managerActivities.action.transition"),
  "activity.capacity_reduction_confirmed": msg("managerActivities.action.capacityReduced"),
  "activity.attachment_upload": msg("managerActivities.action.fileAdded"),
  "activity.attachment_delete": msg("managerActivities.action.fileRemoved"),
  "announcement.publish": msg("managerActivities.action.announcement"),
};

const FIELD_LABEL: Record<string, string> = {
  title: msg("managerActivities.field.title"),
  description: msg("managerActivities.field.description"),
  categoryId: msg("managerActivities.field.categoryId"),
  topic: msg("managerActivities.field.topic"),
  semesterId: msg("managerActivities.field.semesterId"),
  secondSemesterId: msg("managerActivities.field.secondSemesterId"),
  scoringSemesterId: msg("managerActivities.field.scoringSemesterId"),
  registrationOpensAt: msg("managerActivities.field.registrationOpensAt"),
  registrationClosesAt: msg("managerActivities.field.registrationClosesAt"),
  waitlistEnabled: msg("managerActivities.field.waitlistEnabled"),
  capacity: msg("managerActivities.field.capacity"),
  minAttendedSessions: msg("managerActivities.field.minAttendedSessions"),
  eligibility: msg("managerActivities.field.eligibility"),
  sessions: msg("managerActivities.field.sessions"),
  trainingSection: msg("managerActivities.field.trainingSection"),
  status: msg("managerActivities.field.status"),
  confirmed: msg("managerActivities.field.confirmed"),
  displaced: msg("managerActivities.field.displaced"),
  fileName: msg("managerActivities.field.fileName"),
  mimeType: msg("managerActivities.field.mimeType"),
  sizeBytes: msg("managerActivities.field.sizeBytes"),
  isInline: msg("managerActivities.field.isInline"),
};

export const actionLabel = (action: string): string => ACTION_LABEL[action] ?? action;
export const fieldLabel = (field: string): string => FIELD_LABEL[field] ?? field;

type Row = Record<string, unknown>;
/** Translates a message reference; the screen passes its own so composed values follow the language. */
type Translator = <T>(value: T) => T;
const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);

function sessionText(v: unknown, tm: Translator, locale: Locale): string {
  if (!isRow(v)) return String(v);
  const access = ACCESS_LABEL[v.accessMode as keyof typeof ACCESS_LABEL] ?? "";
  const place = [v.location, v.accessLink].filter((x) => typeof x === "string" && x !== "").join(", ");
  return [tm(msg("managerActivities.history.range", { from: vnDateTime(String(v.startsAt), locale), to: vnDateTime(String(v.endsAt), locale) })), tm(access), place].filter(Boolean).join(" · ");
}

/** One stored value in words. Unknown shapes are shown as they are stored rather than hidden. */
export function historyValue(field: string, value: unknown, tm: Translator, locale: Locale = DEFAULT_LOCALE): string {
  if (value === null || value === undefined || value === "") return "—";
  if (field === "status") return tm(STATUS_LABEL[value as keyof typeof STATUS_LABEL] ?? String(value));
  if (field === "topic") return tm(TOPIC_LABEL[value as keyof typeof TOPIC_LABEL] ?? String(value));
  if (field === "registrationOpensAt" || field === "registrationClosesAt") return vnDateTime(String(value), locale);
  if (typeof value === "boolean") return tm(value ? msg("managerActivities.history.yes") : msg("managerActivities.history.no"));
  if (field === "sessions" && Array.isArray(value)) return value.length === 0 ? "—" : value.map((v) => sessionText(v, tm, locale)).join("; ");
  if (field === "trainingSection" && isRow(value)) return `${String(value.sectionKey)} (${String(value.classification)}): ${String(value.reason)}`;
  if (field === "displaced" && Array.isArray(value)) return String(value.length);
  if (field === "eligibility" && isRow(value)) {
    const any = msg("managerActivities.history.any");
    const years = Array.isArray(value.enrollmentYears) && value.enrollmentYears.length > 0 ? value.enrollmentYears.join(", ") : any;
    const faculties = Array.isArray(value.facultyIds) && value.facultyIds.length > 0 ? value.facultyIds.join(", ") : any;
    return tm(msg("managerActivities.history.eligibility", { years, faculties }));
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** The badge of a change made from a parent scope, or null for a change from the activity's own scope (D-100). */
export function parentBadge(entry: Pick<ActivityHistoryEntry, "actorScope" | "actorOrganizationName">): string | null {
  if (!entry.actorScope) return null;
  return msg("managerActivities.history.editedBy", {
    name: entry.actorOrganizationName ?? (entry.actorScope === "office" ? msg("managerActivities.history.studentAffairs") : msg("managerActivities.history.parentFaculty")),
  });
}
