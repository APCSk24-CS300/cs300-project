import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ActivityList } from "@/features/manager-activities/components/ActivityList";
import { setToken } from "@/libs/token-store";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, setMockFailures, updateDb } from "@/mocks/db/store";
import { expectNoA11yViolations, mockRouter, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

function setup(as = "manager1@example.invalid") {
  signInAs(as);
  return renderWithProviders(<ActivityList />, { route: "/manager/activities" });
}

describe("ActivityList (UC-18)", () => {
  it("loading, then only the activities of the manager's organizations with status, seats and access", async () => {
    const { container } = setup();
    expect(screen.getByRole("table", { name: "Activities" })).toHaveAttribute("aria-busy", "true");
    expect(await screen.findByText("Open Day")).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Activities" });
    expect(within(table).queryByText("Other department event")).not.toBeInTheDocument();
    const row = within(table).getByText("Open Day").closest("tr")!;
    expect(within(row).getByText("3 / 3")).toBeInTheDocument();
    expect(within(row).getByText("You manage this")).toBeInTheDocument();
    expect(within(within(table).getByText("Finished event").closest("tr")!).getByText("View only")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "Open Day" })).toHaveAttribute("href", "/manager/activities/ACT-1");
    await expectNoA11yViolations(container);
  });

  it("clicking anywhere on a row opens the activity", async () => {
    setup();
    const row = (await screen.findByText("Open Day")).closest("tr")!;
    await userEvent.click(within(row).getByText("You manage this"));
    expect(mockRouter.push).toHaveBeenCalledWith("/manager/activities/ACT-1");
  });

  it("filters by status and by title, and says so when nothing matches", async () => {
    setup();
    await screen.findByText("Open Day");
    await userEvent.selectOptions(screen.getByLabelText("Status"), "draft");
    await waitFor(() => expect(screen.queryByText("Open Day")).not.toBeInTheDocument());
    expect(await screen.findByText("Draft workshop")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Search by title"), "nothing like this");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText("No activities match")).toBeInTheDocument();
  });

  it("the tick boxes show only what the manager can manage, or only what they created (D-105)", async () => {
    updateDb((db) => {
      ensureManager(db).activities.find((a) => a.activityId === "ACT-2")!.createdBy = "someone-else";
    });
    setup();
    await screen.findByText("Finished event");
    const manage = screen.getByRole("checkbox", { name: "Only activities I can manage" });
    const created = screen.getByRole("checkbox", { name: "Only activities I created" });
    await userEvent.click(manage);
    await waitFor(() => expect(screen.queryByText("Finished event")).not.toBeInTheDocument());
    expect(await screen.findByText("Research Skills Bootcamp")).toBeInTheDocument();
    await userEvent.click(created);
    await waitFor(() => expect(screen.queryByText("Research Skills Bootcamp")).not.toBeInTheDocument());
    expect(await screen.findByText("Open Day")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Status"), "completed");
    expect(await screen.findByText("No activities match")).toBeInTheDocument();
  });

  it("empty: a manager with no activities is offered the first one", async () => {
    updateDb((db) => {
      ensureManager(db).activities = [];
    });
    setup();
    expect(await screen.findByText("No activities yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create activity" })).toHaveAttribute("href", "/manager/activities/new");
  });

  it("error: a failed load shows the error with retry, then the list", async () => {
    setMockFailures(["listManagerActivities"]);
    setup();
    expect(await screen.findByText("The activities could not be loaded")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Open Day")).toBeInTheDocument();
  });

  it("403: a student sees the forbidden state", async () => {
    setup("student1@example.invalid");
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
    expect(readDb().users.length).toBeGreaterThan(0);
  });

  it("401: an invalid session sends the user to sign in", async () => {
    signInAs("manager1@example.invalid");
    setToken("not-a-valid-token");
    renderWithProviders(<ActivityList />, { route: "/manager/activities" });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });
});
