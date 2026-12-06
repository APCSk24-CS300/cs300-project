import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { CalendarService } from "../services/calendar.service";
import { calendarExportFileFixture } from "../mocks/calendarFixtures";
import type { CalendarEntry, CalendarView as CalendarData } from "../types";
import { CalendarView } from "./CalendarView";
import { fireEvent, render, screen } from "../../../../tests/test-utils";

vi.mock("@/libs/downloadFile", () => ({
  saveDownloadedFile: vi.fn((_file: unknown, fallbackName: string) => fallbackName),
}));

type CalendarDisplayView = "month" | "week";
type CalendarPeriodDirection = "previous" | "next";
type CalendarState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "success"; calendar: CalendarData };

function entry(
  id: string,
  status: CalendarEntry["status"],
  startsAt: string,
  endsAt: string,
  conflict: boolean,
  entryType: CalendarEntry["entryType"] = "SelectedSession",
): CalendarEntry {
  return {
    id,
    activityId: `activity-${id}`,
    activityTitle: `Activity ${id}`,
    status,
    entryType,
    startsAt: new Date(startsAt),
    endsAt: new Date(endsAt),
    location: "Room 101",
    accessMode: "offline",
    accessLink: null,
    conflict,
  };
}

const calendar: CalendarData = {
  timezone: "Asia/Ho_Chi_Minh",
  entries: [
    entry("confirmed-a", "Confirmed", "2026-12-10T03:00:00.000Z", "2026-12-10T04:00:00.000Z", true),
    entry("confirmed-b", "Confirmed", "2026-12-10T03:30:00.000Z", "2026-12-10T04:30:00.000Z", true),
    entry("adjacent", "Confirmed", "2026-12-10T04:30:00.000Z", "2026-12-10T05:00:00.000Z", false),
    entry("waitlisted", "Waitlisted", "2026-12-10T03:15:00.000Z", "2026-12-10T03:45:00.000Z", false),
    entry("followed", "Followed", "2026-12-10T03:15:00.000Z", "2026-12-10T03:45:00.000Z", false),
    entry("multi-date", "Confirmed", "2026-12-15T03:00:00.000Z", "2026-12-17T05:00:00.000Z", true, "ParticipationWindow"),
    entry("within-window", "Confirmed", "2026-12-16T03:00:00.000Z", "2026-12-16T04:00:00.000Z", true),
  ],
};

function renderCalendar(
  state: CalendarState,
  options: {
    view?: CalendarDisplayView;
    periodLabel?: string;
    period?: { startsAt: Date; endsAt: Date };
    onRetry?: () => void;
    onViewChange?: (view: CalendarDisplayView) => void;
    onPeriodChange?: (direction: CalendarPeriodDirection) => void;
    exportService?: Pick<CalendarService, "exportCalendar">;
  } = {},
) {
  const props = {
    state,
    view: options.view ?? "month",
    periodLabel: options.periodLabel ?? "December 2026",
    period: options.period,
    onRetry: options.onRetry ?? vi.fn(),
    onViewChange: options.onViewChange ?? vi.fn(),
    onPeriodChange: options.onPeriodChange ?? vi.fn(),
    exportService: options.exportService,
  };
  return { ...render(<CalendarView {...props} />), props };
}

describe("CalendarView", () => {
  it("announces the loading state", () => {
    renderCalendar({ kind: "loading" });
    expect(screen.getByRole("status")).toHaveTextContent("Loading calendar");
  });

  it("shows an empty state when the successful response has no entries", () => {
    renderCalendar({ kind: "success", calendar: { timezone: "Asia/Ho_Chi_Minh", entries: [] } });
    expect(screen.getByText(/no activities scheduled/i)).toBeInTheDocument();
  });

  it("shows a retry action for load errors", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    renderCalendar({ kind: "error", message: "Calendar data is temporarily unavailable." }, { onRetry });
    expect(screen.getByRole("alert")).toHaveTextContent("Calendar data is temporarily unavailable.");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("integrates calendar export and reports download feedback", async () => {
    const user = userEvent.setup();
    const exportCalendar = vi.fn().mockResolvedValue(calendarExportFileFixture());
    renderCalendar(
      { kind: "success", calendar },
      { exportService: { exportCalendar } },
    );

    await user.click(screen.getByRole("button", { name: "Export calendar" }));

    expect(await screen.findByText("myHCMUS-calendar.ics was downloaded.")).toHaveAttribute("role", "status");
    expect(exportCalendar).toHaveBeenCalledOnce();
  });

  it("renders status labels, Confirmed-only conflicts, and full multi-date ranges", () => {
    renderCalendar({ kind: "success", calendar });
    expect(screen.getAllByText("Confirmed")).toHaveLength(5);
    expect(screen.getByText("Waitlisted")).toBeInTheDocument();
    expect(screen.getByText("Followed")).toBeInTheDocument();
    expect(screen.getAllByText(/schedule conflict/i)).toHaveLength(4);
    expect(screen.getByText(/15\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/17\/12\/2026/)).toBeInTheDocument();
  });

  it("opens accessible activity details by keyboard and restores focus on Escape", async () => {
    const user = userEvent.setup();
    renderCalendar({ kind: "success", calendar });
    const opener = screen.getByRole("button", { name: "View details for Activity confirmed-a" });

    opener.focus();
    await user.keyboard("{Enter}");

    const dialog = await screen.findByRole("dialog", { name: "Activity confirmed-a" });
    expect(dialog).toHaveTextContent("Status: Confirmed");
    expect(dialog).toHaveTextContent("Location: Room 101");
    expect(dialog).toHaveTextContent("10/12/2026");
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();

    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("requests period and view changes and reflects the controlled selection", async () => {
    const user = userEvent.setup();
    const onPeriodChange = vi.fn();
    const onViewChange = vi.fn();
    const view = renderCalendar({ kind: "success", calendar }, { onPeriodChange, onViewChange });

    await user.click(screen.getByRole("button", { name: "Week view" }));
    expect(onViewChange).toHaveBeenCalledWith("week");
    await user.click(screen.getByRole("button", { name: "Next period" }));
    expect(onPeriodChange).toHaveBeenCalledWith("next");

    view.rerender(
      <CalendarView
        {...view.props}
        view="week"
        periodLabel="7-13 December 2026"
      />,
    );
    expect(screen.getByRole("button", { name: "Week view" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("7-13 December 2026")).toBeInTheDocument();
  });

  it("keeps multi-date entries visible whenever their full range overlaps the selected period", () => {
    renderCalendar({ kind: "success", calendar }, {
      period: {
        startsAt: new Date("2026-12-16T00:00:00.000Z"),
        endsAt: new Date("2026-12-17T00:00:00.000Z"),
      },
    });

    expect(screen.getByText("Activity multi-date")).toBeInTheDocument();
    expect(screen.queryByText("Activity confirmed-a")).not.toBeInTheDocument();
  });
});
