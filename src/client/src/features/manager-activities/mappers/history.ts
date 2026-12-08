import { vnDateTime } from "@/features/manager-activities/mappers/format";
import { ACCESS_LABEL, STATUS_LABEL, TOPIC_LABEL, type ActivityHistoryEntry } from "@/features/manager-activities/types/manager-activities";

const ACTION_LABEL: Record<string, string> = {
  "activity.create": "Draft created",
  "activity.import_create": "Draft imported",
  "activity.update": "Activity edited",
  "activity.publish": "Activity published",
  "activity.transition": "Status changed",
  "activity.capacity_reduction_confirmed": "Capacity reduced",
  "activity.attachment_upload": "File added",
  "activity.attachment_delete": "File removed",
  "announcement.publish": "Announcement posted",
};

const FIELD_LABEL: Record<string, string> = {
  title: "Title",
  description: "Description",
  categoryId: "Category",
  topic: "Topic",
  semesterId: "Semester",
  secondSemesterId: "Second semester",
  scoringSemesterId: "Scoring semester",
  registrationOpensAt: "Registration opens",
  registrationClosesAt: "Registration closes",
  waitlistEnabled: "Waiting list",
  capacity: "Capacity",
  minAttendedSessions: "Minimum sessions attended",
  eligibility: "Eligibility",
  sessions: "Sessions",
  trainingSection: "Training policy section",
  status: "Status",
  confirmed: "Confirmed participants",
  displaced: "Participants moved",
  fileName: "File",
  mimeType: "File type",
  sizeBytes: "Size in bytes",
  isInline: "Image inside the text",
};

export const actionLabel = (action: string): string => ACTION_LABEL[action] ?? action;
export const fieldLabel = (field: string): string => FIELD_LABEL[field] ?? field;

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);

function sessionText(v: unknown): string {
  if (!isRow(v)) return String(v);
  const access = ACCESS_LABEL[v.accessMode as keyof typeof ACCESS_LABEL] ?? "";
  const place = [v.location, v.accessLink].filter((x) => typeof x === "string" && x !== "").join(", ");
  return [`${vnDateTime(String(v.startsAt))} to ${vnDateTime(String(v.endsAt))}`, access, place].filter(Boolean).join(" · ");
}

/** One stored value in words. Unknown shapes are shown as they are stored rather than hidden. */
export function historyValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (field === "status") return STATUS_LABEL[value as keyof typeof STATUS_LABEL] ?? String(value);
  if (field === "topic") return TOPIC_LABEL[value as keyof typeof TOPIC_LABEL] ?? String(value);
  if (field === "registrationOpensAt" || field === "registrationClosesAt") return vnDateTime(String(value));
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (field === "sessions" && Array.isArray(value)) return value.length === 0 ? "—" : value.map(sessionText).join("; ");
  if (field === "trainingSection" && isRow(value)) return `${String(value.sectionKey)} (${String(value.classification)}): ${String(value.reason)}`;
  if (field === "displaced" && Array.isArray(value)) return String(value.length);
  if (field === "eligibility" && isRow(value)) {
    const years = Array.isArray(value.enrollmentYears) && value.enrollmentYears.length > 0 ? value.enrollmentYears.join(", ") : "any";
    const faculties = Array.isArray(value.facultyIds) && value.facultyIds.length > 0 ? value.facultyIds.join(", ") : "any";
    return `Enrollment years: ${years}; faculties: ${faculties}`;
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** The badge of a change made from a parent scope, or null for a change from the activity's own scope (D-100). */
export function parentBadge(entry: Pick<ActivityHistoryEntry, "actorScope" | "actorOrganizationName">): string | null {
  if (!entry.actorScope) return null;
  return `Edited by ${entry.actorOrganizationName ?? (entry.actorScope === "office" ? "the Student Affairs Office" : "a parent faculty")}`;
}
