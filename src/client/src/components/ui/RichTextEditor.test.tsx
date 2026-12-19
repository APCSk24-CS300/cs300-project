import { readFileSync } from "node:fs";
import userEvent from "@testing-library/user-event";
import type { Editor } from "@tiptap/react";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { RenderBoundary } from "@/components/ui/RenderBoundary";
import { RichTextEditor } from "@/components/ui/RichTextEditor";
import { PASTE_NOTICE } from "@/components/ui/RichTextEditorImpl";
import { normalizeEditorDoc, TEXT_COLORS, type RichDoc, type RichNode } from "@/libs/rich-document";
import { validateRichDocument } from "@/mocks/utils/rich-document";
import { act, expectNoA11yViolations, fireEvent, render, screen, waitFor, within } from "../../../tests/test-utils";

const DOC: RichDoc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello world" }] }] };

/** One of everything the editor can write. */
const FULL: RichDoc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Title" }] },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Section" }] },
    { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Part" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "bold", marks: [{ type: "bold" }] },
        { type: "text", text: "italic", marks: [{ type: "italic" }] },
        { type: "text", text: "under", marks: [{ type: "underline" }] },
        { type: "text", text: "gone", marks: [{ type: "strike" }] },
        ...TEXT_COLORS.map((color) => ({ type: "text" as const, text: color, marks: [{ type: "textColor" as const, attrs: { color } }] })),
        { type: "text", text: "site", marks: [{ type: "link", attrs: { href: "https://example.com/a" } }] },
        { type: "hardBreak" },
        { type: "text", text: "after the break" },
      ],
    },
    { type: "horizontalRule" },
    { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "dot" }] }] }] },
    { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "third" }] }] }] },
    { type: "image", attrs: { attachmentId: "12", alt: "poster" } },
  ],
};

async function setup(props: Partial<React.ComponentProps<typeof RichTextEditor>> = {}) {
  let editor!: Editor;
  const onChange = vi.fn();
  const view = render(<RichTextEditor value={DOC} onChange={onChange} label="Description" onReady={(e) => (editor = e)} {...props} />);
  const box = await screen.findByRole("textbox", { name: "Description" }, { timeout: 8000 });
  await waitFor(() => expect(editor).toBeTruthy(), { timeout: 8000 });
  const user = userEvent.setup();
  const selectAll = () => act(() => void editor.commands.selectAll());
  const choose = async (menu: RegExp, item: string) => {
    await user.click(screen.getByRole("button", { name: menu }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: new RegExp(`^${item}`) }));
  };
  return { editor, onChange, box, user, selectAll, choose, ...view };
}
const lastDoc = (fn: ReturnType<typeof vi.fn>): RichDoc => fn.mock.calls.at(-1)![0] as RichDoc;
const marksOf = (fn: ReturnType<typeof vi.fn>) => (lastDoc(fn).content[0]!.content![0]!.marks ?? []).map((m) => m.type);

describe("RichTextEditor (D-046, D-091, D-092)", { timeout: 30_000 }, () => {
  // The editor is loaded on demand. Load its module once before the tests, so that the first test does not spend its waiting time on the
  // cold import of Tiptap, which on a slow machine takes longer than the wait for the writing area.
  beforeAll(async () => {
    // jsdom has no ClipboardEvent, which ProseMirror creates when it is handed HTML to paste
    vi.stubGlobal("ClipboardEvent", class extends Event {});
    await import("@/components/ui/RichTextEditorImpl");
  }, 180_000);

  it("is one box with the toolbar in the agreed order, no separate heading buttons, and no axe violations", async () => {
    const { container } = await setup({ onUploadImage: vi.fn() });
    const toolbar = screen.getByRole("toolbar", { name: "Description formatting" });
    const names = Array.from(toolbar.querySelectorAll("button, input")).map((el) => el.getAttribute("aria-label"));
    expect(names).toEqual(["Text style: Paragraph", "Bold", "Italic", "More formatting", "Text color: Default", "Lists", "Alignment: Left", "Insert link", "Insert image", "Insert more"]);
    expect(screen.getByRole("button", { name: "Bold" })).toHaveAttribute("title", "Bold (Ctrl/Cmd+B)");
    expect(screen.getByRole("button", { name: /Text style/ }).getAttribute("title")).toContain("Ctrl/Cmd+Alt+1, 2, 3");
    await expectNoA11yViolations(container);
  });

  it("bold and italic are toggles with a visible pressed state", async () => {
    const { onChange, user, selectAll } = await setup();
    selectAll();
    const bold = screen.getByRole("button", { name: "Bold" });
    expect(bold).toHaveAttribute("aria-pressed", "false");
    await user.click(bold);
    expect(marksOf(onChange)).toEqual(["bold"]);
    expect(bold).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Italic" }));
    expect(marksOf(onChange)).toEqual(["bold", "italic"]);
    await user.click(bold);
    expect(marksOf(onChange)).toEqual(["italic"]);
  });

  it("headings come from the Aa menu only, which shows the current block type", async () => {
    const { onChange, user, selectAll, choose } = await setup();
    selectAll();
    expect(screen.queryByRole("button", { name: /^Heading/ })).not.toBeInTheDocument();
    for (const level of [1, 2, 3]) {
      await choose(/Text style/, `Heading ${level}`);
      expect(lastDoc(onChange).content[0]).toMatchObject({ type: "heading", attrs: { level } });
      expect(screen.getByRole("button", { name: `Text style: Heading ${level}` })).toHaveTextContent(`H${level}`);
    }
    await choose(/Text style/, "Paragraph");
    expect(lastDoc(onChange).content[0]!.type).toBe("paragraph");
    await user.click(screen.getByRole("button", { name: /Text style/ }));
    expect(screen.getByRole("menuitemcheckbox", { name: /^Paragraph/ })).toHaveAttribute("aria-checked", "true");
  });

  it("underline, strikethrough and a palette colour apply to the selection; only the palette key is reported", async () => {
    const { onChange, user, selectAll, choose } = await setup();
    selectAll();
    await choose(/More formatting/, "Underline");
    await choose(/More formatting/, "Strikethrough");
    expect(marksOf(onChange)).toEqual(expect.arrayContaining(["underline", "strike"]));
    await user.click(screen.getByRole("button", { name: /Text color/ }));
    expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(1 + TEXT_COLORS.length);
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Teal" }));
    expect(lastDoc(onChange).content[0]!.content![0]!.marks).toContainEqual({ type: "textColor", attrs: { color: "teal" } });
    expect(JSON.stringify(lastDoc(onChange))).not.toMatch(/#[0-9a-f]{3,6}|style|class/i);
    expect(screen.getByRole("button", { name: "Text color: Teal" })).toBeInTheDocument();
    await choose(/Text color/, "Default color");
    expect(marksOf(onChange)).not.toContain("textColor");
  });

  it("lists toggle from the Lists menu, and the + menu adds a rule and a line break", async () => {
    const { editor, onChange, user, choose } = await setup();
    await choose(/^Lists/, "Bulleted list");
    expect(lastDoc(onChange).content[0]!.type).toBe("bulletList");
    await choose(/^Lists/, "Numbered list");
    expect(lastDoc(onChange).content[0]!.type).toBe("orderedList");
    expect(lastDoc(onChange).content[0]!.attrs).toBeUndefined();
    await choose(/^Lists/, "Numbered list");
    expect(lastDoc(onChange).content[0]!.type).toBe("paragraph");
    act(() => void editor.commands.focus("end"));
    await user.click(screen.getByRole("button", { name: "Insert more" }));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Horizontal rule", "Line breakShift+Enter"]);
    await user.click(screen.getByRole("menuitem", { name: /Line break/ }));
    expect(JSON.stringify(lastDoc(onChange))).toContain('"hardBreak"');
    await user.click(screen.getByRole("button", { name: "Insert more" }));
    await user.click(screen.getByRole("menuitem", { name: "Horizontal rule" }));
    expect(lastDoc(onChange).content.map((n) => n.type)).toContain("horizontalRule");
    expect(validateRichDocument(lastDoc(onChange)).ok).toBe(true);
  });

  it("a format chosen with only a cursor applies to the text typed next", async () => {
    const { editor, onChange, user } = await setup({ value: null });
    act(() => void editor.commands.focus());
    await user.click(screen.getByRole("button", { name: "Bold" }));
    expect(screen.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");
    act(() => void editor.commands.insertContent("next"));
    expect(lastDoc(onChange).content[0]!.content).toEqual([{ type: "text", text: "next", marks: [{ type: "bold" }] }]);
  });

  it("the keyboard shortcuts work: Ctrl+B, Ctrl+I, Ctrl+Alt+1/2/3 and Ctrl+K", async () => {
    const { box, onChange, selectAll } = await setup();
    selectAll();
    fireEvent.keyDown(box, { key: "b", code: "KeyB", keyCode: 66, ctrlKey: true });
    expect(marksOf(onChange)).toEqual(["bold"]);
    fireEvent.keyDown(box, { key: "i", code: "KeyI", keyCode: 73, ctrlKey: true });
    expect(marksOf(onChange)).toEqual(["bold", "italic"]);
    for (const level of [1, 2, 3]) {
      fireEvent.keyDown(box, { key: String(level), code: `Digit${level}`, keyCode: 48 + level, ctrlKey: true, altKey: true });
      expect(lastDoc(onChange).content[0]).toMatchObject({ type: "heading", attrs: { level } });
    }
    fireEvent.keyDown(box, { key: "k", code: "KeyK", keyCode: 75, ctrlKey: true });
    expect(await screen.findByRole("dialog", { name: "Insert link" })).toBeInTheDocument();
  });

  it("the toolbar follows the selection", async () => {
    const { editor } = await setup({
      value: {
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Head" }] },
          { type: "paragraph", content: [{ type: "text", text: "strong", marks: [{ type: "bold" }, { type: "textColor", attrs: { color: "red" } }] }] },
          { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "dot" }] }] }] },
        ],
      },
    });
    const at = (needle: string) =>
      act(() => {
        let pos = 0;
        editor.state.doc.descendants((n, p) => {
          if (n.isText && n.text === needle) pos = p + 2;
        });
        editor.commands.setTextSelection(pos);
      });
    at("Head");
    expect(screen.getByRole("button", { name: "Text style: Heading 2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "false");
    at("strong");
    expect(screen.getByRole("button", { name: "Text style: Paragraph" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Text color: Red" })).toBeInTheDocument();
    at("dot");
    await userEvent.click(screen.getByRole("button", { name: "Lists" }));
    expect(screen.getByRole("menuitemcheckbox", { name: /Bulleted list/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("menuitemcheckbox", { name: /Numbered list/ })).toHaveAttribute("aria-checked", "false");
  });

  const ALIGNED: RichDoc = {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2, textAlign: "center" }, content: [{ type: "text", text: "Head" }] },
      { type: "paragraph", attrs: { textAlign: "right" }, content: [{ type: "text", text: "to the right" }] },
      { type: "paragraph", attrs: { textAlign: "justify" }, content: [{ type: "text", text: "justified" }] },
      { type: "paragraph", content: [{ type: "text", text: "plain" }] },
      { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "dot" }] }] }] },
    ],
  };
  const aligns = (doc: RichDoc) => doc.content.map((n) => n.attrs?.textAlign ?? null);
  const cursorIn = (editor: Editor, needle: string) =>
    act(() => {
      let at = 0;
      editor.state.doc.descendants((n, p) => {
        if (n.isText && n.text === needle) at = p + 2;
      });
      editor.commands.setTextSelection(at);
    });

  it("each alignment applies to the selected paragraphs and headings, not to lists; left is not stored", async () => {
    const { onChange, user, selectAll } = await setup({ value: { type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Head" }] }, ...ALIGNED.content.slice(3)] } });
    selectAll();
    for (const [item, value] of [["Align center", "center"], ["Align right", "right"], ["Justify", "justify"]] as const) {
      await user.click(screen.getByRole("button", { name: /^Alignment/ }));
      await user.click(screen.getByRole("menuitemcheckbox", { name: new RegExp(`^${item}`) }));
      expect(aligns(lastDoc(onChange))).toEqual([value, value, null]);
      expect(JSON.stringify(lastDoc(onChange).content[2])).not.toContain("textAlign");
      expect(validateRichDocument(lastDoc(onChange)).ok).toBe(true);
    }
    await user.click(screen.getByRole("button", { name: /^Alignment/ }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^Align left/ }));
    expect(JSON.stringify(lastDoc(onChange))).not.toContain("textAlign");
    expect(lastDoc(onChange).content[0]!.attrs).toEqual({ level: 2 });
  });

  it("the alignment menu shows the value at the cursor or selection, and is off inside a list", async () => {
    const { editor, user, selectAll } = await setup({ value: ALIGNED });
    for (const [needle, label, icon] of [["Head", "Center", "center"], ["to the right", "Right", "right"], ["justified", "Justify", "justify"], ["plain", "Left", "left"]] as const) {
      cursorIn(editor, needle);
      const button = screen.getByRole("button", { name: `Alignment: ${label}` });
      expect(button.querySelector(`[data-align-icon="${icon}"]`)).not.toBeNull();
      expect(button.getAttribute("title")).toContain("Ctrl/Cmd+Shift+L, E, R, J");
    }
    cursorIn(editor, "to the right");
    await user.click(screen.getByRole("button", { name: "Alignment: Right" }));
    expect(screen.getByRole("menuitemcheckbox", { name: /^Align right/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("menuitemcheckbox", { name: /^Align center/ })).toHaveAttribute("aria-checked", "false");
    await user.keyboard("{Escape}");
    selectAll();
    expect(screen.getByRole("button", { name: "Alignment: Mixed" })).toBeEnabled();
    cursorIn(editor, "dot");
    expect(screen.getByRole("button", { name: /^Alignment/ })).toBeDisabled();
  });

  it("the shortcuts Ctrl+Shift+L, E, R and J align, and are taken even inside a list", async () => {
    const { editor, box, onChange } = await setup({ value: ALIGNED });
    // fireEvent returns false when the default action was prevented
    const press = (letter: string) => fireEvent.keyDown(box, { key: letter, code: `Key${letter}`, keyCode: letter.charCodeAt(0), ctrlKey: true, shiftKey: true });
    cursorIn(editor, "plain");
    for (const [letter, value] of [["E", "center"], ["R", "right"], ["J", "justify"]] as const) {
      expect(press(letter), `${letter} is prevented`).toBe(false);
      expect(lastDoc(onChange).content[3]!.attrs).toEqual({ textAlign: value });
    }
    press("L");
    expect(lastDoc(onChange).content[3]!.attrs).toBeUndefined();
    cursorIn(editor, "dot");
    expect(press("R")).toBe(false);
    expect(JSON.stringify(editor.getJSON().content![4])).not.toContain('"textAlign":"right"');
  });

  it("round trip keeps alignment, drops a stored left, and a list made from an aligned paragraph loses it", async () => {
    const { editor, onChange, choose } = await setup({ value: ALIGNED });
    expect(normalizeEditorDoc(editor.getJSON() as RichDoc)).toEqual(ALIGNED);
    expect(validateRichDocument(ALIGNED).ok).toBe(true);
    act(() => void editor.commands.setContent({ type: "doc", content: [{ type: "paragraph", attrs: { textAlign: "left" }, content: [{ type: "text", text: "a" }] }] }));
    expect(JSON.stringify(normalizeEditorDoc(editor.getJSON() as RichDoc))).not.toContain("textAlign");
    act(() => void editor.commands.setContent(ALIGNED));
    cursorIn(editor, "to the right");
    await choose(/^Lists/, "Bulleted list");
    expect(JSON.stringify(editor.getJSON())).not.toContain('"textAlign":"right"');
    expect(validateRichDocument(lastDoc(onChange)).ok).toBe(true);
  });

  it("pasted alignment is kept only for the allowed values, as a class and never a style", async () => {
    const { editor, box, onChange } = await setup({ value: null });
    act(() => void editor.commands.focus());
    // the first and last pasted blocks join the paragraph at the cursor, so the aligned ones sit in the middle
    act(() => void editor.view.pasteHTML('<p>first</p><p style="text-align:center">mid</p><p style="text-align:end">far</p><p>last</p>'));
    expect(aligns(lastDoc(onChange))).toEqual([null, "center", null, null]);
    expect(box.querySelector('p[data-align="center"]')).toHaveClass("text-center");
    expect(box.querySelector("p[style]")).toBeNull();
  });

  it("the alignment menu works with the keyboard and has no axe violations", async () => {
    const { editor, user, onChange, container } = await setup({ value: ALIGNED });
    cursorIn(editor, "plain");
    screen.getByRole("button", { name: "Alignment: Left" }).focus();
    await user.keyboard("{Enter}");
    const items = screen.getAllByRole("menuitemcheckbox");
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveFocus();
    await expectNoA11yViolations(container);
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(lastDoc(onChange).content[3]!.attrs).toEqual({ textAlign: "right" });
  });

  const PICTURE: RichDoc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Look" }] }, { type: "image", attrs: { attachmentId: "12", alt: "poster" } }] };
  const selectImage = (editor: Editor) =>
    act(() => {
      let at = -1;
      editor.state.doc.descendants((n, p) => {
        if (n.type.name === "image") at = p;
      });
      editor.commands.setNodeSelection(at);
    });

  it("shows the image itself, through the read-only image component, keeping its shape", async () => {
    const load = vi.fn(async () => new Blob(["x"], { type: "image/png" }));
    const { box, onChange } = await setup({ value: PICTURE, loadImage: load });
    const img = await within(box).findByRole("img", { name: "poster" });
    expect(img).toHaveClass("block", "h-auto", "w-auto", "max-w-full", "max-h-96", "mx-auto");
    expect(load).toHaveBeenCalledWith("12");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("a selected image is aligned left, center or right from the menu and the shortcuts; center is not stored", async () => {
    const load = vi.fn(async () => new Blob(["x"], { type: "image/png" }));
    const { editor, box, user, onChange } = await setup({ value: PICTURE, loadImage: load });
    await within(box).findByRole("img", { name: "poster" });
    selectImage(editor);
    const menu = () => screen.getByRole("button", { name: /^Alignment/ });
    expect(menu()).toHaveAccessibleName("Alignment: Center");
    await user.click(menu());
    expect(screen.getAllByRole("menuitemcheckbox").map((i) => i.textContent?.replace(/Ctrl.*$/, "").replace("\u2713", ""))).toEqual(["Align left", "Align center", "Align right"]);
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^Align right/ }));
    expect(lastDoc(onChange).content[1]!.attrs).toEqual({ attachmentId: "12", alt: "poster", textAlign: "right" });
    expect(menu()).toHaveAccessibleName("Alignment: Right");
    await waitFor(() => expect(within(box).getByRole("img", { name: "poster" })).toHaveClass("ml-auto"));
    fireEvent.keyDown(box, { key: "L", code: "KeyL", keyCode: 76, ctrlKey: true, shiftKey: true });
    expect(lastDoc(onChange).content[1]!.attrs!.textAlign).toBe("left");
    fireEvent.keyDown(box, { key: "J", code: "KeyJ", keyCode: 74, ctrlKey: true, shiftKey: true });
    expect(lastDoc(onChange).content[1]!.attrs!.textAlign).toBe("left");
    fireEvent.keyDown(box, { key: "E", code: "KeyE", keyCode: 69, ctrlKey: true, shiftKey: true });
    expect(lastDoc(onChange).content[1]!.attrs).toEqual({ attachmentId: "12", alt: "poster" });
    expect(lastDoc(onChange).content[0]!.attrs).toBeUndefined();
    expect(load).toHaveBeenCalledTimes(1);
    expect(validateRichDocument(lastDoc(onChange), { imageIds: new Set(["12"]) }).ok).toBe(true);
  });

  it("round trip keeps the alignment of an image", async () => {
    const doc: RichDoc = { type: "doc", content: [{ type: "image", attrs: { attachmentId: "12", alt: "poster", textAlign: "left" } }, { type: "paragraph", content: [{ type: "text", text: "after" }] }] };
    const { editor } = await setup({ value: doc });
    expect(normalizeEditorDoc(editor.getJSON() as RichDoc)).toEqual(doc);
  });

  it("shows the muted placeholder only while empty", async () => {
    const { editor, box } = await setup({ value: null });
    expect(screen.getByTestId("editor-placeholder")).toHaveTextContent("Type your description here...");
    expect(screen.getByTestId("editor-placeholder").className).toContain("text-text-muted");
    expect(box).toHaveAttribute("aria-placeholder", "Type your description here...");
    act(() => void editor.commands.insertContent("x"));
    expect(screen.queryByTestId("editor-placeholder")).not.toBeInTheDocument();
  });

  it("round trip: a stored description loads and is reported back unchanged", async () => {
    const { editor, onChange } = await setup({ value: FULL });
    expect(normalizeEditorDoc(editor.getJSON() as RichDoc)).toEqual(FULL);
    expect(onChange).not.toHaveBeenCalled();
    expect(validateRichDocument(FULL, { imageIds: new Set(["12"]) }).ok).toBe(true);
  });

  it("round trip: every accepted case of the shared vectors keeps its blocks and text", async () => {
    const cases = (JSON.parse(readFileSync("../specs/007-activity-management/samples/rich-doc-cases.json", "utf8")) as { cases: { name: string; valid: boolean; doc: RichDoc }[] }).cases;
    const { editor } = await setup();
    const shape = (nodes: RichNode[] | undefined): unknown[] => (nodes ?? []).map((n) => [n.type, n.text ?? "", (n.marks ?? []).map((m) => `${m.type}:${m.attrs?.color ?? m.attrs?.href ?? ""}`).sort(), shape(n.content)]);
    // the editor joins neighbouring texts with equal marks and drops nothing else
    const text = (nodes: RichNode[] | undefined): string => (nodes ?? []).map((n) => (n.text ?? "") + text(n.content)).join("");
    for (const c of cases.filter((x) => x.valid && x.doc.content.length > 0)) {
      act(() => void editor.commands.setContent(c.doc));
      const out = normalizeEditorDoc(editor.getJSON() as RichDoc);
      expect(text(out.content), c.name).toBe(text(c.doc.content));
      expect(shape(out.content).length, c.name).toBe(shape(c.doc.content).length);
    }
  });

  it("an invalid link is refused with a message, nothing is applied and the text stays; https is applied and can be removed", async () => {
    const { box, onChange, user, selectAll } = await setup();
    selectAll();
    await user.click(screen.getByRole("button", { name: "Insert link" }));
    const input = screen.getByLabelText("Link address (https only)");
    for (const bad of ["http://example.com", "javascript:alert(1)", "data:text/html,x"]) {
      await user.clear(input);
      await user.type(input, bad);
      await user.click(screen.getByRole("button", { name: "Apply" }));
      expect(screen.getByRole("alert")).toHaveTextContent("https://");
    }
    expect(onChange).not.toHaveBeenCalled();
    expect(box).toHaveTextContent("Hello world");
    await user.clear(input);
    await user.type(input, "https://example.com/a{Enter}");
    expect(lastDoc(onChange).content[0]!.content![0]!.marks).toEqual([{ type: "link", attrs: { href: "https://example.com/a" } }]);
    expect(screen.queryByRole("dialog", { name: "Insert link" })).not.toBeInTheDocument();
    selectAll();
    await user.click(screen.getByRole("button", { name: "Insert link" }));
    expect(screen.getByLabelText("Link address (https only)")).toHaveValue("https://example.com/a");
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(marksOf(onChange)).toEqual([]);
  });

  it("with only a cursor, an applied address becomes the linked text", async () => {
    const { editor, onChange, user } = await setup({ value: null });
    act(() => void editor.commands.focus());
    await user.click(screen.getByRole("button", { name: "Insert link" }));
    await user.type(screen.getByLabelText("Link address (https only)"), "https://example.com{Enter}");
    expect(lastDoc(onChange).content[0]!.content).toEqual([{ type: "text", text: "https://example.com", marks: [{ type: "link", attrs: { href: "https://example.com" } }] }]);
  });

  it("pasted content that is not allowed is stripped with a message; the text is kept and the server would accept the result", async () => {
    const { editor, onChange } = await setup({ value: null });
    act(() => void editor.commands.focus());
    act(() => {
      editor.view.pasteHTML(
        '<h5>Small</h5><table><tr><td>cell</td></tr></table><p style="color:#ff0000;font-family:x">red <a href="http://example.com">old link</a></p><script>alert(1)</script><iframe src="https://x"></iframe><div data-attachment-id="999">foreign</div><img src="https://example.com/x.png"><pre><code>code</code></pre>',
      );
    });
    expect(screen.getByRole("alert")).toHaveTextContent(PASTE_NOTICE);
    const doc = lastDoc(onChange);
    const json = JSON.stringify(doc);
    for (const kept of ["Small", "cell", "red ", "old link", "code"]) expect(json, kept).toContain(kept);
    expect(json).not.toMatch(/table|script|iframe|alert\(1\)|ff0000|http:\/\/|999|"src"/);
    expect(validateRichDocument(doc).ok).toBe(true);
  });

  it("the whole toolbar is reachable with the keyboard; a menu opens, moves with arrows and closes with Escape", async () => {
    const { user } = await setup({ onUploadImage: vi.fn() });
    const reached: string[] = [];
    for (let i = 0; i < 10; i++) {
      await user.tab();
      reached.push(document.activeElement!.getAttribute("aria-label")!);
      expect(document.activeElement!.closest("[role=toolbar]")).not.toBeNull();
    }
    expect(reached).toEqual(["Text style: Paragraph", "Bold", "Italic", "More formatting", "Text color: Default", "Lists", "Alignment: Left", "Insert link", "Insert image", "Insert more"]);
    for (const el of [screen.getByRole("button", { name: "Bold" }), screen.getByRole("button", { name: "Lists" })]) expect(el.className).toContain("focus-visible:outline");
    const more = screen.getByRole("button", { name: "Insert more" });
    await user.keyboard("{Enter}");
    const items = screen.getAllByRole("menuitem");
    expect(items[0]).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(items[1]).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(more).toHaveFocus();
  });

  it("an open menu and the link box have no axe violations", async () => {
    const { container, user } = await setup();
    await user.click(screen.getByRole("button", { name: /Text color/ }));
    await expectNoA11yViolations(container);
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Insert link" }));
    await expectNoA11yViolations(container);
  });

  it("an image is an attachment id (no address); the button uploads, inserts and counts, and stops at the cap", async () => {
    const upload = vi.fn(async () => ({ attachmentId: "12", alt: "poster" }));
    const { onChange, rerender, user } = await setup({ onUploadImage: upload, imageCount: 1, maxImages: 2 });
    expect(screen.getByTestId("image-count")).toHaveTextContent("1 of 2 images");
    expect(screen.getByLabelText("Insert image")).toHaveAttribute("accept", "image/png,image/jpeg,image/webp");
    await user.upload(screen.getByLabelText("Insert image"), new File([new Uint8Array([1])], "p.png", { type: "image/png" }));
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(JSON.stringify(lastDoc(onChange))).toContain('"attachmentId":"12"'));
    expect(JSON.stringify(lastDoc(onChange))).not.toContain("src");
    rerender(<RichTextEditor value={DOC} onChange={onChange} label="Description" onUploadImage={upload} imageCount={2} maxImages={2} />);
    await waitFor(() => expect(screen.getByLabelText("Insert image")).toBeDisabled());
  });

  it("a failed image upload says why, inserts nothing and keeps the text", async () => {
    const upload = vi.fn(async () => {
      throw new Error("The file is over 10 MB");
    });
    const { box, onChange, user } = await setup({ onUploadImage: upload });
    await user.upload(screen.getByLabelText("Insert image"), new File([new Uint8Array([1])], "p.png", { type: "image/png" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The file is over 10 MB");
    expect(onChange).not.toHaveBeenCalled();
    expect(box).toHaveTextContent("Hello world");
  });

  it("a disabled editor cannot be formatted", async () => {
    await setup({ disabled: true });
    expect(screen.getByRole("button", { name: "Bold" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Text style/ })).toBeDisabled();
  });

  it("when a part cannot be rendered, an error with retry shows instead of a blank area", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    let broken = true;
    function Part() {
      if (broken) throw new Error("boom");
      return <p>back again</p>;
    }
    function Host() {
      const [n, setN] = useState(0);
      return (
        <RenderBoundary what="The editor" onRetry={() => setN(n + 1)}>
          <Part />
        </RenderBoundary>
      );
    }
    render(<Host />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("The editor could not be shown. Your text is kept.");
    broken = false;
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(screen.getByText("back again")).toBeInTheDocument();
    error.mockRestore();
  });
});
