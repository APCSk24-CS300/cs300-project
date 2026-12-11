import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { msg } from "@/i18n/message";
import type { ActivityDetailModel } from "@/features/activities/components/ActivityDetailLayout";
import { fromLocalInput, type ActivityFormValues } from "@/features/manager-activities/mappers/activity-form";
import { organizationOptionLabel, vnDateTime } from "@/features/manager-activities/mappers/format";
import { ACCESS_LABEL, type ActivityAttachment, type ManagerFaculty, type ManagerOrganization } from "@/features/manager-activities/types/manager-activities";
import { formatQuarterName } from "@/libs/semester";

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
const at = (local: string, locale: Locale) => vnDateTime(fromLocalInput(local), locale);
const range = (from: string, to: string) => msg("managerActivities.preview.range", { from, to });

/** The model with its message references translated, for the student layout that shows it. */
export function translatePreview(model: ActivityDetailModel, tm: <T>(value: T) => T): ActivityDetailModel {
  return {
    ...model,
    title: tm(model.title),
    category: tm(model.category),
    organization: tm(model.organization),
    semesters: tm(model.semesters),
    scoringSemester: tm(model.scoringSemester),
    registrationPeriod: tm(model.registrationPeriod),
    cancellationDeadline: tm(model.cancellationDeadline),
    capacity: tm(model.capacity),
    sessions: model.sessions.map((s) => ({ ...s, when: tm(s.when), mode: tm(s.mode), location: tm(s.location), link: tm(s.link) })),
    enrollmentYears: tm(model.enrollmentYears),
    faculties: tm(model.faculties),
    waitingList: tm(model.waitingList),
  };
}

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
export function toPreviewModel(v: ActivityFormValues, lookups: PreviewLookups, files: ActivityAttachment[] | null, locale: Locale = DEFAULT_LOCALE): ActivityDetailModel {
  const organization = lookups.organizations.find((o) => o.organizationId === v.organizationId);
  const semester = (id: string) => {
    const name = lookups.semesters.find((s) => s.semesterId === id)?.name;
    return name ? formatQuarterName(name) : undefined;
  };
  const [first, second] = [semester(v.semesterId), semester(v.secondSemesterId)].filter((name): name is string => Boolean(name));
  const semesters = second ? msg("managerActivities.preview.and", { first, second }) : first;
  const years = v.enrollmentYears.split(",").map((y) => y.trim()).filter(Boolean);
  const faculties = lookups.faculties.filter((f) => v.facultyIds.includes(f.facultyId)).map((f) => f.name);
  const deadline = previewCancellationDeadline(v.sessions);
  const opens = fromLocalInput(v.registrationOpensAt);
  const closes = fromLocalInput(v.registrationClosesAt);
  return {
    title: v.title.trim() || msg("managerActivities.preview.untitled"),
    category: lookups.categories.find((c) => c.categoryId === v.categoryId)?.name ?? msg("managerActivities.preview.noCategory"),
    organization: organization ? organizationOptionLabel(organization) : msg("managerActivities.preview.noOrganization"),
    semesters: semesters || msg("managerActivities.preview.notSet"),
    scoringSemester: semester(v.scoringSemesterId) ?? msg("managerActivities.preview.notSet"),
    registrationPeriod: opens || closes ? range(vnDateTime(opens, locale), vnDateTime(closes, locale)) : msg("managerActivities.preview.notSet"),
    cancellationDeadline: deadline ? vnDateTime(deadline, locale) : msg("managerActivities.preview.afterSession"),
    capacity: v.unlimited ? msg("managerActivities.preview.unlimited") : v.capacity.trim() ? msg("managerActivities.preview.places", { count: v.capacity.trim() }) : msg("managerActivities.preview.notSet"),
    sessions: v.sessions.map((s, i) => ({
      key: s.sessionId ?? `new-${i}`,
      when: range(at(s.startsAt, locale), at(s.endsAt, locale)),
      mode: msg("managerActivities.preview.session", { number: String(i + 1), mode: ACCESS_LABEL[s.accessMode] }),
      location: s.accessMode === "online" ? null : s.location.trim() || msg("managerActivities.preview.noLocation"),
      link: s.accessMode === "offline" ? null : s.accessLink.trim() || msg("managerActivities.preview.noLink"),
    })),
    enrollmentYears: years.length ? years.join(", ") : msg("managerActivities.preview.everyYear"),
    faculties: faculties.length ? faculties.join(", ") : msg("managerActivities.preview.everyFaculty"),
    waitingList: v.waitlistEnabled && v.sessions.length <= 1 ? msg("managerActivities.preview.waitingList") : msg("managerActivities.preview.noWaitingList"),
    startsAt: v.sessions.map((s) => fromLocalInput(s.startsAt)).filter((iso): iso is string => Boolean(iso)).sort()[0] ?? null,
    description: v.descriptionDoc,
    files: files === null ? null : files.map((f) => ({ key: f.attachmentId, name: f.fileName, detail: `${Math.max(1, Math.round(f.sizeBytes / 1024))} KB` })),
  };
}
