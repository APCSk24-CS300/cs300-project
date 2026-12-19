import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ImportWizard } from "@/features/admin-users/components/ImportWizard";
import { readDb } from "@/mocks/db/store";
import { setToken } from "@/libs/token-store";
import { expectNoA11yViolations, mockRouter, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

const MIXED = [
  "email,fullName,role,studentNumber,facultyId,phoneNumber",
  "ok.one@example.invalid,Valid One,student,23127201,120,",
  "ok.two@example.invalid,Valid Two,manager,,,",
  "ok.one@example.invalid,Duplicate Email,student,23127202,120,",
  "bad.role@example.invalid,Invalid Role,organizer,,,",
].join("\n");

const file = (text: string, name = "users.csv") => new File([text], name, { type: "text/csv" });

function setup(as = "admin@example.invalid") {
  signInAs(as);
  return renderWithProviders(<ImportWizard />, { route: "/admin/users/import" });
}

async function checkFile(text: string, name = "users.csv") {
  await userEvent.upload(screen.getByLabelText(/^File/), file(text, name));
  await userEvent.click(screen.getByRole("button", { name: "Check file" }));
}

describe("ImportWizard (UC-29, FR-009..FR-014)", () => {
  it("asks for a file before anything is sent", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Check file" }));
    expect(await screen.findByText("Choose a CSV or XLSX file")).toBeInTheDocument();
  });

  it("review: every row with its result and reasons, invalid rows excluded, nothing saved yet", async () => {
    const before = readDb().users.length;
    const { container } = setup();
    await checkFile(MIXED);
    expect(await screen.findByText(/4 rows: 2 valid, 2 invalid/)).toBeInTheDocument();
    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(5);
    expect(within(rows[3]).getByText("Invalid")).toBeInTheDocument();
    expect(within(rows[3]).getByText(/This email is already used/)).toBeInTheDocument();
    expect(within(rows[4]).getByText(/Use student, manager or administrator/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm 2 rows" })).toBeEnabled();
    expect(readDb().users.length).toBe(before);
    await expectNoA11yViolations(container);
  });

  it("confirm applies the valid rows once and shows each temporary password once", async () => {
    setup();
    await checkFile(MIXED);
    await userEvent.click(await screen.findByRole("button", { name: "Confirm 2 rows" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("2 valid rows will be applied together. 2 invalid rows are skipped.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Confirm import" }));
    expect(await screen.findByText("Import applied")).toBeInTheDocument();
    expect(screen.getByText("2 created, 0 updated, 2 skipped.")).toBeInTheDocument();
    const created = readDb().users.find((u) => u.email === "ok.one@example.invalid")!;
    expect(created.mustChangePassword).toBe(true);
    expect(screen.getByLabelText("ok.one@example.invalid")).toHaveValue(created.passwordPlain);
    expect(readDb().users.filter((u) => u.email.startsWith("ok.")).length).toBe(2);
    await userEvent.click(screen.getByRole("button", { name: "Import another file" }));
    expect(await screen.findByRole("button", { name: "Check file" })).toBeInTheDocument();
    expect(screen.queryByText("Temporary passwords")).not.toBeInTheDocument();
  });

  it("cancel changes nothing and returns to the upload step", async () => {
    const before = readDb().users.length;
    setup();
    await checkFile(MIXED);
    await userEvent.click(await screen.findByRole("button", { name: "Cancel import" }));
    expect(await screen.findByText("Import cancelled. Nothing was saved.")).toBeInTheDocument();
    expect(readDb().users.length).toBe(before);
    expect(readDb().imports?.at(-1)?.status).toBe("cancelled");
  });

  it("a file with no valid row cannot be confirmed", async () => {
    setup();
    await checkFile("email,fullName,role\nx@example.invalid,Nobody,organizer");
    expect(await screen.findByText(/1 rows: 0 valid, 1 invalid/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm 0 rows" })).toBeDisabled();
    expect(screen.getByText("No row can be applied. Fix the file and check it again.")).toBeInTheDocument();
  });

  it("an unsupported file is rejected with a message asking for a valid one", async () => {
    setup();
    await checkFile("a,b\n1,2", "book.xlsx");
    expect(await screen.findByText(/Upload a valid CSV or XLSX file/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check file" })).toBeInTheDocument();
  });

  it("an import that expired is explained and asks to upload again", async () => {
    setup();
    await checkFile(MIXED);
    await screen.findByRole("button", { name: "Confirm 2 rows" });
    const { updateDb } = await import("@/mocks/db/store");
    updateDb((db) => {
      db.imports!.at(-1)!.expiresAt = new Date(Date.now() - 1000).toISOString();
    });
    await userEvent.click(screen.getByRole("button", { name: "Confirm 2 rows" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Confirm import" }));
    expect(await screen.findByText(/expired or the data changed/)).toBeInTheDocument();
    expect(readDb().users.some((u) => u.email === "ok.one@example.invalid")).toBe(false);
  });

  it("403: a manager sees the forbidden state", async () => {
    setup("manager1@example.invalid");
    await checkFile(MIXED);
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
  });

  it("401: an invalid session sends the user to sign in", async () => {
    signInAs("admin@example.invalid");
    renderWithProviders(<ImportWizard />, { route: "/admin/users/import" });
    setToken("not-a-valid-token");
    await checkFile(MIXED);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });
});
