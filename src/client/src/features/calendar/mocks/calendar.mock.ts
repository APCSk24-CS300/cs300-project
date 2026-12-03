import { mapCalendarView } from "../mappers/calendar.mapper";
import {
  CALENDAR_ICS_FIXTURE,
  EMPTY_CALENDAR_ICS_FIXTURE,
  calendarExportFileFixture,
  calendarJsonResponseFixture,
} from "./calendarFixtures";
import type { CalendarErrorResponseDTO, CalendarExportFile, CalendarView, CalendarViewResponseDTO } from "../types";
import type { CalendarService } from "../services/calendar.service";

const DEFAULT_LATENCY = 350;

type MockCalendarResponse = CalendarViewResponseDTO | CalendarErrorResponseDTO;

function abortError(): Error {
  if (typeof DOMException !== "undefined") {
    return new DOMException("The request was aborted.", "AbortError");
  }
  return Object.assign(new Error("The request was aborted."), { name: "AbortError" });
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    function onAbort() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(abortError());
    }

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export class MockCalendarService implements CalendarService {
  private readonly response: MockCalendarResponse;
  private readonly latency: number;
  private exportInFlight: Promise<CalendarExportFile> | null = null;

  constructor(response: MockCalendarResponse = calendarJsonResponseFixture, latency = DEFAULT_LATENCY) {
    this.response = response;
    this.latency = latency;
  }

  async getCalendar(signal?: AbortSignal): Promise<CalendarView> {
    await wait(this.latency, signal);
    if (!this.response.success) throw new Error(this.response.message);
    return mapCalendarView(this.response.data);
  }

  exportCalendar(): Promise<CalendarExportFile> {
    if (!this.exportInFlight) {
      this.exportInFlight = this.createExport().finally(() => {
        this.exportInFlight = null;
      });
    }
    return this.exportInFlight;
  }

  private async createExport(): Promise<CalendarExportFile> {
    await wait(this.latency);
    if (!this.response.success) throw new Error(this.response.message);
    const hasConfirmedEntries = this.response.data.entries.some((entry) => entry.status === "Confirmed");
    return calendarExportFileFixture(hasConfirmedEntries ? CALENDAR_ICS_FIXTURE : EMPTY_CALENDAR_ICS_FIXTURE);
  }
}
