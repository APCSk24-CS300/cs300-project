import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AccountDetailsView } from "@/features/admin-users/components/AccountDetailsView";
import { readDb, setMockFailures, updateDb } from "@/mocks/db/store";
import { setToken } from "@/libs/token-store";
import {
  expectNoA11yViolations,
  mockRouter,
  renderWithProviders,
  screen,
  signInAs,
  waitFor,
  within,
} from "../../../../tests/test-utils";

const STUDENT = "user-001";
const MANAGER = "user-002";
const ADMIN = "user-003";

function setup(userId: string, as = "admin@example.invalid") {
  signInAs(as);
  return renderWithProviders(<AccountDetailsView userId={userId} />, { route: `/admin/users/${userId}` });
}

describe("AccountDetailsView (UC-29)", () => {
  it("shows a loading state, then the details and the permissions of the account", async () => {
    const { container } = setup(STUDENT);
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Nguyễn Văn An" })).toBeInTheDocument();
    expect(screen.getByText("student1@example.invalid")).toBeInTheDocument();
    expect(screen.getByText("23127001")).toBeInTheDocument();
    expect(await screen.findByRole("form", { name: "Account permissions" })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("error state: shows the failure with a retry that loads the account", async () => {
    setMockFailures(["getUser"]);
    setup(STUDENT);
    expect(await screen.findByText("The account could not be loaded")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: /try again|retry/i }));
    expect(await screen.findByRole("heading", { name: "Nguyễn Văn An" })).toBeInTheDocument();
  });

  it("empty state: an account that does not exist is explained, without a retry", async () => {
    setup("nobody");
    expect(await screen.findByText("This account does not exist")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /try again|retry/i })).not.toBeInTheDocument();
  });

  it("403: a manager sees the forbidden state", async () => {
    setup(STUDENT, "manager1@example.invalid");
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
  });

  it("401: an invalid session sends the user to sign in", async () => {
    signInAs("admin@example.invalid");
    setToken("not-a-valid-token");
    renderWithProviders(<AccountDetailsView userId={STUDENT} />, { route: `/admin/users/${STUDENT}` });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });

  it("changes the single role after a reason and a confirmation, and shows the new role", async () => {
    setup(STUDENT);
    await screen.findByRole("heading", { name: "Nguyễn Văn An" });
    const form = screen.getByRole("form", { name: "Change role" });
    await userEvent.selectOptions(within(form).getByLabelText(/^Role/), "manager");
    await waitFor(() => expect(within(form).getByRole("button", { name: "Review role change" })).toBeEnabled());
    await userEvent.type(within(form).getByLabelText(/Reason for the change/), "Promoted to manager");
    await userEvent.click(within(form).getByRole("button", { name: "Review role change" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/will change from Student to Manager/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Change role" }));
    expect(await screen.findByText(/Role changed to Manager/)).toBeInTheDocument();
    expect(readDb().users.find((u) => u.id === STUDENT)?.role).toBe("manager");
  });

  it("asks for the reason first: nothing is sent and no dialog opens without it", async () => {
    setup(STUDENT);
    await screen.findByRole("heading", { name: "Nguyễn Văn An" });
    const form = screen.getByRole("form", { name: "Change role" });
    await userEvent.selectOptions(within(form).getByLabelText(/^Role/), "manager");
    await waitFor(() => expect(within(form).getByRole("button", { name: "Review role change" })).toBeEnabled());
    await userEvent.click(within(form).getByRole("button", { name: "Review role change" }));
    expect(await within(form).findByText("Enter the reason for this change")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { hidden: false })).not.toBeInTheDocument();
    expect(readDb().users.find((u) => u.id === STUDENT)?.role).toBe("student");
  });

  it("edits the full name and phone number after a reason and shows the saved values", async () => {
    setup(STUDENT);
    await screen.findByRole("heading", { name: "Nguyễn Văn An" });
    const form = screen.getByRole("form", { name: "Edit details" });
    const fullName = within(form).getByLabelText(/Full name/);
    await userEvent.clear(fullName);
    await userEvent.type(fullName, "Nguyễn Văn Bình");
    await userEvent.type(within(form).getByLabelText(/Phone number/), "0901234567");
    await userEvent.type(within(form).getByLabelText(/Reason for the change/), "Corrected the name and added a phone");
    await userEvent.click(within(form).getByRole("button", { name: "Save details" }));
    expect(await screen.findByText("Details saved.")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Nguyễn Văn Bình" })).toBeInTheDocument();
    expect(screen.getByText("0901234567")).toBeInTheDocument();
    const saved = readDb().users.find((u) => u.id === STUDENT)!;
    expect(saved.fullName).toBe("Nguyễn Văn Bình");
    expect(saved.phoneNumber).toBe("0901234567");
  });

  it("disables an account after confirmation", async () => {
    setup(MANAGER);
    await screen.findByRole("heading", { name: "Trần Thị Bích" });
    const form = screen.getByRole("form", { name: "Disable account" });
    await userEvent.type(within(form).getByLabelText(/Reason for the change/), "Left the faculty");
    await userEvent.click(within(form).getByRole("button", { name: /disable account/i }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Disable" }));
    expect(await screen.findByText(/Account disabled/)).toBeInTheDocument();
    expect(screen.getByText("Inactive")).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Enable account" })).toBeInTheDocument();
  });

  it("enables an inactive account after a reason and confirmation", async () => {
    updateDb((db) => {
      const user = db.users.find((u) => u.id === MANAGER)!;
      user.status = "inactive";
    });
    setup(MANAGER);
    await screen.findByRole("heading", { name: "Trần Thị Bích" });
    expect(screen.getByText("Inactive")).toBeInTheDocument();
    const form = screen.getByRole("form", { name: "Enable account" });
    await userEvent.type(within(form).getByLabelText(/Reason for the change/), "Returning to work");
    await userEvent.click(within(form).getByRole("button", { name: "Review: enable account" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Enable this account?")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Enable" }));
    expect(await screen.findByText("Account enabled.")).toBeInTheDocument();
    expect(readDb().users.find((u) => u.id === MANAGER)?.status).toBe("active");
    expect(screen.getByRole("form", { name: "Disable account" })).toBeInTheDocument();
  });

  it("explains why you cannot disable your own account", async () => {
    setup(ADMIN);
    await screen.findByRole("heading", { name: "Lê Quốc Huy" });
    const form = await screen.findByRole("form", { name: "Disable account" });
    await userEvent.type(within(form).getByLabelText(/Reason for the change/), "Leaving");
    await userEvent.click(within(form).getByRole("button", { name: /disable account/i }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Disable" }));
    expect(await screen.findByText("You cannot disable or demote your own account.")).toBeInTheDocument();
    expect(readDb().users.find((u) => u.id === ADMIN)?.status).toBe("active");
  });

  it("A8: a change by another administrator is reported, and the latest values load on request", async () => {
    setup(STUDENT);
    await screen.findByRole("heading", { name: "Nguyễn Văn An" });
    updateDb((db) => {
      const user = db.users.find((u) => u.id === STUDENT)!;
      user.fullName = "Changed Elsewhere";
      user.version += 1;
    });
    const form = screen.getByRole("form", { name: "Edit details" });
    await userEvent.type(within(form).getByLabelText(/Reason for the change/), "Fix name");
    await userEvent.clear(within(form).getByLabelText(/Full name/));
    await userEvent.type(within(form).getByLabelText(/Full name/), "My Edit");
    await userEvent.click(within(form).getByRole("button", { name: "Save details" }));
    expect(await screen.findByText("Changed by someone else")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Load the latest values" }));
    expect(await screen.findByRole("heading", { name: "Changed Elsewhere" })).toBeInTheDocument();
  });

  it("issues a new temporary password once after a reason and a confirmation", async () => {
    setup(STUDENT);
    await screen.findByRole("heading", { name: "Nguyễn Văn An" });
    const form = screen.getByRole("form", { name: "Issue a new temporary password" });
    await userEvent.click(within(form).getByRole("button", { name: /issue password/i }));
    expect(await within(form).findByText("Enter the reason for this change")).toBeInTheDocument();
    await userEvent.type(within(form).getByLabelText(/Reason for the change/), "Response was lost");
    await userEvent.click(within(form).getByRole("button", { name: /issue password/i }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Issue password" }));
    expect(await screen.findByText("New temporary password issued. It is not shown again.")).toBeInTheDocument();
    const user = readDb().users.find((u) => u.id === STUDENT)!;
    expect(user.mustChangePassword).toBe(true);
    expect(screen.getByLabelText("Temporary password")).toHaveValue(user.passwordPlain);
  });
});
