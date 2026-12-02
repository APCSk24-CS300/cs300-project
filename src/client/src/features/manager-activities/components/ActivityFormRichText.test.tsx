import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ActivityDetailView } from "@/features/manager-activities/components/ActivityDetailView";
import { CreateActivityView } from "@/features/manager-activities/components/CreateActivityView";
import { ensureManager } from "@/mocks/db/manager-activities";
import { setMockAttachmentBytes } from "@/mocks/handlers/manager-attachments";
import { readDb, updateDb } from "@/mocks/db/store";
import { mockRouter, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

// The editor is loaded on demand. Load its module once first, so that no test spends its waiting time on the cold import of Tiptap.
beforeAll(async () => {
  await import("@/components/ui/RichTextEditorImpl");
}, 180_000);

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

  it("the image button uploads an inline image of this activity, counts it against 20, and the saved description holds its id (D-048, T126, T127)", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<ActivityDetailView activityId="ACT-DRAFT" />, { route: "/manager/activities/ACT-DRAFT" });
    const editor = await screen.findByRole("textbox", { name: "Description" }, { timeout: 8000 });
    expect(screen.getByTestId("image-count")).toHaveTextContent("0 of 20 images");
    await userEvent.click(editor);
    await userEvent.type(editor, "See the poster");
    await userEvent.upload(screen.getByLabelText("Insert image"), new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])], "poster.png", { type: "image/png" }));
    await waitFor(() => expect(screen.getByTestId("image-count")).toHaveTextContent("1 of 20 images"));
    const inline = (ensureManager(readDb()).attachments ?? []).filter((a) => a.activityId === "ACT-DRAFT" && a.isInline);
    expect(inline).toHaveLength(1);
    // the writing area shows the uploaded picture itself, fetched with the token (D-097)
    expect(await within(editor).findByRole("img", { name: "poster" })).toHaveAttribute("src", expect.stringMatching(/^blob:/));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByText("Saved.", undefined, { timeout: 8000 });
    const doc = JSON.stringify(ensureManager(readDb()).activities.find((a) => a.activityId === "ACT-DRAFT")!.descriptionDoc);
    expect(doc).toContain(`"attachmentId":"${inline[0]!.attachmentId}"`);
    expect(doc).not.toContain("src");
  });

  it("the read-only view shows an inline image from a blob URL fetched with the token, and revokes it when the page goes away (D-074, T126)", async () => {
    updateDb((db) => {
      const m = ensureManager(db);
      m.attachments = [{ attachmentId: "900", activityId: "ACT-DONE", fileName: "poster.png", mimeType: "image/png", sizeBytes: 9, isInline: true, createdAt: "2026-12-01T00:00:00.000Z", uploadedBy: "user-002", uploadedByName: "Trần Thị Bích", deleted: false }];
      m.activities.find((a) => a.activityId === "ACT-DONE")!.descriptionDoc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Poster:" }] }, { type: "image", attrs: { attachmentId: "900", alt: "The poster" } }] };
    });
    setMockAttachmentBytes("900", new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: "image/png" }));
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:poster");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    signInAs("manager1@example.invalid");
    const { unmount } = renderWithProviders(<ActivityDetailView activityId="ACT-DONE" />, { route: "/manager/activities/ACT-DONE" });
    const img = await screen.findByRole("img", { name: "The poster" }, { timeout: 8000 });
    expect(img).toHaveAttribute("src", "blob:poster");
    expect(create).toHaveBeenCalledTimes(1);
    unmount();
    expect(revoke).toHaveBeenCalledWith("blob:poster");
  });
});
