import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ActivityList } from "@/features/manager-activities/components/ActivityList";
import { CreateActivityView } from "@/features/manager-activities/components/CreateActivityView";
import { ScopeSummary } from "@/features/manager-activities/components/ScopeSummary";
import { ensureManager } from "@/mocks/db/manager-activities";
import { setMockFailures, updateDb } from "@/mocks/db/store";
import { expectNoA11yViolations, renderWithProviders, screen, signInAs, waitFor } from "../../../../tests/test-utils";

/** Adds a club manager, a faculty manager and an office manager next to the seeded faculty manager (user-002). */
function addManagers() {
  updateDb((db) => {
    const manager1 = db.users.find((u) => u.email === "manager1@example.invalid")!;
    const m = ensureManager(db);
    for (const [id, org, level] of [["user-mc", "2", "club"], ["user-mo", "4", "office"]] as const) {
      db.users.push({ ...manager1, id, email: `${id}@example.invalid` });
      m.members.push({ userId: id, organizationId: org, scopeLevel: level });
    }
  });
}

function setup(as: string) {
  signInAs(as);
  return renderWithProviders(<ScopeSummary />, { route: "/manager/activities" });
}

describe("ScopeSummary (D-053, D-081)", () => {
  it("a faculty manager sees the faculty and how many clubs it includes", async () => {
    const { container } = setup("manager1@example.invalid");
    expect(await screen.findByTestId("scope-summary")).toHaveTextContent("Managing: Faculty of IT (includes 0 clubs)");
    await expectNoA11yViolations(container);
  });

  it("a club manager sees the club, an office manager every organization", async () => {
    addManagers();
    const club = setup("user-mc@example.invalid");
    expect(await screen.findByTestId("scope-summary")).toHaveTextContent("Managing: Chess club (1 club)");
    club.unmount();
    setup("user-mo@example.invalid");
    expect(await screen.findByTestId("scope-summary")).toHaveTextContent("Managing: all organizations");
  });

  it("the line follows the memberships the next time it is read (an ended membership leaves no scope)", async () => {
    updateDb((db) => {
      ensureManager(db).members.forEach((m) => (m.endsAt = "2026-11-01T00:00:00.000Z"));
    });
    setup("manager1@example.invalid");
    expect(await screen.findByTestId("scope-summary")).toHaveTextContent("Managing: no organizations");
  });

  it("a failed read says so and offers a retry; it never shows a line it did not get", async () => {
    setMockFailures(["listManagerActivities"]);
    setup("manager1@example.invalid");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Your scope could not be loaded");
    expect(screen.queryByTestId("scope-summary")).not.toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByTestId("scope-summary")).toBeInTheDocument();
  });

  it("is shown above the activity list", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<ActivityList />, { route: "/manager/activities" });
    expect(await screen.findByTestId("scope-summary")).toHaveTextContent("Managing: Faculty of IT");
    expect(await screen.findByText("Open Day")).toBeInTheDocument();
  });

  it("the owning-organization select of the create form lists exactly the scope, by name and kind", async () => {
    addManagers();
    signInAs("user-mo@example.invalid");
    renderWithProviders(<CreateActivityView />, { route: "/manager/activities/new" });
    const select = await screen.findByLabelText(/^Organization/);
    const options = Array.from(select.querySelectorAll("option")).map((o) => o.textContent);
    expect(options).toEqual(["Choose", "Chess club (club)", "Faculty of IT (faculty)", "Student Affairs Office (office)"]);
  });

  it("a faculty manager is offered the faculty only (its inactive club is not offered)", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<CreateActivityView />, { route: "/manager/activities/new" });
    const select = await screen.findByLabelText(/^Organization/);
    // the only organization is chosen by an effect, just after the select appears
    await waitFor(() => expect(select).toHaveValue("1"));
    expect(Array.from(select.querySelectorAll("option")).map((o) => o.textContent)).toEqual(["Choose", "Faculty of IT (faculty)"]);
  });
});
