import { msg } from "@/i18n/message";
import type { ActivityDetailModel } from "@/features/activities/components/ActivityDetailLayout";
import { fromLocalInput, type ActivityFormValues } from "@/features/manager-activities/mappers/activity-form";
import type { ActivityAttachment, ManagerFaculty, ManagerOrganization } from "@/features/manager-activities/types/manager-activities";
import { isHttpsUrl } from "@/libs/rich-document";
import { formatQuarterName } from "@/libs/semester";
import type { LookupCampus } from "@/features/reference-data/types/reference-data";

export interface PreviewLookups {
  organizations: ManagerOrganization[];
  faculties: ManagerFaculty[];
  categories: { categoryId: string; name: string }[];
  semesters: { semesterId: string; name: string }[];
  /** UI-019: the room list, so a chosen room is previewed with the label the server will write. */
  campuses?: LookupCampus[];
}

/** "Room · Building · Campus", as the server writes the location of a session with a room; null when the room is not listed. */
function roomPlace(campuses: LookupCampus[] | undefined, roomId: string): string | null {
  for (const campus of campuses ?? []) for (const building of campus.buildings) {
    const room = building.rooms.find((r) => r.roomId === roomId);
    if (room) return [room.name, building.name, campus.name].join(" · ");
  }
  return null;
}

const instant = (local: string): number | null => {
  const iso = fromLocalInput(local);
  const t = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(t) ? null : t;
};
const moment = (local: string): Date | null => {
  const time = instant(local);
  return time === null ? null : new Date(time);
};
const positive = (value: string): number | null => (/^\d+$/.test(value.trim()) && Number(value) > 0 ? Number(value) : null);

/** The model with its message references translated, for the student layout that shows it. */
export function translatePreview(model: ActivityDetailModel, tm: <T>(value: T) => T): ActivityDetailModel {
  return { ...model, title: tm(model.title), category: tm(model.category), organizer: tm(model.organizer) };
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
export function toPreviewModel(v: ActivityFormValues, lookups: PreviewLookups, files: ActivityAttachment[] | null): ActivityDetailModel {
  const semester = (id: string) => {
    const name = lookups.semesters.find((s) => s.semesterId === id)?.name;
    return name ? formatQuarterName(name) : null;
  };
  const sessions = v.sessions
    .map((s, i) => ({
      id: s.sessionId ?? `new-${i}`,
      start: moment(s.startsAt),
      end: moment(s.endsAt),
      location: s.accessMode === "online" ? null
        : s.locationMode === "room" ? (s.roomId ? roomPlace(lookups.campuses, s.roomId) ?? (s.location.trim() || null) : null)
          : s.location.trim() || null,
      accessMode: s.accessMode,
      accessLink: s.accessMode !== "offline" && isHttpsUrl(s.accessLink.trim()) ? s.accessLink.trim() : null,
      capacity: positive(s.capacity),
      confirmedCount: 0,
      isFull: false,
    }))
    .sort((a, b) => (a.start?.getTime() ?? Number.MAX_SAFE_INTEGER) - (b.start?.getTime() ?? Number.MAX_SAFE_INTEGER))
    .map((s, i) => ({ ...s, number: i + 1 }));
  const ends = sessions.map((s) => s.end?.getTime()).filter((n): n is number => n !== undefined);
  const deadline = previewCancellationDeadline(v.sessions);
  const capacity = v.unlimited ? null : positive(v.capacity);
  return {
    title: v.title.trim() || msg("managerActivities.preview.untitled"),
    category: lookups.categories.find((c) => c.categoryId === v.categoryId)?.name ?? msg("managerActivities.preview.noCategory"),
    organizer: lookups.organizations.find((o) => o.organizationId === v.organizationId)?.name ?? msg("managerActivities.preview.noOrganization"),
    semesters: [semester(v.semesterId), semester(v.secondSemesterId)].filter((name): name is string => name !== null),
    scoringSemester: semester(v.scoringSemesterId),
    scoringTerm: null,
    scoringTermUnknown: false,
    eligiblePrograms: [],
    start: sessions[0]?.start ?? null,
    end: ends.length ? new Date(Math.max(...ends)) : null,
    sessions,
    opensAt: moment(v.registrationOpensAt),
    closesAt: moment(v.registrationClosesAt),
    cancellationDeadline: deadline ? new Date(deadline) : null,
    capacity,
    capacitySet: v.unlimited || capacity !== null,
    waitlistEnabled: v.waitlistEnabled && v.sessions.length <= 1,
    registrationState: "open",
    eligibleFaculties: lookups.faculties.filter((f) => v.facultyIds.includes(f.facultyId)).map((f) => f.name),
    eligibleYears: v.enrollmentYears.split(",").map(positive).filter((year): year is number => year !== null).sort((a, b) => a - b),
    topic: v.topic,
    score: null,
    minSessionsRequired: positive(v.minAttendedSessions),
    description: v.descriptionDoc,
    files: files === null ? null : files.map((f) => ({ id: f.attachmentId, name: f.fileName, sizeBytes: f.sizeBytes })),
  };
}
