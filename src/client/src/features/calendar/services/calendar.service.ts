import { api } from "@/libs/api-client";
import { getDataSource } from "@/libs/service-mode";
import { mapCalendarView } from "../mappers/calendar.mapper";
import { MockCalendarService } from "../mocks/calendar.mock";
import type { CalendarView, CalendarViewResponseDTO } from "../types";

export interface CalendarService {
  getCalendar(signal?: AbortSignal): Promise<CalendarView>;
}

export class RealCalendarService implements CalendarService {
  async getCalendar(signal?: AbortSignal): Promise<CalendarView> {
    const response = signal
      ? await api.get<CalendarViewResponseDTO>("/calendar", { signal })
      : await api.get<CalendarViewResponseDTO>("/calendar");
    return mapCalendarView(response.data);
  }
}

export function createCalendarService(): CalendarService {
  return getDataSource() === "api"
    ? new RealCalendarService()
    : new MockCalendarService();
}
