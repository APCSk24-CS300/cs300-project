import type { ActivityDetailModel } from "@/features/activities/components/ActivityDetailLayout";
import { fromLocalInput, type ActivityFormValues } from "@/features/manager-activities/mappers/activity-form";
import { organizationOptionLabel, vnDateTime } from "@/features/manager-activities/mappers/format";
import { ACCESS_LABEL, type ActivityAttachment, type ManagerFaculty, type ManagerOrganization } from "@/features/manager-activities/types/manager-activities";
import { formatSemesterName } from "@/libs/semester";

export interface PreviewLookups {
  organizations: ManagerOrganization[];
  faculties: ManagerFaculty[];
  categories: { categoryId: string; name: string }[];
  semesters: { semesterId: string; name: string }[];
}

const instant = (local: string): number | null => {
  const iso = fromLocalInput(local);
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(t) ? null : t;
};
const at = (local: string) => vnDateTime(fromLocalInput(local));

/** BR-REG-19 as the server applies it: 72 hours before the first session starts, and never after the last session ends. */
export function previewCancellationDeadline(sessions: { startsAt: string; endsAt: string }[]): string | null {
  const starts = sessions.map((s) => instant(s.startsAt)).filter((n): n is number => n !== null);
  const ends = sessions.map((s) => instant(s.endsAt)).filter((n): n is number => n !== null);
  if (starts.length === 0 || ends.length === 0) return null;
  return new Date(Math.min(Math.min(...starts) - 72 * 3_600_000, Math.max(...ends))).toISOString();
}

/**
 * What a student would read if the form were saved as it is now. Built only from the form values and the lists the form already loaded, so
 * a preview asks the server for nothing. `files` is null while the activity is not saved.
 */
export function toPreviewModel(v: ActivityFormValues, lookups: PreviewLookups, files: ActivityAttachment[] | null): ActivityDetailModel {
  const organization = lookups.organizations.find((o) => o.organizationId === v.organizationId);
  const semester = (id: string) => {
    const name = lookups.semesters.find((s) => s.semesterId === id)?.name;
    return name ? formatSemesterName(name) : undefined;
  };
  const semesters = [semester(v.semesterId), semester(v.secondSemesterId)].filter(Boolean).join(" and ");
  const years = v.enrollmentYears.split(",").map((y) => y.trim()).filter(Boolean);
  const faculties = lookups.faculties.filter((f) => v.facultyIds.includes(f.facultyId)).map((f) => f.name);
  const deadline = previewCancellationDeadline(v.sessions);
  const opens = fromLocalInput(v.registrationOpensAt);
  const closes = fromLocalInput(v.registrationClosesAt);
  return {
    title: v.title.trim() || "Untitled activity",
    category: lookups.categories.find((c) => c.categoryId === v.categoryId)?.name ?? "No category yet",
    organization: organization ? organizationOptionLabel(organization) : "No organization yet",
    semesters: semesters || "Not set",
    scoringSemester: semester(v.scoringSemesterId) ?? "Not set",
    registrationPeriod: opens || closes ? `${vnDateTime(opens)} to ${vnDateTime(closes)}` : "Not set",
    cancellationDeadline: deadline ? vnDateTime(deadline) : "Set after a session is added",
    capacity: v.unlimited ? "Unlimited" : v.capacity.trim() ? `${v.capacity.trim()} places` : "Not set",
    sessions: v.sessions.map((s, i) => ({
      key: s.sessionId ?? `new-${i}`,
      when: `${at(s.startsAt)} to ${at(s.endsAt)}`,
      mode: `Session ${i + 1}: ${ACCESS_LABEL[s.accessMode]}`,
      location: s.accessMode === "online" ? null : s.location.trim() || "Location not set",
      link: s.accessMode === "offline" ? null : s.accessLink.trim() || "Link not set",
    })),
    enrollmentYears: years.length ? years.join(", ") : "Every enrollment year",
    faculties: faculties.length ? faculties.join(", ") : "Every faculty",
    waitingList: v.waitlistEnabled && v.sessions.length <= 1 ? "A waiting list opens when the activity is full" : "No waiting list",
    description: v.descriptionDoc,
    files: files === null ? null : files.map((f) => ({ key: f.attachmentId, name: f.fileName, detail: `${Math.max(1, Math.round(f.sizeBytes / 1024))} KB` })),
  };
}
