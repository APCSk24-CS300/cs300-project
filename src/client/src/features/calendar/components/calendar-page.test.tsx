import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "../../../../tests/test-utils";
import { getMockSearchParams, mockRouter, setMockRoute } from "../../../../tests/navigation-mock";
import type { CalendarEvent } from "../lib/events";
import type { LoadedCalendar } from "../lib/load-events";
import { CalendarPage } from "./CalendarPage";

// 10:00 on Monday 7 December 2026 in Ho Chi Minh City.
const now = new Date("2026-12-07T03:00:00.000Z");

function event(id: string, start: string, status: CalendarEvent["status"], extra: Partial<CalendarEvent> = {}): CalendarEvent {
  const from = new Date(start);
  return {
    id, activityId: id, title: `Activity ${id}`, start: from, end: new Date(from.getTime() + 60 * 60 * 1000), allDay: false,
    location: "Room 101", category: null, status, placesLeft: null, waitlisted: false, registrationUrl: `/student/activities/${id}`, ...extra,
  };
}

const events = [
  event("reg", "2026-12-10T02:00:00.000Z", "registered", { title: "Nghiên cứu khoa học" }),
  event("fol", "2026-12-10T05:00:00.000Z", "following"),
  event("opn", "2026-12-10T07:00:00.000Z", "open", { placesLeft: 12, category: "Volunteer" }),
  event("opn2", "2026-12-10T08:00:00.000Z", "open"),
  event("old", "2026-12-02T02:00:00.000Z", "past"),
];

const load = () => Promise.resolve<LoadedCalendar>({ events, now });

function mockViewport(matches: (query: string) => boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: matches(query), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
}

describe("CalendarPage on a wide screen", () => {
  beforeEach(() => {
    setMockRoute("/student/calendar");
    mockViewport(() => true);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("shows the month grid with a label, day counts, chips and the status as text", async () => {
    render(<CalendarPage load={load} />);
    const grid = await screen.findByRole("grid", { name: "December 2026" });
    expect(within(grid).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(within(grid).getAllByRole("row")).toHaveLength(6); // header + 5 weeks
    expect(within(grid).getByRole("gridcell", { name: /Thursday 10 December, 4 activities/ })).toBeInTheDocument();
    expect(within(grid).getByRole("button", { name: "09:00, Nghiên cứu khoa học, Registered" })).toBeInTheDocument();
    expect(within(grid).getByRole("gridcell", { name: /Monday 7 December, no activities, today/ })).toBeInTheDocument();
  });

  it("shows two chips per day and the rest behind +N more, which opens the day", async () => {
    const user = userEvent.setup();
    render(<CalendarPage load={load} />);
    const grid = await screen.findByRole("grid");
    expect(within(grid).getAllByRole("button", { name: /Thursday|Registered|Following|Open for/ }).length).toBeGreaterThan(0);
    await user.click(within(grid).getByRole("button", { name: "+2 more" }));
    const dialog = await screen.findByRole("dialog", { name: /Thursday, 10 December 2026/ });
    expect(within(dialog).getAllByRole("button", { name: /^\d\d:\d\d,/ })).toHaveLength(4);
    await user.click(within(dialog).getByRole("button", { name: "14:00, Activity opn, Open for registration" }));
    const details = await screen.findByRole("dialog", { name: "Activity opn" });
    expect(within(details).getByText("12 places")).toBeInTheDocument();
    expect(within(details).getByText("Volunteer")).toBeInTheDocument();
    expect(within(details).getByRole("link", { name: "Register" })).toHaveAttribute("href", "/student/activities/opn");
    expect(within(details).getByRole("button", { name: "Add to calendar" })).toBeInTheDocument();
  });

  it("uses View for a registered event and Register for a followed one in Up next", async () => {
    render(<CalendarPage load={load} />);
    const upNext = await screen.findByRole("region", { name: "Up next" });
    expect(within(upNext).getByRole("link", { name: /^View\s?: Nghiên cứu khoa học$/ })).toHaveAttribute("href", "/student/activities/reg");
    expect(within(upNext).getByRole("link", { name: /^Register\s?: Activity fol$/ })).toBeInTheDocument();
    expect(within(upNext).queryByText("Activity opn")).toBeNull(); // open ones are not "up next"
    expect(within(upNext).getAllByText("In 3 days").length).toBeGreaterThan(0);
    expect(within(upNext).getByRole("link", { name: "View my registrations" })).toHaveAttribute("href", "/student/registrations");
  });

  it("filters by status, counts them, and keeps the filter in the address", async () => {
    const user = userEvent.setup();
    render(<CalendarPage load={load} />);
    const open = await screen.findByRole("button", { name: /Open for registration\s*2/ });
    expect(open).toHaveAttribute("aria-pressed", "true");
    await user.click(open);
    expect(mockRouter.replace).toHaveBeenLastCalledWith("/student/calendar?show=registered%2Cfollowing%2Cpast", { scroll: false });
  });

  it("moves by month, goes back with Today, and keeps the view in the address", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<CalendarPage load={load} />);
    await user.click(await screen.findByRole("button", { name: "Next month" }));
    expect(mockRouter.replace).toHaveBeenLastCalledWith("/student/calendar?date=2027-01-07", { scroll: false });
    rerender(<CalendarPage load={load} />);
    expect(await screen.findByRole("grid", { name: "January 2027" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Today" }));
    expect(getMockSearchParams().get("date")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Agenda" }));
    expect(getMockSearchParams().get("view")).toBe("agenda");
  });

  it("moves between days with the arrow keys, Home and End", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<CalendarPage load={load} />);
    const cell = await screen.findByRole("gridcell", { name: /Monday 7 December/ });
    cell.focus();
    await user.keyboard("{ArrowRight}");
    expect(getMockSearchParams().get("date")).toBe("2026-12-08");
    rerender(<CalendarPage load={load} />);
    await user.keyboard("{End}");
    expect(getMockSearchParams().get("date")).toBe("2026-12-13");
  });

  it("downloads an .ics of upcoming registered and followed events", async () => {
    const user = userEvent.setup();
    let saved = "";
    vi.stubGlobal("URL", Object.assign(URL, {
      createObjectURL: (blob: Blob) => { void blob.text().then((text) => { saved = text; }); return "blob:x"; },
      revokeObjectURL: vi.fn(),
    }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<CalendarPage load={load} />);
    await user.click(await screen.findByRole("button", { name: "Subscribe (.ics)" }));
    expect(await screen.findByText("Calendar file downloaded.")).toBeInTheDocument();
    await vi.waitFor(() => expect(saved).toContain("SUMMARY:Nghiên cứu khoa học"));
    expect(saved).toContain("SUMMARY:Activity fol");
    expect(saved).not.toContain("Activity opn");
    expect(saved).not.toContain("Activity old");
  });

  it("shows an error with Retry and does not block the page", async () => {
    const user = userEvent.setup();
    const failing = vi.fn().mockRejectedValueOnce(new Error("down")).mockImplementation(load);
    render(<CalendarPage load={failing} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Calendar unavailable");
    expect(screen.getByRole("heading", { name: "Calendar", level: 1 })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("grid")).toBeInTheDocument();
  });
});

describe("CalendarPage on a phone", () => {
  beforeEach(() => {
    setMockRoute("/student/calendar?date=2026-12-10");
    mockViewport(() => false);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("has no month grid: a week strip, the day's list and no Up next", async () => {
    const user = userEvent.setup();
    render(<CalendarPage load={load} />);
    const strip = await screen.findByRole("group", { name: /Week of/ });
    expect(screen.queryByRole("grid")).toBeNull();
    expect(screen.queryByRole("region", { name: "Up next" })).toBeNull();
    expect(within(strip).getAllByRole("button")).toHaveLength(7);
    expect(within(strip).getByRole("button", { name: /Thursday 10 December, 4 activities/ })).toHaveAttribute("aria-pressed", "true");
    const day = screen.getByRole("region", { name: "Thursday 10 December" });
    expect(within(day).getByText("4 activities")).toBeInTheDocument();
    expect(within(day).getByRole("link", { name: /^View\s?: Nghiên cứu khoa học$/ })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Calendar view" })).toHaveTextContent("WeekAgenda");
    await user.click(screen.getByRole("button", { name: "Next week" }));
    expect(mockRouter.replace).toHaveBeenLastCalledWith("/student/calendar?date=2026-12-17", { scroll: false });
  });

  it("shows a friendly empty day with a link to browse activities", async () => {
    setMockRoute("/student/calendar?date=2026-12-12");
    render(<CalendarPage load={load} />);
    expect(await screen.findByText("No activities on this day")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Browse activities" })).toHaveAttribute("href", "/student/activities");
  });

  it("opens event details as a sheet from a card", async () => {
    const user = userEvent.setup();
    render(<CalendarPage load={load} />);
    await user.click(await screen.findByRole("button", { name: "09:00, Nghiên cứu khoa học, Registered" }));
    expect(await screen.findByRole("dialog", { name: "Nghiên cứu khoa học" })).toBeInTheDocument();
  });
});

describe("multi-day events and sessions in the month grid", () => {
  const stay = event("camp", "2026-12-09T17:00:00.000Z", "registered", { title: "Summer camp", end: new Date("2026-12-12T16:59:00.000Z"), allDay: true });
  const sessions = [1, 2].map((n) => event(`s${n}`, `2026-12-${n === 1 ? "08" : "15"}T02:00:00.000Z`, "registered", { title: "Workshop", sessionIndex: n, sessionCount: 2 }));
  const loadMore = () => Promise.resolve<LoadedCalendar>({ events: [stay, ...sessions], now });

  beforeEach(() => {
    setMockRoute("/student/calendar");
    mockViewport(() => true);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("draws a continuous event as one bar across its days, not a chip in each", async () => {
    render(<CalendarPage load={loadMore} />);
    const grid = await screen.findByRole("grid");
    const bars = within(grid).getAllByRole("button", { name: /^Summer camp, Thursday 10 December to Saturday 12 December, Registered$/ });
    expect(bars).toHaveLength(1);
    expect(bars[0]).toHaveStyle({ gridColumn: "4 / 7" });
    expect(within(grid).getByRole("gridcell", { name: /Friday 11 December, 1 activity/ })).toBeInTheDocument();
  });

  it("keeps separate sessions as their own chips with an n/N badge", async () => {
    render(<CalendarPage load={loadMore} />);
    const grid = await screen.findByRole("grid");
    const chips = within(grid).getAllByRole("button", { name: /^09:00, Workshop, Registered, Session \d of 2$/ });
    expect(chips).toHaveLength(2);
    expect(chips[0]).toHaveTextContent("1/2");
    expect(chips[1]).toHaveTextContent("2/2");
    expect(within(grid).queryAllByRole("button", { name: /Workshop, .* to / })).toHaveLength(0);
  });
});
