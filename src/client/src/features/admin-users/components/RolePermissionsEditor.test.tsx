import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { RolePermissionsEditor } from "@/features/admin-users/components/RolePermissionsEditor";
import { readDb, setMockFailures, updateDb } from "@/mocks/db/store";
import { setToken } from "@/libs/token-store";
import { expectNoA11yViolations, mockRouter, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

function setup(as = "admin@example.invalid") {
  signInAs(as);
  return renderWithProviders(<RolePermissionsEditor />, { route: "/admin/users" });
}

describe("RolePermissionsEditor (UC-29, FR-005)", () => {
  it("loading, then one card per role with its permissions checked", async () => {
    const { container } = setup();
    expect(screen.getByText("Loading permissions…")).toBeInTheDocument();
    const manager = await screen.findByRole("form", { name: "Permissions of Manager" });
    expect(within(manager).getByRole("checkbox", { name: /attendance\.record/ })).toBeChecked();
    expect(within(manager).getByRole("checkbox", { name: /reports\.view/ })).not.toBeChecked();
    await expectNoA11yViolations(container);
  });

  it("adds a permission after a reason and a confirmation, and it is saved with an audit entry", async () => {
    setup();
    const manager = await screen.findByRole("form", { name: "Permissions of Manager" });
    await userEvent.click(within(manager).getByRole("checkbox", { name: /reports\.view/ }));
    expect(within(manager).getByRole("status")).toHaveTextContent("Adds: reports.view.");
    await userEvent.type(within(manager).getByLabelText(/Reason for the change/), "Managers view reports");
    await userEvent.click(within(manager).getByRole("button", { name: "Review permission change" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Adds reports.view");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save permissions" }));
    expect(await screen.findByText(/Permissions of Manager saved/)).toBeInTheDocument();
    expect(readDb().rolePermissions["role-manager"]).toContain("reports.view");
    expect(readDb().audit?.at(-1)?.action).toBe("role.permissions.replace");
  });

  it("needs a reason: nothing is sent without it", async () => {
    setup();
    const manager = await screen.findByRole("form", { name: "Permissions of Manager" });
    await userEvent.click(within(manager).getByRole("checkbox", { name: /reports\.view/ }));
    await userEvent.click(within(manager).getByRole("button", { name: "Review permission change" }));
    expect(await within(manager).findByText("Enter the reason for this change")).toBeInTheDocument();
    expect(readDb().rolePermissions["role-manager"]).not.toContain("reports.view");
  });

  it("explains why an administration permission cannot be removed from the administrator role", async () => {
    setup();
    const admin = await screen.findByRole("form", { name: "Permissions of Administrator" });
    await userEvent.click(within(admin).getByRole("checkbox", { name: /users\.manage/ }));
    await userEvent.type(within(admin).getByLabelText(/Reason for the change/), "Trim");
    await userEvent.click(within(admin).getByRole("button", { name: "Review permission change" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save permissions" }));
    expect(await screen.findByText(/must keep these permissions: .*users\.manage/)).toBeInTheDocument();
    expect(readDb().rolePermissions["role-administrator"]).toContain("users.manage");
  });

  it("reports a change made by another administrator and loads the latest values on request", async () => {
    setup();
    const manager = await screen.findByRole("form", { name: "Permissions of Manager" });
    updateDb((db) => {
      db.rolePermissions["role-manager"] = [...db.rolePermissions["role-manager"], "score.adjust"];
      db.roleVersions = { ...db.roleVersions, "role-manager": 2 };
    });
    await userEvent.click(within(manager).getByRole("checkbox", { name: /reports\.view/ }));
    await userEvent.type(within(manager).getByLabelText(/Reason for the change/), "Late edit");
    await userEvent.click(within(manager).getByRole("button", { name: "Review permission change" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save permissions" }));
    expect(await screen.findByText("Changed by someone else")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Load the latest values" }));
    const reloaded = await screen.findByRole("form", { name: "Permissions of Manager" });
    expect(within(reloaded).getByRole("checkbox", { name: /score\.adjust/ })).toBeChecked();
  });

  it("error: shows the failure and retries", async () => {
    setMockFailures(["listPermissions"]);
    setup();
    expect(await screen.findByText("The permissions could not be loaded")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: /try again|retry/i }));
    expect(await screen.findByRole("form", { name: "Permissions of Manager" })).toBeInTheDocument();
  });

  it("403: a manager sees the forbidden state", async () => {
    setup("manager1@example.invalid");
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
  });

  it("401: an invalid session sends the user to sign in", async () => {
    signInAs("admin@example.invalid");
    setToken("not-a-valid-token");
    renderWithProviders(<RolePermissionsEditor />, { route: "/admin/users" });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });
});
