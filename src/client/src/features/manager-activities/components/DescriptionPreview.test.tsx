import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { RichTextView } from "@/components/ui/RichTextView";
import { ActivityDetailView } from "@/features/manager-activities/components/ActivityDetailView";
import { CreateActivityView } from "@/features/manager-activities/components/CreateActivityView";
import { previewCancellationDeadline } from "@/features/manager-activities/mappers/activity-preview";
import { vnDateTime } from "@/features/manager-activities/mappers/format";
import { getToken } from "@/libs/token-store";
import type { RichDoc } from "@/libs/rich-document";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, updateDb } from "@/mocks/db/store";
import { setMockAttachmentBytes } from "@/mocks/handlers/manager-attachments";
import { server } from "@/mocks/node";
import { computeCancellationDeadline } from "@/mocks/utils/activity-rules";
import { apiUrl } from "@/mocks/utils/shape";
import { expectNoA11yViolations, mockRouter, render, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

const DOC: RichDoc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "About" }] },
    { type: "paragraph", content: [{ type: "text", text: "Bring a <laptop>", marks: [{ type: "underline" }, { type: "textColor", attrs: { color: "blue" } }] }] },
    { type: "horizontalRule" },
  ],
};
const WITH_IMAGE: RichDoc = { type: "doc", content: [...DOC.content, { type: "image", attrs: { attachmentId: "900", alt: "The poster" } }] };

/** ACT-DRAFT with every field a student page shows. */
function fillDraft(doc: RichDoc = DOC) {
  updateDb((db) => {
    const m = ensureManager(db);
    m.attachments = [
      { attachmentId: "800", activityId: "ACT-DRAFT", fileName: "rules.pdf", mimeType: "application/pdf", sizeBytes: 2048, isInline: false, createdAt: "2026-12-01T00:00:00.000Z", uploadedBy: "user-002", uploadedByName: "B", deleted: false },
      { attachmentId: "900", activityId: "ACT-DRAFT", fileName: "poster.png", mimeType: "image/png", sizeBytes: 9, isInline: true, createdAt: "2026-12-01T00:00:00.000Z", uploadedBy: "user-002", uploadedByName: "B", deleted: false },
    ];
    Object.assign(m.activities.find((a) => a.activityId === "ACT-DRAFT")!, {
      descriptionDoc: doc, categoryId: null, waitlistEnabled: false, capacity: null, eligibility: { enrollmentYears: [2024, 2025], facultyIds: ["120"] },
      registrationOpensAt: "2026-10-01T01:00:00.000Z", registrationClosesAt: "2026-10-20T01:00:00.000Z",
      sessions: [{ sessionId: "s-1", startsAt: "2026-11-10T01:00:00.000Z", endsAt: "2026-11-10T03:00:00.000Z", accessMode: "hybrid", location: "Hall I", accessLink: "https://meet.example.com/x", capacity: null }],
    });
  });
}

async function openDraft() {
  signInAs("manager1@example.invalid");
  const view = renderWithProviders(<ActivityDetailView activityId="ACT-DRAFT" />, { route: "/manager/activities/ACT-DRAFT" });
  await screen.findByRole("textbox", { name: "Description" }, { timeout: 10_000 });
  return { ...view, user: userEvent.setup() };
}
const tab = (name: string) => screen.getByRole("tab", { name });
/** The writing area loads the images of the description; wait until it has finished, whatever the result. */
const editorImageSettled = () => waitFor(() => expect(within(screen.getByRole("textbox", { name: "Description" })).queryByRole("img", { name: "Loading image" })).not.toBeInTheDocument());
const panel = () => screen.getAllByRole("tabpanel").find((p) => p.id.includes("-panel-") && p.closest("form") !== null)!;
function requests() {
  const seen: string[] = [];
  server.events.on("request:start", ({ request }) => seen.push(`${request.method} ${new URL(request.url).pathname}`));
  return seen;
}
const png = () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: "image/png" });

describe("description previews and source (D-093, D-095)", { timeout: 40_000 }, () => {
  beforeAll(async () => {
    await import("@/components/ui/RichTextEditorImpl");
  }, 180_000);

  it("'Preview description' shows exactly what the student renderer shows for the same document, and nothing else", async () => {
    fillDraft();
    const { user, container } = await openDraft();
    await user.click(tab("Preview description"));
    const shown = within(panel()).getByTestId("rich-text");
    const alone = render(<RichTextView doc={DOC} />);
    expect(shown.outerHTML).toBe(alone.container.innerHTML);
    expect(panel().children).toHaveLength(1);
    alone.unmount();
    await expectNoA11yViolations(container);
  });

  it("a preview uses the unsaved form and sends no request and saves nothing", async () => {
    fillDraft();
    const { user } = await openDraft();
    const title = screen.getByLabelText(/^Title/);
    await user.clear(title);
    await user.type(title, "Not saved title");
    const before = JSON.stringify(ensureManager(readDb()));
    const seen = requests();
    await user.click(tab("Preview description"));
    await user.click(tab("Preview page"));
    expect(within(panel()).getByRole("heading", { name: "Not saved title" })).toBeInTheDocument();
    await user.click(tab("Source"));
    await user.click(tab("Write"));
    expect(seen).toEqual([]);
    expect(JSON.stringify(ensureManager(readDb()))).toBe(before);
    server.events.removeAllListeners();
  });

  it("'Preview page' shows every field of the student view in order", async () => {
    fillDraft();
    const { user, container } = await openDraft();
    await user.click(tab("Preview page"));
    const text = panel().textContent!;
    const deadline = vnDateTime("2026-11-07T01:00:00.000Z", "en");
    // The same layout as the student page: hero, key facts, About, Extra information (open in the preview), sessions, files.
    const expected = [
      "No category yet", "Draft workshop", "(faculty)", "Description", "Bring a <laptop>", "Semesters", "Training score counted in", "Registration period",
      vnDateTime("2026-10-01T01:00:00.000Z", "en"), "Cancellation deadline", deadline, "Capacity", "Unlimited", "Enrollment years", "2024, 2025", "Faculties",
      "Waiting list", "No waiting list", "Sessions", "Session 1: Hybrid", "Hall I", "https://meet.example.com/x", "Files", "rules.pdf",
    ];
    let at = 0;
    for (const piece of expected) {
      const found = text.indexOf(piece, at);
      expect(found, `${piece} after position ${at}`).toBeGreaterThanOrEqual(0);
      at = found;
    }
    expect(text).not.toContain("poster.png"); // an inline image is part of the text, not a download (D-073)
    await expectNoA11yViolations(container);
  });

  it("only the saved image is fetched, through the API client, and shown from a blob URL that is revoked", async () => {
    fillDraft(WITH_IMAGE);
    setMockAttachmentBytes("900", png());
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:poster");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const { user, unmount } = await openDraft();
    // the writing area has fetched its own copy already; wait for it, then watch what the preview asks for
    await within(screen.getByRole("textbox", { name: "Description" })).findByRole("img", { name: "The poster" });
    const seen = requests();
    await user.click(tab("Preview description"));
    expect(await within(panel()).findByRole("img", { name: "The poster" })).toHaveAttribute("src", "blob:poster");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatch(/^GET .*\/manager\/activities\/ACT-DRAFT\/attachments\/900$/);
    await user.click(tab("Write"));
    expect(revoke).toHaveBeenCalledWith("blob:poster");
    unmount();
    server.events.removeAllListeners();
    create.mockRestore();
    revoke.mockRestore();
  });

  it("403 on an image shows a placeholder and keeps the page", async () => {
    fillDraft(WITH_IMAGE);
    const { user } = await openDraft();
    await editorImageSettled();
    server.use(http.get(apiUrl("/manager/activities/:activityId/attachments/:attachmentId"), () => HttpResponse.json({ success: false, code: "FORBIDDEN", message: "No", errors: [] }, { status: 403 })));
    await user.click(tab("Preview description"));
    expect(await within(panel()).findByRole("img", { name: "Image not available" })).toBeInTheDocument();
    expect(panel()).toHaveTextContent("About");
  });

  it("401 on an image ends the session", async () => {
    fillDraft(WITH_IMAGE);
    const { user } = await openDraft();
    await editorImageSettled();
    server.use(http.get(apiUrl("/manager/activities/:activityId/attachments/:attachmentId"), () => HttpResponse.json({ success: false, code: "UNAUTHENTICATED", message: "No", errors: [] }, { status: 401 })));
    await user.click(tab("Preview description"));
    await waitFor(() => expect(getToken()).toBeNull());
  });

  it("the Source tab shows read-only HTML from the renderer, escapes typed markup, gives images no address, and copies", async () => {
    fillDraft(WITH_IMAGE);
    const { user, container } = await openDraft();
    await editorImageSettled();
    const seen = requests();
    await user.click(tab("Source"));
    const source = within(panel()).getByLabelText("HTML source (read only)");
    expect(source.tagName).toBe("PRE");
    const html = source.textContent!;
    expect(html).toContain("<h2");
    expect(html).toContain("<u>");
    expect(html).toContain('data-color="blue"');
    expect(html).toContain("Bring a &lt;laptop&gt;");
    expect(html).toContain('data-attachment-id="900"');
    expect(html).not.toMatch(/ src=|blob:|<script/);
    expect(within(panel()).queryByRole("textbox")).not.toBeInTheDocument();
    const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await user.click(within(panel()).getByRole("button", { name: "Copy source" }));
    expect(await within(panel()).findByText("Copied.")).toBeInTheDocument();
    expect(write).toHaveBeenCalledWith(html);
    expect(seen).toEqual([]);
    await expectNoA11yViolations(container);
    server.events.removeAllListeners();
  });

  it("an empty description says so in both previews, and the tabs move with the arrow keys", async () => {
    const { user } = await openDraft();
    tab("Write").focus();
    await user.keyboard("{ArrowRight}");
    expect(tab("Preview description")).toHaveAttribute("aria-selected", "true");
    expect(tab("Preview description")).toHaveFocus();
    expect(panel()).toHaveTextContent("Nothing to preview yet");
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(panel()).toHaveTextContent("Nothing to show yet");
  });

  it("on the create form the page preview marks attachments as not saved yet", async () => {
    signInAs("manager1@example.invalid");
    const { container } = renderWithProviders(<CreateActivityView />, { route: "/manager/activities/new" });
    await screen.findByRole("textbox", { name: "Description" }, { timeout: 10_000 });
    const seen = requests();
    await userEvent.click(tab("Preview page"));
    expect(panel()).toHaveTextContent("Untitled activity");
    expect(panel()).toHaveTextContent("Attachments: not saved yet");
    expect(within(panel()).queryByRole("img")).not.toBeInTheDocument();
    expect(seen).toEqual([]);
    await expectNoA11yViolations(container);
    server.events.removeAllListeners();
  });

  it("the first image on the create form saves a draft once; a wrong file or a missing title saves nothing (D-094)", async () => {
    signInAs("manager1@example.invalid");
    renderWithProviders(<CreateActivityView />, { route: "/manager/activities/new" });
    const editor = await screen.findByRole("textbox", { name: "Description" }, { timeout: 10_000 });
    const user = userEvent.setup({ applyAccept: false });
    const count = () => ensureManager(readDb()).activities.length;
    const start = count();
    const picture = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])], "poster.png", { type: "image/png" });
    expect(screen.queryByText(/Save the draft first/)).not.toBeInTheDocument();

    await user.upload(screen.getByLabelText("Insert image"), picture());
    expect(await screen.findByText(/Add a title and choose the organization first/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Title/), "Draft with a picture");
    await user.upload(screen.getByLabelText("Insert image"), new File(["x"], "a.txt", { type: "text/plain" }));
    expect(await screen.findByText("Use a PNG, JPEG or WEBP image.")).toBeInTheDocument();
    expect(count()).toBe(start);

    await user.click(editor);
    await user.type(editor, "See this");
    await user.upload(screen.getByLabelText("Insert image"), picture());
    await waitFor(() => expect(screen.getByTestId("image-count")).toHaveTextContent("1 of 20 images"), { timeout: 8000 });
    expect(count()).toBe(start + 1);
    expect(screen.getByText(/A draft was saved so the image could be uploaded/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Organization/)).toBeDisabled();

    await user.upload(screen.getByLabelText("Insert image"), picture());
    await waitFor(() => expect(screen.getByTestId("image-count")).toHaveTextContent("2 of 20 images"), { timeout: 8000 });
    expect(count()).toBe(start + 1);

    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalled(), { timeout: 8000 });
    expect(count()).toBe(start + 1);
    const saved = ensureManager(readDb()).activities.find((a) => a.title === "Draft with a picture")!;
    expect(saved.status).toBe("draft");
    expect(JSON.stringify(saved.descriptionDoc)).toContain('"attachmentId"');
    expect(saved.description).toContain("See this");
  });

  it("both previews show the same alignment, from the same renderer and as fixed classes", async () => {
    const aligned: RichDoc = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2, textAlign: "center" }, content: [{ type: "text", text: "Middle" }] },
        { type: "paragraph", attrs: { textAlign: "right" }, content: [{ type: "text", text: "Far side" }] },
        { type: "paragraph", attrs: { textAlign: "justify" }, content: [{ type: "text", text: "Both sides" }] },
        { type: "paragraph", content: [{ type: "text", text: "Default" }] },
      ],
    };
    fillDraft(aligned);
    const { user } = await openDraft();
    const classes = () => Array.from(within(panel()).getByTestId("rich-text").children).map((el) => /text-(left|center|right|justify)/.exec(el.className)?.[0] ?? "none");
    await user.click(tab("Preview description"));
    const description = within(panel()).getByTestId("rich-text").outerHTML;
    expect(classes()).toEqual(["text-center", "text-right", "text-justify", "none"]);
    await user.click(tab("Preview page"));
    expect(within(panel()).getByTestId("rich-text").outerHTML).toBe(description);
    expect(description).not.toContain("style=");
  });

  it("an aligned image looks the same in the writing area, both previews and the student layout, and is never stretched", async () => {
    fillDraft({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Pictures" }] }, { type: "image", attrs: { attachmentId: "900", alt: "The poster", textAlign: "right" } }] });
    setMockAttachmentBytes("900", png());
    const { user } = await openDraft();
    const check = async (inside: HTMLElement) => {
      const img = await within(inside).findByRole("img", { name: "The poster" });
      expect(img).toHaveClass("block", "h-auto", "w-auto", "max-w-full", "ml-auto");
      expect(img.parentElement).toHaveAttribute("data-image-align", "right");
      for (const attribute of ["width", "height", "style"]) expect(img).not.toHaveAttribute(attribute);
    };
    await check(screen.getByRole("textbox", { name: "Description" }));
    await user.click(tab("Preview description"));
    await check(panel());
    await user.click(tab("Preview page"));
    await check(panel());
  });

  it("the deadline shown in a preview is the one the server rule gives", () => {
    const local = [{ startsAt: "2026-11-10T08:00", endsAt: "2026-11-10T10:00" }, { startsAt: "2026-11-12T08:00", endsAt: "2026-11-12T10:00" }];
    const iso = local.map((s) => ({ startsAt: `${s.startsAt}:00+07:00`, endsAt: `${s.endsAt}:00+07:00` }));
    expect(previewCancellationDeadline(local)).toBe(computeCancellationDeadline(iso));
    expect(previewCancellationDeadline([])).toBeNull();
  });
});
