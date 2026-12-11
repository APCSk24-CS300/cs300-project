import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ActivityRegistrationView } from "@/features/registrations/components/ActivityRegistrationView";
import { ManagerRegistrationsView } from "@/features/registrations/components/ManagerRegistrationsView";
import { MyRegistrationsView } from "@/features/registrations/components/MyRegistrationsView";
import { OpenActivitiesView } from "@/features/registrations/components/OpenActivitiesView";
import { REGISTRATION_CONTENT } from "@/features/registrations/config/content";
import { RealRegistrationService, type RegistrationService } from "@/features/registrations/services/registration.service";
import { readRegistrationDb, resetRegistrationDb, updateRegistrationDb } from "@/mocks/db/registration-store";
import { expectNoA11yViolations, renderWithProviders, signInAs } from "../../../../tests/test-utils";

/**
 * Critical registration workflows end to end through the real service, API client and MSW handlers
 * (src/specs/006-activity-registration, SC-001, SC-005).
 */
const STUDENT = "student1@example.invalid";
const MANAGER = "manager1@example.invalid";

function failing(overrides: Partial<RegistrationService>): RegistrationService {
  const real = new RealRegistrationService();
  return Object.assign(Object.create(Object.getPrototypeOf(real)) as RegistrationService, real, overrides);
}

beforeEach(() => resetRegistrationDb());

describe("OpenActivitiesView (UC-10 step 1)", () => {
  it("lists open activities with their state and the student's own status", async () => {
    signInAs(STUDENT);
    const { container } = renderWithProviders(<OpenActivitiesView />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading activities");
    const list = await screen.findByRole("list", { name: REGISTRATION_CONTENT.openActivities.listLabel });
    const cleanup = within(list).getByRole("heading", { name: "Green Campus Cleanup" }).closest("li")!;
    expect(within(cleanup).getByText("Open")).toBeInTheDocument();
    expect(within(cleanup).getByRole("link", { name: "View and register for Green Campus Cleanup" })).toHaveAttribute("href", "/student/activities/ACT-M01");
    const trip = within(list).getByRole("heading", { name: "Volunteer Teaching Trip" }).closest("li")!;
    expect(within(trip).getByText("Waitlisted · position 2")).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("shows the empty and the retryable error states", async () => {
    signInAs(STUDENT);
    const listOpenActivities = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce([]);
    renderWithProviders(<OpenActivitiesView service={failing({ listOpenActivities })} />);
    expect(await screen.findByText(REGISTRATION_CONTENT.openActivities.errorTitle)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: REGISTRATION_CONTENT.retry }));
    expect(await screen.findByText(REGISTRATION_CONTENT.openActivities.emptyTitle)).toBeInTheDocument();
  });
});

describe("ActivityRegistrationView (UC-10, UC-13)", () => {
  it("registers in three steps: open, Register, confirm (SC-001)", async () => {
    signInAs(STUDENT);
    renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
    await userEvent.click(await screen.findByRole("button", { name: "Register" }));
    const dialog = screen.getByRole("dialog", { name: "Confirm registration" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Register" }));

    expect(await screen.findByText("Registration confirmed")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Your registration:/)).toHaveTextContent("Confirmed"));
    expect(screen.getByRole("button", { name: "Register" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Register" })).toHaveClass("bg-primary");
    expect(within(screen.getByText("Registration confirmed").closest('[role="status"]')!).getByRole("link", { name: "Manage in My Registrations" })).toHaveAttribute("href", "/student/registrations");
    expect(readRegistrationDb().registrations.filter((r) => r.activityId === "ACT-M01" && r.userId === "user-001")).toHaveLength(1);
  });

  it("dismissing the confirmation creates nothing (A1)", async () => {
    signInAs(STUDENT);
    renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
    await userEvent.click(await screen.findByRole("button", { name: "Register" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(readRegistrationDb().registrations.some((r) => r.activityId === "ACT-M01" && r.userId === "user-001")).toBe(false);
  });

  it("requires a session, warns below the minimum, and registers the chosen sessions (A11, A12)", async () => {
    signInAs(STUDENT);
    renderWithProviders(<ActivityRegistrationView activityId="ACT-M02" />);
    const register = await screen.findByRole("button", { name: "Register" });
    expect(register).toBeDisabled();
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes[2]).toBeDisabled(); // full session (A14)
    await userEvent.click(boxes[0]!);
    expect(screen.getByText(/You selected 1 of the 2 sessions/)).toBeInTheDocument();
    await userEvent.click(register);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Register" }));
    expect(await screen.findByText("Registration confirmed")).toBeInTheDocument();
    expect(screen.getByText(/needed for training-score credit/)).toBeInTheDocument();
    const saved = readRegistrationDb().registrations.find((r) => r.activityId === "ACT-M02" && r.userId === "user-001")!;
    expect(saved.sessionIds).toEqual(["201"]);
  });

  it("warns about a schedule conflict and registers when the student continues (A6)", async () => {
    signInAs(STUDENT);
    renderWithProviders(<ActivityRegistrationView activityId="ACT-M06" />);
    await userEvent.click(await screen.findByRole("button", { name: "Register" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Register" }));
    expect(await screen.findByText("Schedule conflict")).toBeInTheDocument();
    expect(screen.getByText(/Overlaps with "English Speaking Club"/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Register anyway" }));
    expect(await screen.findByText("Registration confirmed")).toBeInTheDocument();
  });

  it("offers the waiting list when full and shows the position (UC-13)", async () => {
    signInAs(STUDENT);
    renderWithProviders(<ActivityRegistrationView activityId="ACT-M03" />);
    expect(await screen.findByText("This activity is full")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Join waitlist" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Join waiting list" }));
    expect(await screen.findByText("You are number 2 on the waiting list.")).toBeInTheDocument();
  });

  it("explains ineligibility, closed and unknown activities (A2, A3)", async () => {
    signInAs(STUDENT);
    const { unmount } = renderWithProviders(<ActivityRegistrationView activityId="ACT-M04" />);
    expect(await screen.findByText("You can't register for this activity")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Register" })).not.toBeInTheDocument();
    unmount();

    const second = renderWithProviders(<ActivityRegistrationView activityId="ACT-M05" />);
    expect(await screen.findByText(/Registration opens on/)).toBeInTheDocument();
    second.unmount();

    renderWithProviders(<ActivityRegistrationView activityId="NOPE" />);
    expect(await screen.findByText(REGISTRATION_CONTENT.detail.notFoundTitle)).toBeInTheDocument();
  });

  it("shows public activity detail anonymously and the unavailable fallback when requested", async () => {
    updateRegistrationDb(db => { db.activities.find(activity => activity.id === "ACT-M01")!.waitlistEnabled = true; });
    const first = renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
    expect(await screen.findByText("Community Service")).toBeInTheDocument();
    expect(screen.getByText("Enabled when full")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Register" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Follow activity" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Your registration:/)).not.toBeInTheDocument();
    first.unmount();

    renderWithProviders(<ActivityRegistrationView activityId="NOPE" unavailableFallback />);
    expect(await screen.findByText("Activity information is unavailable.")).toBeInTheDocument();
  });
});

describe("MyRegistrationsView (UC-11, UC-12, UC-13 A7)", () => {
  it("lists registrations with status, cancels after confirmation and refreshes", async () => {
    signInAs(STUDENT);
    const { container } = renderWithProviders(<MyRegistrationsView />);
    const list = await screen.findByRole("list", { name: REGISTRATION_CONTENT.myRegistrations.listLabel });
    expect(list.children).toHaveLength(4);
    expect(within(list).getByText(/The cancellation period ended/)).toBeInTheDocument();
    await expectNoA11yViolations(container);

    await userEvent.click(screen.getByRole("button", { name: "Cancel registration for English Speaking Club" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel registration" }));
    expect(await screen.findByText('Your registration for "English Speaking Club" was cancelled.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel registration for English Speaking Club" })).not.toBeInTheDocument());
  });

  it("leaves the waiting list", async () => {
    signInAs(STUDENT);
    renderWithProviders(<MyRegistrationsView />);
    await userEvent.click(await screen.findByRole("button", { name: "Leave waiting list of Volunteer Teaching Trip" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Leave waiting list" }));
    expect(await screen.findByText('You left the waiting list of "Volunteer Teaching Trip".')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("list", { name: REGISTRATION_CONTENT.myRegistrations.listLabel }).children).toHaveLength(3));
  });

  it("shows an empty state with a next step (A1) and a retryable error (A4)", async () => {
    signInAs(STUDENT);
    const listMyRegistrations = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce([]);
    renderWithProviders(<MyRegistrationsView service={failing({ listMyRegistrations })} />);
    expect(await screen.findByText(REGISTRATION_CONTENT.myRegistrations.errorTitle)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: REGISTRATION_CONTENT.retry }));
    expect(await screen.findByText(REGISTRATION_CONTENT.myRegistrations.emptyTitle)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: REGISTRATION_CONTENT.myRegistrations.emptyAction })).toHaveAttribute("href", "/student/activities");
  });
});

describe("ManagerRegistrationsView (UC-14)", () => {
  it("shows the first assigned activity, filters, and cancels with a reason", async () => {
    signInAs(MANAGER);
    renderWithProviders(<ManagerRegistrationsView />);
    const activity = await screen.findByRole("combobox", { name: "Activity" });
    await userEvent.selectOptions(activity, "ACT-M03");
    const table = await screen.findByRole("table", { name: REGISTRATION_CONTENT.manager.tableCaption });
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(5)); // header + 4

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Status" }), "waitlisted");
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(2));
    expect(within(table).getByText("Bùi Đức Trí")).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Status" }), "confirmed");
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(4));
    await userEvent.click(within(table).getByRole("button", { name: "Cancel registration of Hoàng Gia Bảo" }));
    const dialog = screen.getByRole("dialog", { name: "Cancel registration" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel registration" }));
    expect(within(dialog).getByText("Enter a reason for the cancellation")).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole("textbox", { name: /Reason/ }), "Student asked by email");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel registration" }));

    expect(await screen.findByText(/Hoàng Gia Bảo's registration was cancelled/)).toBeInTheDocument();
    expect(screen.getByText(/1 student\(s\) on the waiting list were confirmed/)).toBeInTheDocument();
    expect(readRegistrationDb().audit).toEqual([expect.objectContaining({ action: "registration.cancel", reason: "Student asked by email" })]);
  });

  it("shows an empty state when the manager has no activities", async () => {
    signInAs(MANAGER);
    renderWithProviders(<ManagerRegistrationsView service={failing({ listManagedActivities: async () => [] })} />);
    expect(await screen.findByText(REGISTRATION_CONTENT.manager.noActivitiesTitle)).toBeInTheDocument();
  });
});
