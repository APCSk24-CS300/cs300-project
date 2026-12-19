import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { AccountDetailsView } from "@/features/admin-users/components/AccountDetailsView";
import { server } from "@/mocks/node";
import { ownCodes } from "@/mocks/db/permissions";
import { readDb, setMockFailures, updateDb } from "@/mocks/db/store";
import { setToken } from "@/libs/token-store";
import { expectNoA11yViolations, mockRouter, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

const STUDENT = "user-001";
const OTHER_STUDENT = "user-006";
const ADMIN = "user-003";
const SECOND_ADMIN = "user-900";

const codesOf = (id: string) => {
  const db = readDb();
  return ownCodes(db, db.users.find((u) => u.id === id)!);
};

function addAdministrator(codes?: string[]) {
  updateDb((db) => {
    db.users.push({ ...db.users.find((u) => u.id === ADMIN)!, id: SECOND_ADMIN, email: "admin2@example.invalid", fullName: "Second Admin" });
    if (codes) (db.userPermissions ??= {})[SECOND_ADMIN] = codes;
  });
}

function setup(userId: string) {
  signInAs("admin@example.invalid");
  return renderWithProviders(<AccountDetailsView userId={userId} />, { route: `/admin/users/${userId}` });
}

const permissionsForm = () => screen.findByRole("form", { name: "Account permissions" });

async function removeAndReview(code: RegExp) {
  const form = await permissionsForm();
  await userEvent.click(within(form).getByRole("checkbox", { name: code }));
  await userEvent.type(within(form).getByLabelText(/Reason for the change/), "Least privilege");
  await userEvent.click(within(form).getByRole("button", { name: "Review permissions" }));
  return screen.findByRole("dialog");
}

const save = async (code: RegExp) => userEvent.click(within(await removeAndReview(code)).getByRole("button", { name: "Save permissions" }));

afterEach(() => server.events.removeAllListeners());

describe("Account permissions (spec 008 FR-010, FR-013, FR-019, FR-020)", () => {
  it("offers only what the role can hold, with the account's set checked", async () => {
    const { container } = setup(STUDENT);
    const form = await permissionsForm();
    expect(within(form).getByRole("checkbox", { name: /ai\.chat\)/ })).toBeChecked();
    expect(within(form).getAllByRole("checkbox")).toHaveLength(7);
    expect(within(form).getByRole("checkbox", { name: /participation\.read_own/ })).toBeChecked();
    expect(within(form).getByRole("checkbox", { name: /score\.read_own/ })).toBeChecked();
    expect(within(form).queryByRole("checkbox", { name: /ai\.usage\.read/ })).not.toBeInTheDocument();
    expect(within(form).queryByRole("checkbox", { name: /users\.manage/ })).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("changes only this account, after a reason and a confirmation, with one audit entry", async () => {
    setup(STUDENT);
    const other = codesOf(OTHER_STUDENT);
    await save(/ai\.chat\)/);
    expect(await screen.findByText(/Permissions saved/)).toBeInTheDocument();
    expect(codesOf(STUDENT)).not.toContain("ai.chat");
    expect(codesOf(OTHER_STUDENT)).toEqual(other);
    expect(readDb().audit?.filter((a) => a.action === "user.permissions.replace")).toHaveLength(1);
    expect(within(await permissionsForm()).getByRole("checkbox", { name: /ai\.chat\)/ })).not.toBeChecked();
  });

  it("sends one request for a repeated confirmation and shows the pending state", async () => {
    let puts = 0;
    server.events.on("request:start", ({ request }) => {
      if (request.method === "PUT" && request.url.endsWith("/permissions")) puts += 1;
    });
    setup(STUDENT);
    const dialog = await removeAndReview(/ai\.chat\)/);
    await userEvent.dblClick(within(dialog).getByRole("button", { name: "Save permissions" }));
    expect(await screen.findByText(/Permissions saved/)).toBeInTheDocument();
    expect(puts).toBe(1);
  });

  it("empty: an account without permissions says so", async () => {
    updateDb((db) => {
      (db.userPermissions ??= {})[STUDENT] = [];
    });
    setup(STUDENT);
    expect(await screen.findByText("This account has no permissions.")).toBeInTheDocument();
  });

  it("your own account is read-only, with the reason", async () => {
    const { container } = setup(ADMIN);
    expect(await screen.findByText(/You cannot change your own permissions/)).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Account permissions" })).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("another administrator is read-only without the right to manage administrators", async () => {
    addAdministrator();
    updateDb((db) => {
      (db.userPermissions ??= {})[ADMIN] = ["users.manage", "roles.manage", "audit.read"];
    });
    setup(SECOND_ADMIN);
    expect(await screen.findByText(/Only an administrator who can manage administrators may change this account/)).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Account permissions" })).not.toBeInTheDocument();
  });

  it("refuses to take a protected permission from its last holder and explains it", async () => {
    addAdministrator(["audit.read"]);
    updateDb((db) => {
      (db.userPermissions ??= {})[ADMIN] = ["administrators.manage", "users.manage", "roles.manage", "criteria.manage", "reports.view"];
    });
    setup(SECOND_ADMIN);
    await save(/audit\.read/);
    expect(await screen.findByText(/No active administrator would hold: audit\.read/)).toBeInTheDocument();
    expect(codesOf(SECOND_ADMIN)).toEqual(["audit.read"]);
  });

  it("error: shows the failure and retries", async () => {
    setMockFailures(["getAccountPermissions"]);
    setup(STUDENT);
    expect(await screen.findByText(/The permissions of this account could not be loaded/)).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await permissionsForm()).toBeInTheDocument();
  });

  it("403: a right lost since the page loaded is reported and nothing is saved", async () => {
    setup(STUDENT);
    const dialog = await removeAndReview(/ai\.chat\)/);
    updateDb((db) => {
      (db.userPermissions ??= {})[ADMIN] = ["users.manage"];
    });
    await userEvent.click(within(dialog).getByRole("button", { name: "Save permissions" }));
    expect(await screen.findByText("You don't have permission to do this.")).toBeInTheDocument();
    expect(codesOf(STUDENT)).toContain("ai.chat");
  });

  it("401: an expired session sends the user to sign in", async () => {
    setup(STUDENT);
    const dialog = await removeAndReview(/ai\.chat\)/);
    setToken("not-a-valid-token");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save permissions" }));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });

  it("reports a change made by another administrator and loads the latest set on request", async () => {
    setup(STUDENT);
    const dialog = await removeAndReview(/ai\.chat\)/);
    updateDb((db) => {
      db.users.find((u) => u.id === STUDENT)!.version += 1;
      (db.userPermissions ??= {})[STUDENT] = ["ai.chat"];
    });
    await userEvent.click(within(dialog).getByRole("button", { name: "Save permissions" }));
    expect(await screen.findByText("Changed by someone else")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Load the latest values" }));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /registration\.create/ })).not.toBeChecked());
  });

  it("role change: the default of the new role is pre-filled, and the saved set is the reviewed one (SC-003)", async () => {
    setup("user-002");
    const form = await screen.findByRole("form", { name: "Change role" });
    await userEvent.selectOptions(within(form).getByLabelText(/^Role/), "administrator");
    const usage = await within(form).findByRole("checkbox", { name: /ai\.usage\.read/ });
    await waitFor(() => expect(usage).toBeChecked());
    expect(within(form).getByRole("checkbox", { name: /administrators\.manage/ })).not.toBeChecked();
    await userEvent.click(usage);
    await userEvent.type(within(form).getByLabelText(/Reason for the change/), "New administrator");
    await userEvent.click(within(form).getByRole("button", { name: "Review role change" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Change role" }));
    expect(await screen.findByText(/Role changed to Administrator/)).toBeInTheDocument();
    expect(codesOf("user-002")).not.toContain("ai.usage.read");
    expect(codesOf("user-002")).toContain("users.manage");
  });
});
