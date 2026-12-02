import userEvent from "@testing-library/user-event";
import type { Editor } from "@tiptap/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { RichTextEditor } from "@/components/ui/RichTextEditor";
import type { RichDoc } from "@/libs/rich-document";
import { act, expectNoA11yViolations, render, screen, waitFor } from "../../../tests/test-utils";

const DOC: RichDoc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello world" }] }] };

async function setup(props: Partial<React.ComponentProps<typeof RichTextEditor>> = {}) {
  let editor!: Editor;
  const onChange = vi.fn();
  const view = render(<RichTextEditor value={DOC} onChange={onChange} label="Description" onReady={(e) => (editor = e)} {...props} />);
  await screen.findByRole("textbox", { name: "Description" }, { timeout: 8000 });
  await waitFor(() => expect(editor).toBeTruthy(), { timeout: 8000 });
  return { editor, onChange, ...view };
}
const lastDoc = (fn: ReturnType<typeof vi.fn>): RichDoc => fn.mock.calls.at(-1)![0] as RichDoc;

describe("RichTextEditor (D-046, D-076)", { timeout: 20_000 }, () => {
  // The editor is loaded on demand (next/dynamic). Load its module once before the tests, so that the first test does not spend its
  // waiting time on the cold import of Tiptap, which on a slow machine takes longer than the wait for the writing area.
  beforeAll(async () => {
    await import("@/components/ui/RichTextEditorImpl");
  }, 180_000);

  it("shows the document, a toolbar of the allowed formats only, and has no axe violations", async () => {
    const { container } = await setup();
    expect(screen.getByText("Hello world")).toBeInTheDocument();
    const toolbar = screen.getByRole("toolbar", { name: "Description formatting" });
    for (const name of ["Heading 2", "Heading 3", "Bold", "Italic", "Bullet list", "Numbered list", "Link"]) expect(toolbar.querySelector(`[aria-label="${name}"]`), name).not.toBeNull();
    for (const name of ["Underline", "Strike", "Code", "Quote", "Code block"]) expect(toolbar.querySelector(`[aria-label="${name}"]`), name).toBeNull();
    expect(screen.queryByLabelText("Add an image")).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("formats with the toolbar and reports only allowed nodes and attributes", async () => {
    const { editor, onChange } = await setup();
    act(() => {
      editor.commands.selectAll();
    });
    await userEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(lastDoc(onChange).content[0]!.content![0]).toEqual({ type: "text", text: "Hello world", marks: [{ type: "bold" }] });
    await userEvent.click(screen.getByRole("button", { name: "Heading 2" }));
    expect(lastDoc(onChange).content[0]).toMatchObject({ type: "heading", attrs: { level: 2 } });
    await userEvent.click(screen.getByRole("button", { name: "Numbered list" }));
    const list = lastDoc(onChange).content[0]!;
    expect(list.type).toBe("orderedList");
    expect(list.attrs).toBeUndefined();
    expect(JSON.stringify(lastDoc(onChange))).not.toMatch(/"type":null|target|rel|class/);
  });

  it("a link takes https only: an http address is refused on screen and nothing is applied", async () => {
    const { editor, onChange } = await setup();
    act(() => {
      editor.commands.selectAll();
    });
    await userEvent.click(screen.getByRole("button", { name: "Link" }));
    const input = screen.getByLabelText("Link address (https only)");
    await userEvent.type(input, "http://example.com");
    await userEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("https://");
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.clear(input);
    await userEvent.type(input, "javascript:alert(1)");
    await userEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.clear(input);
    await userEvent.type(input, "https://example.com/a");
    await userEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(lastDoc(onChange).content[0]!.content![0]!.marks).toEqual([{ type: "link", attrs: { href: "https://example.com/a" } }]);
  });

  it("an image is an attachment id (no address); the button uploads, inserts and counts, and stops at the cap", async () => {
    const upload = vi.fn(async () => ({ attachmentId: "12", alt: "poster" }));
    const { onChange, rerender } = await setup({ onUploadImage: upload, imageCount: 1, maxImages: 2 });
    expect(screen.getByTestId("image-count")).toHaveTextContent("1 of 2 images");
    await userEvent.upload(screen.getByLabelText("Add an image"), new File([new Uint8Array([1])], "p.png", { type: "image/png" }));
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(JSON.stringify(lastDoc(onChange))).toContain('"attachmentId":"12"'));
    expect(JSON.stringify(lastDoc(onChange))).not.toContain("src");
    rerender(<RichTextEditor value={DOC} onChange={onChange} label="Description" onUploadImage={upload} imageCount={2} maxImages={2} />);
    await waitFor(() => expect(screen.getByLabelText("Add an image")).toBeDisabled());
  });

  it("a failed image upload says why and inserts nothing", async () => {
    const upload = vi.fn(async () => {
      throw new Error("The file is over 10 MB");
    });
    const { onChange } = await setup({ onUploadImage: upload });
    await userEvent.upload(screen.getByLabelText("Add an image"), new File([new Uint8Array([1])], "p.png", { type: "image/png" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The file is over 10 MB");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("a disabled editor cannot be formatted", async () => {
    await setup({ disabled: true });
    expect(screen.getByRole("button", { name: "Bold" })).toBeDisabled();
  });
});
