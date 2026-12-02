import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ActivityDetailView } from "@/features/manager-activities/components/ActivityDetailView";
import { CreateActivityView } from "@/features/manager-activities/components/CreateActivityView";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb } from "@/mocks/db/store";
import { mockRouter, renderWithProviders, screen, signInAs, waitFor } from "../../../../tests/test-utils";

describe("the description of an activity is rich text (D-046)", { timeout: 30_000 }, () => {
  it("typed text is kept when the server refuses the save, and is stored as a document when it is accepted", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<CreateActivityView />, { route: "/manager/activities/new" });
    await userEvent.type(await screen.findByLabelText(/^Title/), "Rich draft");
    const editor = await screen.findByRole("textbox", { name: "Description" }, { timeout: 8000 });
    await userEvent.click(editor);
    await userEvent.type(editor, "Bring a laptop");
    const capacity = screen.getByLabelText(/^Capacity/);
    await userEvent.type(capacity, "0");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText(/Some fields need attention/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Description" })).toHaveTextContent("Bring a laptop");
    expect(ensureManager(readDb()).activities.some((a) => a.title === "Rich draft")).toBe(false);

    await userEvent.clear(capacity);
    await userEvent.type(capacity, "10");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalled());
    const saved = ensureManager(readDb()).activities.find((a) => a.title === "Rich draft")!;
    expect(saved.description).toBe("Bring a laptop");
    expect(saved.descriptionDoc).toEqual({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Bring a laptop" }] }] });
  });

  it("a draft the manager may change opens the editor with the stored description", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<ActivityDetailView activityId="ACT-DRAFT" />, { route: "/manager/activities/ACT-DRAFT" });
    const editor = await screen.findByRole("textbox", { name: "Description" }, { timeout: 8000 });
    await userEvent.click(editor);
    await userEvent.type(editor, "A real description");
    expect(editor).toHaveTextContent("A real description");
  });

  it("the read-only view of a completed activity shows the description as formatted text", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<ActivityDetailView activityId="ACT-DONE" />, { route: "/manager/activities/ACT-DONE" });
    expect(await screen.findByTestId("rich-text", undefined, { timeout: 8000 })).toHaveTextContent("Open to every student");
    expect(screen.queryByRole("textbox", { name: "Description" })).not.toBeInTheDocument();
  });
});
