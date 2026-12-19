import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AuditLogView } from "@/features/admin-audit/components/AuditLogView";
import { pushAudit } from "@/mocks/db/admin";
import { setMockFailures, updateDb } from "@/mocks/db/store";
import { setToken } from "@/libs/token-store";
import { expectNoA11yViolations, mockRouter, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

function setup(as = "admin@example.invalid") {
  signInAs(as);
  return renderWithProviders(<AuditLogView />, { route: "/admin/audit-logs" });
}

function seedEntries(count: number) {
  updateDb((db) => {
    for (let i = 0; i < count; i += 1) {
      pushAudit(db, {
        actorId: "user-003",
        action: i % 2 === 0 ? "user.update" : "user.role.update",
        entityType: "User",
        entityId: `user-00${(i % 3) + 1}`,
        reason: `Reason ${i + 1}`,
        before: { n: i },
        after: { n: i + 1 },
      });
    }
  });
}

describe("AuditLogView (UC-29, UC-30)", () => {
  it("loading: shows a busy table first", async () => {
    setup();
    expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");
    await screen.findByText("No changes recorded yet");
  });

  it("empty: no entries yet", async () => {
    const { container } = setup();
    expect(await screen.findByText("No changes recorded yet")).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("lists entries newest first with who, what, when, why and before and after", async () => {
    seedEntries(3);
    const { container } = setup();
    expect(await screen.findByText("Reason 3")).toBeInTheDocument();
    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(rows[1]).toHaveTextContent("Reason 3");
    expect(rows[1]).toHaveTextContent("user.update");
    expect(rows[1]).toHaveTextContent('{"n":2} → {"n":3}');
    await expectNoA11yViolations(container);
  });

  it("a long change is cut with … and 'More…' opens a dialog with everything; a short one has no button", async () => {
    updateDb((db) => {
      pushAudit(db, { actorId: "user-003", action: "user.update", entityType: "User", entityId: "user-001", reason: "Short", before: { n: 1 }, after: { n: 2 } });
      pushAudit(db, { actorId: "user-003", action: "role.permissions.replace", entityType: "Role", entityId: "role-manager", reason: "Long one", before: { permissions: ["activity.manage"] }, after: { permissions: ["activity.manage", "activity.reports.view", "criteria.manage", "reports.view"], note: "the very last value" } });
    });
    const { container } = setup();
    const longRow = (await screen.findByText("Long one")).closest("tr")!;
    expect(longRow).toHaveTextContent("…");
    expect(longRow).not.toHaveTextContent("the very last value");
    expect(within(screen.getByText("Short").closest("tr")!).queryByRole("button", { name: /More/ })).not.toBeInTheDocument();
    await userEvent.click(within(longRow).getByRole("button", { name: /More… about role\.permissions\.replace/ }));
    const dialog = await screen.findByRole("dialog", { name: "Change details" });
    expect(within(dialog).getByLabelText("After values")).toHaveTextContent("the very last value");
    expect(within(dialog).getByLabelText("Before values")).toHaveTextContent("activity.manage");
    expect(within(dialog).getByText("Long one")).toBeInTheDocument();
    await expectNoA11yViolations(container);
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("filters by action and shows 'No entries match' with a way back", async () => {
    seedEntries(2);
    setup();
    await screen.findByText("Reason 2");
    await userEvent.type(screen.getByLabelText("Action"), "role.permissions.replace");
    await userEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(await screen.findByText("No entries match")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("Reason 2")).toBeInTheDocument();
  });

  it("an end date before the start date is explained and nothing is requested", async () => {
    seedEntries(1);
    setup();
    await screen.findByText("Reason 1");
    await userEvent.type(screen.getByLabelText("From"), "2026-12-02");
    await userEvent.type(screen.getByLabelText("To"), "2026-12-01");
    expect(await screen.findByText("The end date must not be before the start date")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply filters" })).toBeDisabled();
  });

  it("error: shows the failure and retries", async () => {
    setMockFailures(["listAuditLogs"]);
    setup();
    expect(await screen.findByText("The audit trail could not be loaded")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: /try again|retry/i }));
    expect(await screen.findByText("No changes recorded yet")).toBeInTheDocument();
  });

  it("403: a manager sees the forbidden state", async () => {
    setup("manager1@example.invalid");
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
  });

  it("401: an invalid session sends the user to sign in", async () => {
    signInAs("admin@example.invalid");
    setToken("not-a-valid-token");
    renderWithProviders(<AuditLogView />, { route: "/admin/audit-logs" });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });
});
