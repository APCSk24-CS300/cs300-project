import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ActivityDetailView } from "@/features/manager-activities/components/ActivityDetailView";
import { HistoryTab } from "@/features/manager-activities/components/HistoryTab";
import { setToken } from "@/libs/token-store";
import { recordChange } from "@/mocks/db/activity-history";
import { ensureManager } from "@/mocks/db/manager-activities";
import { setMockFailures, updateDb } from "@/mocks/db/store";
import type { MockDb } from "@/mocks/db/types";
import { expectNoA11yViolations, mockRouter, renderWithProviders, screen, signInAs, waitFor } from "../../../../tests/test-utils";

// manager1 (user-002) is a faculty member of organization 1; organization 3 is a club below it.
const CLUB = "ACT-CLUB";

function club(db: MockDb) {
  const m = ensureManager(db);
  const source = m.activities.find((a) => a.activityId === "ACT-1")!;
  m.activities.push({ ...structuredClone(source), activityId: CLUB, organizationId: "3", title: "Chess night" });
  return m;
}

function history(activityId = CLUB, as = "manager1@example.invalid") {
  signInAs(as);
  return renderWithProviders(<HistoryTab activityId={activityId} />, { route: `/manager/activities/${activityId}` });
}

const edit = (db: MockDb, actorId: string, activityId: string, before: string, after: string) =>
  recordChange(db, { actorId, activityId, action: "activity.update", reason: "Activity edited", before: { title: before }, after: { title: after } });

describe("HistoryTab (spec 007 FR-057, FR-058)", () => {
  it("empty: says that nothing was recorded; no axe violations", async () => {
    updateDb((db) => {
      club(db);
    });
    const { container } = history();
    expect(await screen.findByText("No changes recorded")).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("a faculty change of a club activity shows who, the organization, the values before and after, and the badge; no axe violations", async () => {
    updateDb((db) => {
      club(db);
      edit(db, "user-002", CLUB, "Chess night", "Chess evening");
    });
    const { container } = history();
    expect(await screen.findByRole("heading", { name: "Activity edited" })).toBeInTheDocument();
    expect(screen.getByText("Edited by Faculty of IT")).toBeInTheDocument();
    expect(screen.getByText("Title")).toBeInTheDocument();
    expect(screen.getByText("Chess night")).toBeInTheDocument();
    expect(screen.getByText("Chess evening")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Changes, newest first" })).toHaveTextContent("Faculty of IT");
    await expectNoA11yViolations(container);
  });

  it("a change in the activity's own organization has no badge", async () => {
    updateDb((db) => {
      ensureManager(db);
      edit(db, "user-002", "ACT-1", "Open Day", "Open Day 2027");
    });
    history("ACT-1");
    expect(await screen.findByText("Open Day 2027")).toBeInTheDocument();
    expect(screen.queryByText(/^Edited by/)).not.toBeInTheDocument();
  });

  it("an office change is badged with the office, and an old row without an organization still reads", async () => {
    updateDb((db) => {
      const m = club(db);
      m.members = m.members.filter((x) => x.userId !== "user-002");
      m.members.push({ membershipId: "m-office", userId: "user-002", organizationId: "4", scopeLevel: "office", responsibility: "Office", startsAt: "2026-09-01T00:00:00.000Z", endsAt: null });
      edit(db, "user-002", CLUB, "Chess night", "Office edit");
      db.audit!.push({ ...db.audit!.at(-1)!, id: "999", occurredAt: "2026-11-01T00:00:00.000Z", beforeValues: { title: "Old" }, afterValues: { title: "Older", actorScope: "office-override" } });
    });
    history();
    expect(await screen.findByText("Edited by Student Affairs Office")).toBeInTheDocument();
    expect(screen.getByText("Edited by the Student Affairs Office")).toBeInTheDocument();
    expect(screen.getByText(/Organization not recorded/)).toBeInTheDocument();
  });

  it("pages through a long history", async () => {
    updateDb((db) => {
      ensureManager(db);
      for (let i = 1; i <= 12; i += 1) edit(db, "user-002", "ACT-1", `Title ${i - 1}`, `Title ${i}`);
    });
    history("ACT-1");
    expect(await screen.findByText("Page 1 of 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /next/i }));
    expect(await screen.findByText("Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByText("Title 0")).toBeInTheDocument();
  });

  it("not found: an activity outside the manager's scope", async () => {
    history("ACT-OTHER");
    expect(await screen.findByText("Activity not found")).toBeInTheDocument();
  });

  it("error: a failed load shows the error with retry", async () => {
    setMockFailures(["listManagerHistory"]);
    history("ACT-1");
    expect(await screen.findByText("The history could not be loaded")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No changes recorded")).toBeInTheDocument();
  });

  it("403: a student sees the forbidden state", async () => {
    history("ACT-1", "student1@example.invalid");
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
  });

  it("401: an invalid session sends the user to sign in", async () => {
    signInAs("manager1@example.invalid");
    setToken("not-a-valid-token");
    renderWithProviders(<HistoryTab activityId="ACT-1" />, { route: "/manager/activities/ACT-1" });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });
});

describe("History on the activity page", () => {
  it("the History tab opens from the activity page and lists the change", async () => {
    updateDb((db) => {
      ensureManager(db);
      edit(db, "user-002", "ACT-1", "Open", "Open Day");
    });
    signInAs("manager1@example.invalid");
    renderWithProviders(<ActivityDetailView activityId="ACT-1" />, { route: "/manager/activities/ACT-1" });
    await screen.findByDisplayValue("Open Day");
    await userEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(await screen.findByRole("heading", { name: "Activity edited" })).toBeInTheDocument();
  });
});
