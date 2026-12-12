import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { RolePermissionsEditor } from "@/features/admin-users/components/RolePermissionsEditor";
import { server } from "@/mocks/node";
import { ownCodes } from "@/mocks/db/permissions";
import { readDb, setMockFailures, updateDb } from "@/mocks/db/store";
import { setToken } from "@/libs/token-store";
import { expectNoA11yViolations, mockRouter, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

function setup(as = "admin@example.invalid") {
  signInAs(as);
  return renderWithProviders(<RolePermissionsEditor />, { route: "/admin/users" });
}

describe("RolePermissionsEditor: role defaults (spec 008 FR-001, FR-003 to FR-005)", () => {
  it("loading, then one card per role: its default checked and only its allowed set offered", async () => {
    const { container } = setup();
    expect(screen.getByText("Loading permissions…")).toBeInTheDocument();
    const manager = await screen.findByRole("form", { name: "Permissions of Manager" });
    expect(within(manager).getByRole("checkbox", { name: /attendance\.record/ })).toBeChecked();
    expect(within(manager).queryByRole("checkbox", { name: /\(reports\.view\)/ })).not.toBeInTheDocument();
    expect(within(manager).getByText(/fixed, changed only by a database migration/)).toBeInTheDocument();
    const admin = screen.getByRole("form", { name: "Permissions of Administrator" });
    expect(within(admin).queryByRole("checkbox", { name: /administrators\.manage/ })).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  async function trimManagerDefault() {
    const manager = await screen.findByRole("form", { name: "Permissions of Manager" });
    await userEvent.click(within(manager).getByRole("checkbox", { name: /score\.adjust/ }));
    await userEvent.type(within(manager).getByLabelText(/Reason for the change/), "Fewer adjustments");
    await userEvent.click(within(manager).getByRole("button", { name: "Review permission change" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Removes score.adjust");
    expect(dialog).toHaveTextContent("Only accounts created afterwards");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save permissions" }));
    expect(await screen.findByText(/Permissions of Manager saved/)).toBeInTheDocument();
  }

  const managerCodes = () => {
    const db = readDb();
    return ownCodes(db, db.users.find((u) => u.id === "user-002")!);
  };

  async function openApply(label = "Manager") {
    const card = await screen.findByRole("form", { name: `Permissions of ${label}` });
    await userEvent.click(within(card).getByRole("button", { name: "Apply default to existing accounts" }));
    return screen.findByRole("dialog", { name: `Apply the ${label} default` });
  }

  it("saves a default with an audit entry, and existing accounts keep their permissions", async () => {
    setup();
    await trimManagerDefault();
    expect(readDb().rolePermissions["role-manager"]).not.toContain("score.adjust");
    expect(managerCodes()).toContain("score.adjust");
    expect(readDb().audit?.at(-1)?.action).toBe("role.permissions.replace");
  });

  it("apply: shows the accounts that would change, then changes exactly those, once", async () => {
    let posts = 0;
    server.events.on("request:start", ({ request }) => {
      if (request.method === "POST" && request.url.endsWith("/default-application")) posts += 1;
    });
    const { container } = setup();
    await trimManagerDefault();
    const dialog = await openApply();
    expect(await within(dialog).findByText("1 account will change.")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Trần Thị Bích");
    expect(dialog).toHaveTextContent("Removes: score.adjust");
    await expectNoA11yViolations(container);
    await userEvent.type(within(dialog).getByLabelText(/Reason for the change/), "Align");
    await userEvent.dblClick(within(dialog).getByRole("button", { name: "Apply to 1 account" }));
    expect(await screen.findByText(/The Manager default was applied to 1 account\./)).toBeInTheDocument();
    expect(posts).toBe(1);
    expect(managerCodes()).not.toContain("score.adjust");
    server.events.removeAllListeners();
  });

  it("apply, empty: no account would change", async () => {
    setup();
    expect(await within(await openApply()).findByText("No account would change.")).toBeInTheDocument();
  });

  it("apply, error: the failure can be retried", async () => {
    setMockFailures(["previewDefaultApplication"]);
    setup();
    const dialog = await openApply();
    expect(await within(dialog).findByText("The affected accounts could not be loaded.")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(within(dialog).getByRole("button", { name: "Retry" }));
    expect(await within(dialog).findByText("No account would change.")).toBeInTheDocument();
  });

  it("apply, 403: the administrator default needs the right to manage administrators", async () => {
    updateDb((db) => {
      (db.userPermissions ??= {})["user-003"] = ["users.manage", "roles.manage"];
    });
    setup();
    const dialog = await openApply("Administrator");
    expect(await within(dialog).findByText(/Only an administrator who can manage administrators may do this/)).toBeInTheDocument();
  });

  it("apply: a list that changed meanwhile is shown again and nothing is applied", async () => {
    setup();
    await trimManagerDefault();
    const dialog = await openApply();
    await within(dialog).findByText("1 account will change.");
    updateDb((db) => {
      db.users.push({ ...db.users.find((u) => u.id === "user-002")!, id: "user-901", email: "m2@example.invalid", fullName: "New Manager" });
      (db.userPermissions ??= {})["user-901"] = ["ai.chat"];
    });
    await userEvent.type(within(dialog).getByLabelText(/Reason for the change/), "Align");
    await userEvent.click(within(dialog).getByRole("button", { name: "Apply to 1 account" }));
    expect(await within(dialog).findByText("The list changed. Review it again before applying.")).toBeInTheDocument();
    expect(await within(dialog).findByText("2 accounts will change.")).toBeInTheDocument();
    expect(managerCodes()).toContain("score.adjust");
  });

  it("needs a reason: nothing is sent without it", async () => {
    setup();
    const manager = await screen.findByRole("form", { name: "Permissions of Manager" });
    await userEvent.click(within(manager).getByRole("checkbox", { name: /score\.adjust/ }));
    await userEvent.click(within(manager).getByRole("button", { name: "Review permission change" }));
    expect(await within(manager).findByText("Enter the reason for this change")).toBeInTheDocument();
    expect(readDb().rolePermissions["role-manager"]).toContain("score.adjust");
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
      db.rolePermissions["role-manager"] = db.rolePermissions["role-manager"].filter((c) => c !== "attendance.record");
      db.roleVersions = { ...db.roleVersions, "role-manager": 2 };
    });
    await userEvent.click(within(manager).getByRole("checkbox", { name: /score\.adjust/ }));
    await userEvent.type(within(manager).getByLabelText(/Reason for the change/), "Late edit");
    await userEvent.click(within(manager).getByRole("button", { name: "Review permission change" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save permissions" }));
    expect(await screen.findByText("Changed by someone else")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Load the latest values" }));
    const reloaded = await screen.findByRole("form", { name: "Permissions of Manager" });
    expect(within(reloaded).getByRole("checkbox", { name: /attendance\.record/ })).not.toBeChecked();
  });

  it("error: shows the failure and retries", async () => {
    setMockFailures(["listRoles"]);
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
