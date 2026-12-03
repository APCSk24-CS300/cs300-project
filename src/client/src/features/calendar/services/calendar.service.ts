import { api } from "@/libs/api-client";
import { getDataSource } from "@/libs/service-mode";
import { fileNameFromDisposition } from "@/libs/downloadFile";
import { mapCalendarView } from "../mappers/calendar.mapper";
import { MockCalendarService } from "../mocks/calendar.mock";
import type { CalendarExportFile, CalendarView, CalendarViewResponseDTO } from "../types";

export interface CalendarService {
  getCalendar(signal?: AbortSignal): Promise<CalendarView>;
  exportCalendar(): Promise<CalendarExportFile>;
}

export class RealCalendarService implements CalendarService {
  private exportInFlight: Promise<CalendarExportFile> | null = null;

  async getCalendar(signal?: AbortSignal): Promise<CalendarView> {
    const response = signal
      ? await api.get<CalendarViewResponseDTO>("/calendar", { signal })
      : await api.get<CalendarViewResponseDTO>("/calendar");
    return mapCalendarView(response.data);
  }

  exportCalendar(): Promise<CalendarExportFile> {
    if (!this.exportInFlight) {
      this.exportInFlight = this.requestExport().finally(() => {
        this.exportInFlight = null;
      });
    }
    return this.exportInFlight;
  }

  private async requestExport(): Promise<CalendarExportFile> {
    const response = await api.request<Blob>("/calendar/export", "GET", { responseType: "blob" });
    return {
      blob: response.data,
      contentType: "text/calendar; charset=utf-8",
      fileName: fileNameFromDisposition(
        response.headers.get("Content-Disposition"),
        "myHCMUS-calendar.ics",
      ),
    };
  }
}

export function createCalendarService(): CalendarService {
  return getDataSource() === "api"
    ? new RealCalendarService()
    : new MockCalendarService();
}

export const calendarService: CalendarService = createCalendarService();
