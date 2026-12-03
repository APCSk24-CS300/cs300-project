import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { CalendarEntryDTO, CalendarViewDTO } from "../types";
import { CalendarView } from "./CalendarView";
import { render, screen } from "../../../../tests/test-utils";

type CalendarDisplayView = "month" | "week";
type CalendarPeriodDirection = "previous" | "next";
type CalendarState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "success"; calendar: CalendarViewDTO };

function entry(
  id: string,
  status: CalendarEntryDTO["status"],
  startsAt: string,
  endsAt: string,
  conflict: boolean,
  entryType: CalendarEntryDTO["entryType"] = "SelectedSession",
): CalendarEntryDTO {
  return {
    id,
    activityId: `activity-${id}`,
    activityTitle: `Activity ${id}`,
    status,
    entryType,
    startsAt,
    endsAt,
    location: "Room 101",
    accessMode: "offline",
    accessLink: null,
    conflict,
  };
}

const calendar: CalendarViewDTO = {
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
    onRetry?: () => void;
    onViewChange?: (view: CalendarDisplayView) => void;
    onPeriodChange?: (direction: CalendarPeriodDirection) => void;
  } = {},
) {
  const props = {
    state,
    view: options.view ?? "month",
    periodLabel: options.periodLabel ?? "December 2026",
    onRetry: options.onRetry ?? vi.fn(),
    onViewChange: options.onViewChange ?? vi.fn(),
    onPeriodChange: options.onPeriodChange ?? vi.fn(),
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

  it("renders status labels, Confirmed-only conflicts, and full multi-date ranges", () => {
    renderCalendar({ kind: "success", calendar });
    expect(screen.getAllByText("Confirmed")).toHaveLength(5);
    expect(screen.getByText("Waitlisted")).toBeInTheDocument();
    expect(screen.getByText("Followed")).toBeInTheDocument();
    expect(screen.getAllByText(/schedule conflict/i)).toHaveLength(4);
    expect(screen.getByText(/15\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/17\/12\/2026/)).toBeInTheDocument();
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
});
