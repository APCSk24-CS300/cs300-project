import type { CalendarEntryDTO, CalendarExportFile, CalendarViewDTO, CalendarViewResponseDTO } from "../types";

export const CALENDAR_ICS_FIXTURE = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//myHCMUS//Calendar//EN",
  "BEGIN:VEVENT",
  "UID:registration-1-session-1@myhcmus",
  "DTSTAMP:20261203T000000Z",
  "DTSTART:20261210T030000Z",
  "DTEND:20261210T043000Z",
  "SUMMARY:Student Volunteer Orientation",
  "LOCATION:Room 101",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n") + "\r\n";

export const EMPTY_CALENDAR_ICS_FIXTURE = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//myHCMUS//Calendar//EN",
  "END:VCALENDAR",
].join("\r\n") + "\r\n";

export const calendarEntryFixture: CalendarEntryDTO = {
  id: "registration-1-session-1",
  activityId: "activity-1",
  activityTitle: "Student Volunteer Orientation",
  status: "Confirmed",
  entryType: "SelectedSession",
  startsAt: "2026-12-10T03:00:00.000Z",
  endsAt: "2026-12-10T04:30:00.000Z",
  location: "Room 101",
  accessMode: "offline",
  accessLink: null,
  conflict: false,
};

export const calendarViewFixture: CalendarViewDTO = {
  timezone: "Asia/Ho_Chi_Minh",
  entries: [calendarEntryFixture],
};

export const calendarJsonResponseFixture: CalendarViewResponseDTO = {
  success: true,
  data: calendarViewFixture,
};

export const calendarEmptyJsonResponseFixture: CalendarViewResponseDTO = {
  success: true,
  data: {
    timezone: "Asia/Ho_Chi_Minh",
    entries: [],
  },
};

export const calendarLoadStateFixtures = {
  loading: { state: "loading" },
  empty: { state: "empty", response: calendarEmptyJsonResponseFixture },
  success: { state: "success", response: calendarJsonResponseFixture },
  error: {
    state: "error",
    retryable: true,
    response: {
      success: false,
      code: "SERVICE_UNAVAILABLE",
      message: "Calendar data is temporarily unavailable.",
    },
  },
} as const;

export const calendarPeriodViewFixtures = {
  month: {
    view: "month",
    period: { startsAt: "2026-12-01", endsAt: "2026-12-31" },
    response: calendarJsonResponseFixture,
  },
  week: {
    view: "week",
    period: { startsAt: "2026-12-07", endsAt: "2026-12-13" },
    response: calendarJsonResponseFixture,
  },
} as const;

export function calendarExportFileFixture(ics = CALENDAR_ICS_FIXTURE): CalendarExportFile {
  return {
    blob: new Blob([ics], { type: "text/calendar; charset=utf-8" }),
    contentType: "text/calendar; charset=utf-8",
    fileName: "myHCMUS-calendar.ics",
  };
}

export const calendarExportStateFixtures = {
  idle: { state: "idle", file: null },
  generating: { state: "generating", file: null },
  downloaded: {
    state: "downloaded",
    file: calendarExportFileFixture(),
  },
  emptyDownloaded: {
    state: "emptyDownloaded",
    file: calendarExportFileFixture(EMPTY_CALENDAR_ICS_FIXTURE),
  },
  cancelled: { state: "idle", outcome: "cancelled", file: null },
  downloadBlocked: {
    state: "retryableError",
    reason: "download-blocked",
    message: "The browser blocked the download.",
  },
  retryableError: {
    state: "retryableError",
    reason: "generation-failed",
    message: "The calendar export could not be generated.",
  },
} as const;

export const calendarExportFailureFixture = {
success: false,
code: "SERVICE_UNAVAILABLE",
message: "Calendar data is temporarily unavailable.",
} as const;
