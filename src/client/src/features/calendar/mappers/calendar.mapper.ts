import type { CalendarEntry, CalendarEntryDTO, CalendarView, CalendarViewDTO } from "../types";

export function mapCalendarEntry(dto: CalendarEntryDTO): CalendarEntry {
  return {
    ...dto,
    startsAt: new Date(dto.startsAt),
    endsAt: new Date(dto.endsAt),
  };
}

export function mapCalendarView(dto: CalendarViewDTO): CalendarView {
  return {
    timezone: dto.timezone,
    entries: dto.entries.map(mapCalendarEntry),
  };
}
