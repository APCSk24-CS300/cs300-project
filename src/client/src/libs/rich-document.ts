/**
 * The rich document of an activity description or an announcement (spec 007 D-046 to D-048): a Tiptap (ProseMirror) JSON document with a
 * small allowlist. The server checks it on every write; the renderer and the editor here use the same few node types.
 */

/** The eight text colours a document may use. The document stores the key; the colour itself is a theme token (D-091). */
export const TEXT_COLORS = ["gray", "red", "orange", "amber", "green", "teal", "blue", "purple"] as const;
export type TextColor = (typeof TEXT_COLORS)[number];
export const isTextColor = (v: unknown): v is TextColor => (TEXT_COLORS as readonly unknown[]).includes(v);

/** Message keys of the palette names (specs/009-i18n). */
export const TEXT_COLOR_LABEL = { gray: "richText.colors.gray", red: "richText.colors.red", orange: "richText.colors.orange", amber: "richText.colors.amber", green: "richText.colors.green", teal: "richText.colors.teal", blue: "richText.colors.blue", purple: "richText.colors.purple" } as const satisfies Record<TextColor, string>;
/** The class of each colour, written out so the styles are generated. The values are the `--color-rich-*` tokens of globals.css. */
export const TEXT_COLOR_CLASS: Record<TextColor, string> = {
  gray: "text-rich-gray", red: "text-rich-red", orange: "text-rich-orange", amber: "text-rich-amber",
  green: "text-rich-green", teal: "text-rich-teal", blue: "text-rich-blue", purple: "text-rich-purple",
};

/** The alignments of a paragraph or a heading (D-096). Left is the default and is not stored. */
export const TEXT_ALIGNS = ["left", "center", "right", "justify"] as const;
export type TextAlign = (typeof TEXT_ALIGNS)[number];
export const isTextAlign = (v: unknown): v is TextAlign => (TEXT_ALIGNS as readonly unknown[]).includes(v);
export const TEXT_ALIGN_LABEL = { left: "richText.align.left", center: "richText.align.center", right: "richText.align.right", justify: "richText.align.justify" } as const satisfies Record<TextAlign, string>;
/** A document value is only ever turned into one of these classes, never into a style string. */
export const ALIGN_CLASS: Record<TextAlign, string> = { left: "text-left", center: "text-center", right: "text-right", justify: "text-justify" };

/** The alignments of an image (D-097). Center is the default and is not stored. */
export const IMAGE_ALIGNS = ["left", "center", "right"] as const;
export type ImageAlign = (typeof IMAGE_ALIGNS)[number];
export const isImageAlign = (v: unknown): v is ImageAlign => (IMAGE_ALIGNS as readonly unknown[]).includes(v);
/** An image is a block of its own width, moved with its margins. */
export const IMAGE_ALIGN_CLASS: Record<ImageAlign, string> = { left: "mr-auto", center: "mx-auto", right: "ml-auto" };

export interface RichMark {
  type: "bold" | "italic" | "underline" | "strike" | "link" | "textColor";
  attrs?: { href?: string; color?: string };
}

export interface RichNode {
  type: string;
  attrs?: { level?: number; attachmentId?: string; alt?: string; start?: number; textAlign?: string };
  content?: RichNode[];
  text?: string;
  marks?: RichMark[];
}

export interface RichDoc {
  type: "doc";
  content: RichNode[];
}

/** An absolute https address, the only kind of link a document may carry (D-047). Anything else is shown as plain text. */
export function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2000 || !/^https:\/\//i.test(value) || /[\s\u0000-\u001f\u007f]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname !== "";
  } catch {
    return false;
  }
}

/** The text of a document, one line per block. Used to tell a blank document from a written one. */
export function plainTextOf(doc: RichDoc | null | undefined): string {
  if (!doc) return "";
  const lines: string[] = [];
  const inline = (n: RichNode): string => (n.type === "text" ? (n.text ?? "") : n.type === "hardBreak" ? "\n" : (n.content ?? []).map(inline).join(""));
  const block = (n: RichNode): void => {
    if (n.type === "paragraph" || n.type === "heading") lines.push((n.content ?? []).map(inline).join(""));
    else if (n.type === "bulletList" || n.type === "orderedList" || n.type === "listItem") (n.content ?? []).forEach(block);
  };
  doc.content.forEach(block);
  return lines.join("\n").trim();
}

/** True when the document has no text and no image. */
export function isBlankDoc(doc: RichDoc | null | undefined): boolean {
  if (!doc) return true;
  const hasImage = (nodes: RichNode[] | undefined): boolean => (nodes ?? []).some((n) => n.type === "image" || hasImage(n.content));
  return plainTextOf(doc) === "" && !hasImage(doc.content);
}

/** Plain text as a document, one paragraph per line. */
export function textToDoc(text: string): RichDoc {
  return {
    type: "doc",
    content: text.replace(/\r\n?/g, "\n").split("\n").map((line): RichNode => (line === "" ? { type: "paragraph" } : { type: "paragraph", content: [{ type: "text", text: line }] })),
  };
}

/**
 * Turns what the editor produces into the shape the server accepts: only the allowed attributes (an ordered list carries `type: null`, a link
 * `target`, `rel` and `class`), no empty `attrs` or `marks`. The server still checks every document and refuses anything else; this step only
 * removes what the editor adds by itself.
 */
export function normalizeEditorDoc(doc: RichDoc): RichDoc {
  const mark = (m: RichMark): RichMark =>
    m.type === "link" ? { type: "link", attrs: { href: m.attrs?.href } } : m.type === "textColor" ? { type: "textColor", attrs: { color: m.attrs?.color } } : { type: m.type };
  const node = (n: RichNode, inList: boolean): RichNode => {
    const out: RichNode = { type: n.type };
    if (n.type === "heading") out.attrs = { level: n.attrs?.level };
    else if (n.type === "orderedList" && typeof n.attrs?.start === "number" && n.attrs.start > 1) out.attrs = { start: n.attrs.start };
    else if (n.type === "image") {
      out.attrs = { attachmentId: n.attrs?.attachmentId };
      if (n.attrs?.alt) out.attrs.alt = n.attrs.alt;
      const place = n.attrs?.textAlign;
      if (isImageAlign(place) && place !== "center") out.attrs.textAlign = place;
    }
    // alignment: paragraphs and headings outside lists only; left is the default and is not stored
    const align = n.attrs?.textAlign;
    if ((n.type === "paragraph" || n.type === "heading") && !inList && isTextAlign(align) && align !== "left") out.attrs = { ...out.attrs, textAlign: align };
    if (n.type === "text") {
      out.text = n.text;
      if (n.marks && n.marks.length > 0) out.marks = n.marks.map(mark);
    }
    if (n.content && n.content.length > 0) out.content = n.content.map((child) => node(child, inList || n.type === "listItem"));
    return out;
  };
  const content = (doc.content ?? []).map((n) => node(n, false));
  // blank paragraphs at the end are only the cursor's resting place: they are not part of what was written
  while (content.length > 1 && content[content.length - 1]!.type === "paragraph" && !content[content.length - 1]!.content) content.pop();
  return { type: "doc", content };
}

/** The ids of the images a document uses, in order of appearance. */
export function imageIdsOf(doc: RichDoc | null | undefined): string[] {
  const ids: string[] = [];
  const walk = (nodes: RichNode[] | undefined) => {
    for (const n of nodes ?? []) {
      if (n.type === "image" && n.attrs?.attachmentId) ids.push(n.attrs.attachmentId);
      walk(n.content);
    }
  };
  walk(doc?.content);
  return ids;
}
