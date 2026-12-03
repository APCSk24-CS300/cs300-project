import { api } from "@/libs/api-client";
import { fileNameFromDisposition } from "@/libs/downloadFile";
import { mapCalendarView } from "../mappers/calendar.mapper";
import type { CalendarExportFile, CalendarView, CalendarViewResponseDTO } from "../types";

export interface CalendarService {
  getCalendar(signal?: AbortSignal): Promise<CalendarView>;
  exportCalendar(signal?: AbortSignal): Promise<CalendarExportFile>;
}

export class RealCalendarService implements CalendarService {
  private exportInFlight: Promise<CalendarExportFile> | null = null;

  async getCalendar(signal?: AbortSignal): Promise<CalendarView> {
    const response = signal
      ? await api.get<CalendarViewResponseDTO>("/calendar", { signal })
      : await api.get<CalendarViewResponseDTO>("/calendar");
    return mapCalendarView(response.data);
  }

  exportCalendar(signal?: AbortSignal): Promise<CalendarExportFile> {
    if (!this.exportInFlight) {
      this.exportInFlight = this.requestExport(signal).finally(() => {
        this.exportInFlight = null;
      });
    }
    return this.exportInFlight;
  }

  private async requestExport(signal?: AbortSignal): Promise<CalendarExportFile> {
    const response = await api.request<Blob>("/calendar/export", "GET", {
      responseType: "blob",
      ...(signal ? { signal } : {}),
    });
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
  return new RealCalendarService();
}

export const calendarService: CalendarService = createCalendarService();
