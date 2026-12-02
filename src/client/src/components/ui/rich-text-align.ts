import { Plugin } from "@tiptap/pm/state";
import type { EditorState } from "@tiptap/pm/state";
import type { Node as ProseNode } from "@tiptap/pm/model";
import { Extension, type Editor } from "@tiptap/react";
import { ALIGN_CLASS, isTextAlign, type TextAlign } from "@/libs/rich-document";

/** The stored form of an alignment: left is the default and is not stored. */
const stored = (value: unknown): Exclude<TextAlign, "left"> | null => (isTextAlign(value) && value !== "left" ? value : null);

/** Alignment is for paragraphs and headings; the paragraphs of a list keep the default (D-096). */
const alignable = (node: ProseNode, parent: ProseNode | null) => (node.type.name === "paragraph" || node.type.name === "heading") && parent?.type.name !== "listItem";

function selectedBlocks(state: EditorState): { node: ProseNode; pos: number }[] {
  const found: { node: ProseNode; pos: number }[] = [];
  const { from, to } = state.selection;
  state.doc.nodesBetween(from, to, (node, pos, parent) => {
    if (alignable(node, parent)) found.push({ node, pos });
  });
  return found;
}

/** The alignment of the selection: one value, "mixed", or null when nothing selected can be aligned. */
export function currentAlign(state: EditorState): TextAlign | "mixed" | null {
  const values = new Set(selectedBlocks(state).map(({ node }) => stored(node.attrs.textAlign) ?? "left"));
  if (values.size === 0) return null;
  return values.size === 1 ? [...values][0]! : "mixed";
}

export function applyAlign(editor: Editor, align: TextAlign): void {
  editor
    .chain()
    .focus()
    .command(({ state, tr }) => {
      for (const { node, pos } of selectedBlocks(state)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, textAlign: stored(align) });
      return true;
    })
    .run();
}

export const ALIGN_KEY: Record<TextAlign, string> = { left: "L", center: "E", right: "R", justify: "J" };

/**
 * The `textAlign` attribute of paragraphs and headings. It is shown with a fixed class, never a style string; pasted HTML is read only for the
 * four allowed values. The shortcuts are always taken, also where nothing can be aligned, so that Ctrl+Shift+R does not reload the page.
 */
export const TextAlignment = Extension.create({
  name: "textAlignment",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (el: HTMLElement) => stored(el.getAttribute("data-align") ?? el.style.textAlign),
            renderHTML: (attrs: Record<string, unknown>) => {
              const value = stored(attrs.textAlign);
              return value ? { "data-align": value, class: ALIGN_CLASS[value] } : {};
            },
          },
        },
      },
    ];
  },
  addKeyboardShortcuts() {
    const take = (align: TextAlign) => () => {
      applyAlign(this.editor, align);
      return true;
    };
    return { "Mod-Shift-l": take("left"), "Mod-Shift-e": take("center"), "Mod-Shift-r": take("right"), "Mod-Shift-j": take("justify") };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        // an aligned paragraph that is made into a list loses its alignment, as the stored document does
        appendTransaction: (transactions, _before, state) => {
          if (!transactions.some((t) => t.docChanged)) return null;
          const tr = state.tr;
          state.doc.descendants((node, pos, parent) => {
            if (parent?.type.name === "listItem" && node.type.name === "paragraph" && node.attrs.textAlign) tr.setNodeMarkup(pos, undefined, { ...node.attrs, textAlign: null });
          });
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});
