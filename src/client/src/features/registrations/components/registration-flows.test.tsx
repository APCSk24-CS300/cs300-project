import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { ActivityRegistrationView } from "@/features/registrations/components/ActivityRegistrationView";
import { ManagerRegistrationsView } from "@/features/registrations/components/ManagerRegistrationsView";
import { MyRegistrationsView } from "@/features/registrations/components/MyRegistrationsView";
import { OpenActivitiesView } from "@/features/registrations/components/OpenActivitiesView";
import { REGISTRATION_CONTENT } from "@/features/registrations/config/content";
import { RealRegistrationService, type RegistrationService } from "@/features/registrations/services/registration.service";
import { readRegistrationDb, resetRegistrationDb, updateRegistrationDb } from "@/mocks/db/registration-store";
import { server } from "@/mocks/node";
import { apiUrl } from "@/mocks/utils/shape";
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
  /** The desktop registration card (the phone bar repeats its action; both share one hook). */
  const card = () => screen.findByRole("region", { name: "Registration" });
  const disabled = (element: HTMLElement) => expect(element).toHaveAttribute("aria-disabled", "true");

  it("registers in three steps: open, Register now, confirm (SC-001)", async () => {
    signInAs(STUDENT);
    renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
    await userEvent.click(within(await card()).getByRole("button", { name: "Register now" }));
    const dialog = screen.getByRole("dialog", { name: "Confirm registration" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Register" }));

    expect(await screen.findByText("Registration confirmed.")).toBeInTheDocument();
    await waitFor(async () => expect(within(await card()).getByText(/Your registration:/)).toHaveTextContent("Confirmed"));
    expect(within(await card()).getByRole("link", { name: "View my registration" })).toHaveAttribute("href", "/student/registrations");
    expect(within(await card()).queryByRole("button", { name: "Register now" })).not.toBeInTheDocument();
    expect(readRegistrationDb().registrations.filter((r) => r.activityId === "ACT-M01" && r.userId === "user-001")).toHaveLength(1);
  });

  it("dismissing the confirmation creates nothing (A1)", async () => {
    signInAs(STUDENT);
    renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
    await userEvent.click(within(await card()).getByRole("button", { name: "Register now" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(readRegistrationDb().registrations.some((r) => r.activityId === "ACT-M01" && r.userId === "user-001")).toBe(false);
  });

  it("requires a session, warns below the minimum, and registers the chosen sessions (A11, A12)", async () => {
    signInAs(STUDENT);
    renderWithProviders(<ActivityRegistrationView activityId="ACT-M02" />);
    const register = within(await card()).getByRole("button", { name: "Register now" });
    disabled(register);
    expect(screen.getByText(/Attend at least 2 for training-score credit\. Choose at least one session/)).toBeInTheDocument();
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(3);
    expect(boxes[2]).toBeDisabled(); // full session (A14)
    await userEvent.click(boxes[0]!);
    expect(screen.getByText(/You selected 1 of the 2 sessions/)).toBeInTheDocument();
    expect(register).not.toHaveAttribute("aria-disabled");
    await userEvent.click(register);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Register" }));
    expect(await screen.findByText(/Registration confirmed\. .*needed for training-score credit/)).toBeInTheDocument();
    const saved = readRegistrationDb().registrations.find((r) => r.activityId === "ACT-M02" && r.userId === "user-001")!;
    expect(saved.sessionIds).toEqual(["201"]);
  });

  it("warns about a schedule conflict and registers when the student continues (A6)", async () => {
    signInAs(STUDENT);
    renderWithProviders(<ActivityRegistrationView activityId="ACT-M06" />);
    await userEvent.click(within(await card()).getByRole("button", { name: "Register now" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Register" }));
    expect(await screen.findByText("Schedule conflict")).toBeInTheDocument();
    expect(screen.getByText(/Overlaps with "English Speaking Club"/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Register anyway" }));
    // The outcome repeats the server's conflict warning after the confirmation.
    expect(await screen.findByText(/^Registration confirmed\. This overlaps with English Speaking Club/)).toBeInTheDocument();
  });

  it("offers the waiting list when full and shows the position (UC-13)", async () => {
    signInAs(STUDENT);
    renderWithProviders(<ActivityRegistrationView activityId="ACT-M03" />);
    const panel = await card();
    expect(within(panel).getByText("Full")).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("button", { name: "Join waiting list" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "Join the waiting list?" })).getByRole("button", { name: "Join waiting list" }));
    expect(await screen.findByText("You are number 2 on the waiting list.")).toBeInTheDocument();
  });

  it("explains ineligibility, upcoming and unknown activities (A2, A3)", async () => {
    signInAs(STUDENT);
    const { unmount } = renderWithProviders(<ActivityRegistrationView activityId="ACT-M04" />);
    expect(await screen.findByText("You can't register for this activity")).toBeInTheDocument();
    expect(screen.getByText(/Open to students of the Mathematics field only/)).toBeInTheDocument();
    disabled(within(await card()).getByRole("button", { name: "Not eligible" }));
    expect(screen.queryByRole("button", { name: "Register now" })).not.toBeInTheDocument();
    unmount();

    const second = renderWithProviders(<ActivityRegistrationView activityId="ACT-M05" />);
    disabled(within(await card()).getByRole("button", { name: /^Registration opens / }));
    second.unmount();

    renderWithProviders(<ActivityRegistrationView activityId="NOPE" />);
    expect(await screen.findByText(REGISTRATION_CONTENT.detail.notFoundTitle)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to activities" })).toHaveAttribute("href", "/student/activities");
  });

  it("shows public activity detail anonymously and the unavailable fallback when requested", async () => {
    updateRegistrationDb(db => { db.activities.find(activity => activity.id === "ACT-M01")!.waitlistEnabled = true; });
    const first = renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
    expect(await screen.findByText("Community Service")).toBeInTheDocument();
    expect(screen.getByText("Enabled when full")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Files" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Registration" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Follow/ })).not.toBeInTheDocument();
    first.unmount();

    renderWithProviders(<ActivityRegistrationView activityId="NOPE" unavailableFallback />);
    expect(await screen.findByText("Activity information is unavailable.")).toBeInTheDocument();
  });

  it("renders what the manager wrote: headings in order, lists, a safe link and the image placeholder; one h1", async () => {
    signInAs(STUDENT);
    const { container } = renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
    expect(await screen.findByRole("heading", { level: 1, name: "Green Campus Cleanup" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 3, name: "What we will do" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 4, name: "Bring with you" })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "university website" });
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getByText("Arrive 15 minutes early to sign in.").closest("[data-color]")).toHaveAttribute("data-color", "red");
    // Short in the test DOM (nothing is measured), so nothing is cut and no "Show full description" button appears.
    expect(screen.queryByRole("button", { name: "Show full description" })).not.toBeInTheDocument();
    // Extra information starts collapsed, as an accessible disclosure.
    expect(screen.getByRole("button", { name: "Extra information" })).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(screen.getByRole("button", { name: "Extra information" }));
    expect(screen.getByRole("button", { name: "Extra information" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Open in Maps" })).toHaveAttribute("href", expect.stringContaining(encodeURIComponent("Linh Trung campus, Room A12")));
    await expectNoA11yViolations(container);
  });

  it("lists the files of the activity, downloads one by its name and reports a failed download", async () => {
    signInAs(STUDENT);
    const real = new RealRegistrationService();
    const service = failing({ getActivity: async (id) => ({ ...(await real.getActivity(id)), files: [{ attachmentId: "800", fileName: "rules.pdf", sizeBytes: 2048 }] }) });
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:rules");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const saved: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
    server.use(http.get(apiUrl("/activities/:activityId/attachments/:attachmentId"), () => new HttpResponse(new Uint8Array([1]), { headers: { "Content-Type": "application/pdf" } })));
    renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" service={service} />);
    const button = await screen.findByRole("button", { name: "Download rules.pdf" });
    await userEvent.click(button);
    await waitFor(() => expect(saved).toEqual(["rules.pdf"]));
    server.use(http.get(apiUrl("/activities/:activityId/attachments/:attachmentId"), () => HttpResponse.json({ success: false, code: "NOT_FOUND", message: "No", errors: [] }, { status: 404 })));
    await userEvent.click(button);
    expect(await screen.findByText("Could not download the file. Please try again.")).toBeInTheDocument();
    create.mockRestore();
    revoke.mockRestore();
    click.mockRestore();
  });

  it("shows pending approval, no seat limit, no schedule, few places and a cancelled activity from the detail response", async () => {
    signInAs(STUDENT);
    const pending = renderWithProviders(<ActivityRegistrationView activityId="ACT-M11" />);
    expect(within(await card()).getByRole("link", { name: "View my registration" })).toBeInTheDocument();
    expect(screen.getAllByText("Pending approval").length).toBeGreaterThan(0);
    pending.unmount();

    const unlimited = renderWithProviders(<ActivityRegistrationView activityId="ACT-M12" />);
    expect(within(await card()).getByText("No seat limit")).toBeInTheDocument();
    expect(within(await card()).getByRole("button", { name: "Register now" })).not.toHaveAttribute("aria-disabled");
    unlimited.unmount();

    const unscheduled = renderWithProviders(<ActivityRegistrationView activityId="ACT-M13" />);
    expect(await screen.findByText("Date to be announced")).toBeInTheDocument();
    expect(screen.getByText("The schedule has not been announced yet.")).toBeInTheDocument();
    unscheduled.unmount();

    const few = renderWithProviders(<ActivityRegistrationView activityId="ACT-M15" />);
    expect(within(await card()).getByText("Only 1 of 6 places left")).toBeInTheDocument();
    expect(screen.getAllByText("Only 1 place left").length).toBeGreaterThan(0);
    few.unmount();

    renderWithProviders(<ActivityRegistrationView activityId="ACT-M14" />);
    expect(await screen.findByText("Cancelled")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Registration" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Registration actions" })).not.toBeInTheDocument();
  });

  it("gives the phone bar the same action as the card", async () => {
    signInAs(STUDENT);
    renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
    const bar = await screen.findByRole("region", { name: "Registration actions" });
    await userEvent.click(within(bar).getByRole("button", { name: "Register now" }));
    expect(screen.getByRole("dialog", { name: "Confirm registration" })).toBeInTheDocument();
  });
});

describe("MyRegistrationsView (UC-11, UC-12, UC-13 A7)", () => {
  it("lists registrations with status, cancels after confirmation and refreshes", async () => {
    signInAs(STUDENT);
    const { container } = renderWithProviders(<MyRegistrationsView />);
    const list = await screen.findByRole("list", { name: REGISTRATION_CONTENT.myRegistrations.listLabel });
    expect(list.children).toHaveLength(5);
    expect(within(list).getByText(/The cancellation period ended/)).toBeInTheDocument();
    await expectNoA11yViolations(container);

    await userEvent.click(screen.getByRole("button", { name: "Cancel registration for English Speaking Club" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel registration" }));
    expect(await screen.findByText('Your registration for "English Speaking Club" was cancelled.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel registration for English Speaking Club" })).not.toBeInTheDocument());
  });

  it("keeping the registration in the confirmation dialog changes nothing (UC-11 A1)", async () => {
    signInAs(STUDENT);
    renderWithProviders(<MyRegistrationsView />);
    const before = readRegistrationDb().registrations.map((r) => [r.id, r.status]);
    await userEvent.click(await screen.findByRole("button", { name: "Cancel registration for English Speaking Club" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(readRegistrationDb().registrations.map((r) => [r.id, r.status])).toEqual(before);
    expect(screen.getByRole("button", { name: "Cancel registration for English Speaking Club" })).toBeInTheDocument();
  });

  it("leaves the waiting list", async () => {
    signInAs(STUDENT);
    renderWithProviders(<MyRegistrationsView />);
    await userEvent.click(await screen.findByRole("button", { name: "Leave waiting list of Volunteer Teaching Trip" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Leave waiting list" }));
    expect(await screen.findByText('You left the waiting list of "Volunteer Teaching Trip".')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("list", { name: REGISTRATION_CONTENT.myRegistrations.listLabel }).children).toHaveLength(4));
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
  it("hides confirmed cancellation at first start while keeping the waitlist action", async () => {
    signInAs(MANAGER);
    updateRegistrationDb(db => {
      const activity = db.activities.find(row => row.id === "ACT-M03")!;
      activity.sessions[0]!.startsAt = new Date(Date.now() - 1000).toISOString();
    });
    renderWithProviders(<ManagerRegistrationsView />);
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Activity" }), "ACT-M03");
    const table = await screen.findByRole("table", { name: REGISTRATION_CONTENT.manager.tableCaption });
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(5));
    expect(within(table).queryByRole("button", { name: /Cancel registration of/ })).toBeNull();
    expect(within(table).getByRole("button", { name: /Remove/ })).toBeEnabled();
  });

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

  it("shows a retryable error when the assigned activities cannot load (SC-005)", async () => {
    signInAs(MANAGER);
    const listManagedActivities = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce([]);
    renderWithProviders(<ManagerRegistrationsView service={failing({ listManagedActivities })} />);
    expect(await screen.findByText(REGISTRATION_CONTENT.manager.errorTitle)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: REGISTRATION_CONTENT.retry }));
    expect(await screen.findByText(REGISTRATION_CONTENT.manager.noActivitiesTitle)).toBeInTheDocument();
    expect(listManagedActivities).toHaveBeenCalledTimes(2);
  });

  it("shows an empty state when the manager has no activities", async () => {
    signInAs(MANAGER);
    renderWithProviders(<ManagerRegistrationsView service={failing({ listManagedActivities: async () => [] })} />);
    expect(await screen.findByText(REGISTRATION_CONTENT.manager.noActivitiesTitle)).toBeInTheDocument();
  });
});
