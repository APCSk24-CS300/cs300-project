export type CalendarEntryStatusDTO = "Confirmed" | "Waitlisted" | "Followed";
export type CalendarEntryTypeDTO = "SelectedSession" | "ParticipationWindow";
export type CalendarAccessModeDTO = "online" | "offline" | "hybrid";

export interface CalendarEntryDTO {
  id: string;
  activityId: string;
  activityTitle: string;
  status: CalendarEntryStatusDTO;
  entryType: CalendarEntryTypeDTO;
  startsAt: string;
  endsAt: string;
  location: string | null;
  accessMode: CalendarAccessModeDTO | null;
  accessLink: string | null;
  conflict: boolean;
}

export interface CalendarViewDTO {
  timezone: string;
  entries: CalendarEntryDTO[];
}

export interface CalendarViewResponseDTO {
  success: boolean;
  data: CalendarViewDTO;
}

export interface CalendarExportFile {
  blob: Blob;
  contentType: "text/calendar; charset=utf-8";
  fileName: "myHCMUS-calendar.ics";
}
