import { readFileSync } from "node:fs";
import path from "node:path";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ActivityImportPage } from "@/features/manager-activities/components/ActivityImportPage";
import { setToken } from "@/libs/token-store";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, setMockFailures } from "@/mocks/db/store";
import { expectNoA11yViolations, mockRouter, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

const vectors = readFileSync(path.resolve(process.cwd(), "../specs/007-activity-management/samples/import-vectors.csv"), "utf8");

function setup(as = "manager1@example.invalid") {
  signInAs(as);
  return renderWithProviders(<ActivityImportPage />, { route: "/manager/activities/import" });
}
const pick = (content = vectors, name = "import-vectors.csv") => userEvent.upload(screen.getByLabelText(/^File/), new File([content], name, { type: "text/csv" }));
const openDialog = () => document.querySelector("dialog[open]");

describe("ActivityImportPage (UC-18 A11)", () => {
  it("upload, review with a reason per rejected row, confirm creates the valid drafts, then the result", async () => {
    const { container } = setup();
    await expectNoA11yViolations(container);
    await pick();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText(/8 rows, 3 valid, 5 rejected/)).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Rows of the file" });
    expect(within(table).getByText("Bad Category").closest("tr")).toHaveTextContent("This category does not exist");
    expect(within(table).getByText("Other Department Event").closest("tr")).toHaveTextContent("You are not a member of this organization");
    const before = ensureManager(readDb()).activities.length;
    await userEvent.click(screen.getByRole("button", { name: "Create 3 drafts" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Create these activities?" })).getByRole("button", { name: "Create drafts" }));
    expect(await screen.findByText(/3 drafts were created and 5 rows were not/)).toBeInTheDocument();
    expect(readDb().manager!.activities.length).toBe(before + 3);
    expect(screen.getByRole("link", { name: "Go to Manage Activities" })).toHaveAttribute("href", "/manager/activities");
  });

  it("confirming creates the drafts exactly once", async () => {
    setup();
    await pick();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    await screen.findByText(/8 rows/);
    await userEvent.click(screen.getByRole("button", { name: "Create 3 drafts" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Create drafts" }));
    expect(await screen.findByText(/3 drafts were created/)).toBeInTheDocument();
    expect(readDb().manager!.activities.filter((a) => a.activityId.startsWith("ACT-NEW-"))).toHaveLength(3);
  });

  it("cancelling the review creates nothing and returns to the upload", async () => {
    setup();
    await pick();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    await screen.findByText(/8 rows/);
    const before = ensureManager(readDb()).activities.length;
    await userEvent.click(screen.getByRole("button", { name: "Cancel import" }));
    expect(await screen.findByText("Import cancelled. Nothing was created.")).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Upload an activity file" })).toBeInTheDocument();
    expect(readDb().manager!.activities.length).toBe(before);
  });

  it("no file chosen is stopped on screen; a file with missing columns shows the server's message and keeps the form", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText("Choose a CSV or XLSX file")).toBeInTheDocument();
    await pick("name,when\nA,B\n", "bad.csv");
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText(/needs these columns: title, organizationid/)).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Upload an activity file" })).toBeInTheDocument();
  });

  it("error: a failed upload shows the error and the form stays usable", async () => {
    setMockFailures(["importActivities"]);
    setup();
    await pick();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check the file" })).toBeEnabled();
  });

  it("the template download saves the CSV", async () => {
    URL.createObjectURL = vi.fn(() => "blob:t");
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Download the template" }));
    await waitFor(() => expect(click).toHaveBeenCalledOnce());
    click.mockRestore();
  });

  it("403: a student sees the forbidden state when the upload is refused", async () => {
    setup("student1@example.invalid");
    await pick();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
  });

  it("401: an invalid session sends the user to sign in", async () => {
    signInAs("manager1@example.invalid");
    setToken("not-a-valid-token");
    renderWithProviders(<ActivityImportPage />, { route: "/manager/activities/import" });
    await pick();
    await userEvent.click(screen.getByRole("button", { name: "Check the file" }));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
    expect(openDialog()).toBeNull();
  });
});
