"use client";

import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import { EditorContent, Mark, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type Editor, type ReactNodeViewProps } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useTranslations } from "next-intl";
import en from "@/messages/en.json";
import { msg } from "@/i18n/message";
import { useMessage } from "@/i18n/useMessage";
import { createContext, useContext, useId, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { RichImage, type ImageLoader } from "@/components/ui/RichTextView";
import { ALIGN_KEY, applyAlign, canJustify, currentAlign, TextAlignment } from "@/components/ui/rich-text-align";
import { TOOL_CLASS, ToolMenu } from "@/components/ui/ToolMenu";
import { cn } from "@/libs/cn";
import { imageIdsOf, isHttpsUrl, isTextColor, normalizeEditorDoc, TEXT_COLOR_CLASS, TEXT_ALIGN_LABEL, TEXT_ALIGNS, TEXT_COLOR_LABEL, TEXT_COLORS, type RichDoc, type TextAlign, type TextColor } from "@/libs/rich-document";

export interface RichTextEditorProps {
  /** The document to start from (the editor is not controlled after that). */
  value: RichDoc | null;
  onChange: (doc: RichDoc) => void;
  /** Accessible name of the writing area. */
  label: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** With it, the toolbar shows an image button; it uploads the file as an inline attachment and returns its id (T126). */
  onUploadImage?: (file: File) => Promise<{ attachmentId: string; alt?: string }>;
  /** Fetches an image of the document so the writing area shows it; without it a labelled block stands for the image. */
  loadImage?: ImageLoader;
  /** Shown beside the image button and disables it at the cap (T127). */
  imageCount?: number;
  maxImages?: number;
  /** Hands the editor to a caller that needs commands (tests). */
  onReady?: (editor: Editor) => void;
}

/** The English wording of the notice shown after a paste lost formatting. */
export const PASTE_NOTICE = en.richText.pasteNotice;

/** A link keeps only its address: no `target`, `rel` or `class` is stored (D-047); the view adds `rel` and `target` when it renders. */
const HttpsLink = Link.extend({
  addAttributes() {
    return { href: { default: null } };
  },
});

/** A text colour is one of eight palette keys (D-091). Pasted colours of other pages are not read. */
const TextColorMark = Mark.create({
  name: "textColor",
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute("data-color"),
        renderHTML: (attrs: Record<string, unknown>) => (isTextColor(attrs.color) ? { "data-color": attrs.color, class: TEXT_COLOR_CLASS[attrs.color] } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-color]", getAttrs: (el) => (isTextColor((el as HTMLElement).getAttribute("data-color")) ? null : false) }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", HTMLAttributes, 0];
  },
});

const ImageLoaderContext = createContext<ImageLoader | undefined>(undefined);

/** The writing area shows an image through the same component as the read-only pages, so size, shape and alignment are the same (D-097). */
function EditorImage({ node, selected }: ReactNodeViewProps) {
  const loadImage = useContext(ImageLoaderContext);
  const id = String(node.attrs.attachmentId);
  const alt = (node.attrs.alt as string | null) ?? undefined;
  const t = useTranslations("richText");
  return (
    <NodeViewWrapper data-attachment-id={id} className={cn("rounded-lg", selected && "ring-2 ring-focus-ring")}>
      <RichImage attachmentId={id} alt={alt} align={node.attrs.textAlign} loadImage={loadImage} missingImageLabel={alt ? t("imageWithAlt", { id, alt }) : t("image", { id })} />
    </NodeViewWrapper>
  );
}

/** An image is an attachment id, never an address (D-048). Copied to the clipboard it is a block that carries the id. */
const AttachmentImage = Image.extend({
  addNodeView() {
    return ReactNodeViewRenderer(EditorImage);
  },
  addAttributes() {
    return { attachmentId: { default: null }, alt: { default: null } };
  },
  parseHTML() {
    return [{ tag: "div[data-attachment-id]", getAttrs: (el) => ({ attachmentId: (el as HTMLElement).getAttribute("data-attachment-id"), alt: (el as HTMLElement).getAttribute("data-alt") }) }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const alt = node.attrs.alt as string | null;
    return ["div", { "data-align": HTMLAttributes["data-align"] as string | undefined, "data-attachment-id": String(node.attrs.attachmentId), "data-alt": alt ?? "", class: "rounded-lg border border-dashed border-border-subtle px-3 py-2 text-sm text-text-muted" }, `Image ${String(node.attrs.attachmentId)}${alt ? `: ${alt}` : ""}`];
  },
});

const NOT_ALLOWED = "table, iframe, script, style, video, audio, img, pre, code, blockquote, h4, h5, h6, input, button, form, font";

/**
 * What pasted HTML loses: the editor's schema keeps only the allowed elements by itself; this finds out whether anything will be dropped, so
 * the writer is told, and removes images that belong to another activity (their ids would be refused on save).
 */
export function cleanPastedHtml(html: string, ownImageIds: ReadonlySet<string>): { html: string; removed: boolean } {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  let removed = parsed.body.querySelector(NOT_ALLOWED) !== null;
  parsed.body.querySelectorAll("a[href]").forEach((a) => {
    if (!isHttpsUrl(a.getAttribute("href"))) removed = true;
  });
  parsed.body.querySelectorAll("[data-attachment-id]").forEach((el) => {
    if (!ownImageIds.has(el.getAttribute("data-attachment-id") ?? "")) {
      el.remove();
      removed = true;
    }
  });
  return { html: parsed.body.innerHTML, removed };
}

const EDITOR_CLASS =
  "min-h-60 space-y-2 p-4 text-[0.9375rem] leading-relaxed text-text outline-none break-words [&_p]:min-h-[1.5em] [&_h1]:text-2xl [&_h1]:font-semibold [&_h1]:text-heading [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-heading [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-heading [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_a]:text-primary [&_a]:underline [&_hr]:my-3 [&_hr]:border-divider";

function Toggle({ label, shortcut, active, onClick, disabled, children }: { label: string; shortcut: string; active: boolean; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} aria-pressed={active} title={`${label} (${shortcut.replace("Ctrl", "Ctrl/Cmd")})`} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick} className={cn(TOOL_CLASS, active && "bg-info-surface text-primary")}>
      {children}
    </button>
  );
}

const ALIGN_LINES: Record<TextAlign, [number, number][]> = {
  left: [[2, 14], [2, 10], [2, 14], [2, 10]],
  center: [[2, 14], [4, 12], [2, 14], [4, 12]],
  right: [[2, 14], [6, 14], [2, 14], [6, 14]],
  justify: [[2, 14], [2, 14], [2, 14], [2, 14]],
};

function AlignIcon({ align }: { align: TextAlign }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" data-align-icon={align} className="size-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      {ALIGN_LINES[align].map(([from, to], i) => (
        <line key={i} x1={from} x2={to} y1={3 + i * 3.4} y2={3 + i * 3.4} />
      ))}
    </svg>
  );
}

const Divider = () => <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-border-subtle" />;

function LinkPopover({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [href, setHref] = useState(() => (editor.getAttributes("link").href as string | undefined) ?? "");
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("richText");
  const tm = useMessage();
  const id = useId();

  function apply(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    const url = href.trim();
    if (!isHttpsUrl(url)) {
      setError(msg("richText.httpsError"));
      return;
    }
    const chain = editor.chain().focus().extendMarkRange("link");
    // with nothing selected and no link under the cursor, the address itself becomes the linked text
    if (editor.state.selection.empty && !editor.isActive("link")) chain.insertContent({ type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] }).run();
    else chain.setLink({ href: url }).run();
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-label={t("insertLink")}
      className="absolute left-2 right-2 top-full z-20 mt-1 max-w-md rounded-lg border border-border-subtle bg-surface p-3 shadow-card"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
          editor.commands.focus();
        }
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") apply(e);
      }}
    >
      <label htmlFor={id} className="text-xs font-medium text-text-muted">
        {t("linkAddress")}
      </label>
      <input id={id} autoFocus value={href} onChange={(e) => setHref(e.target.value)} placeholder="https://" aria-invalid={error ? true : undefined} className="mt-1 h-9 w-full rounded-md border border-border-subtle bg-surface px-2 text-sm text-text" />
      {error ? (
        <p role="alert" className="mt-1 text-xs text-danger">
          {tm(error)}
        </p>
      ) : null}
      <div className="mt-2 flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            editor.chain().focus().extendMarkRange("link").unsetLink().run();
            onClose();
          }}
        >
          {t("remove")}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={apply}>
          {t("apply")}
        </Button>
      </div>
    </div>
  );
}

/**
 * The writing area of a description or an announcement (spec 007 D-046, D-091, D-092): one box with a compact toolbar over a white canvas.
 * Text style (paragraph, headings 1 to 3), bold, italic, underline, strikethrough, one of eight text colours, lists, alignment, https links, inline
 * images, horizontal rule and line break: exactly what the server accepts. It is a separate chunk, loaded only where something is written
 * (`RichTextEditor`). The document it reports has only allowed attributes.
 */
export default function RichTextEditorImpl({ value, onChange, label, placeholder: given, disabled, invalid, onUploadImage, loadImage, imageCount = 0, maxImages, onReady }: RichTextEditorProps) {
  const t = useTranslations("richText");
  const tRoot = useTranslations();
  const tm = useMessage();
  const placeholder = given ?? t("placeholder");
  const [linkOpen, setLinkOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editable: !disabled,
    content: value ?? undefined,
    extensions: [
      StarterKit.configure({ link: false, codeBlock: false, blockquote: false, code: false, trailingNode: false, heading: { levels: [1, 2, 3] } }),
      HttpsLink.configure({ openOnClick: false, autolink: false, linkOnPaste: false, protocols: ["https"], isAllowedUri: (url) => isHttpsUrl(url) }),
      TextColorMark,
      TextAlignment,
      AttachmentImage,
    ],
    editorProps: {
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": label, "aria-placeholder": placeholder, ...(invalid ? { "aria-invalid": "true" } : {}), class: EDITOR_CLASS },
      handleKeyDown: (_view, event) => {
        if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
          event.preventDefault();
          setLinkOpen(true);
          return true;
        }
        return false;
      },
      transformPastedHTML: (html, view) => {
        const own = new Set<string>();
        view.state.doc.descendants((node) => {
          if (node.type.name === "image") own.add(String(node.attrs.attachmentId));
        });
        for (const id of imageIdsOf(value)) own.add(id);
        const out = cleanPastedHtml(html, own);
        setNotice(out.removed ? msg("richText.pasteNotice") : null);
        return out.html;
      },
    },
    onUpdate: ({ editor: e }) => onChange(normalizeEditorDoc(e.getJSON() as RichDoc)),
    onCreate: ({ editor: e }) => onReady?.(e),
  });

  if (!editor) return <div aria-busy="true" aria-label={t("loading", { label })} className="min-h-72 rounded-lg border border-border-subtle bg-surface" />;

  const atCap = maxImages !== undefined && imageCount >= maxImages;
  const level = ([1, 2, 3] as const).find((l) => editor.isActive("heading", { level: l }));
  const style = level ? t("heading", { level: String(level) }) : t("paragraph");
  const color = editor.getAttributes("textColor").color as TextColor | undefined;
  const run = () => editor.chain().focus();
  const align = currentAlign(editor.state);
  const alignName = align === "mixed" ? t("mixed") : tRoot(TEXT_ALIGN_LABEL[align ?? "left"]);

  async function pickImage(file: File | undefined) {
    if (!file || !onUploadImage || uploading) return;
    setNotice(null);
    setUploading(true);
    try {
      const out = await onUploadImage(file);
      editor?.chain().focus().insertContent({ type: "image", attrs: { attachmentId: out.attachmentId, alt: out.alt ?? null } }).run();
    } catch (error) {
      setNotice(error instanceof Error && error.message ? error.message : msg("richText.imageFailed"));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className={cn("rounded-lg border bg-surface focus-within:ring-2 focus-within:ring-focus-ring", invalid ? "border-danger" : "border-border-subtle")}>
      <div className="relative">
        <div role="toolbar" aria-label={t("formatting", { label })} className="flex min-h-9 flex-wrap items-center gap-0.5 border-b border-border-subtle px-1.5 py-0.5">
          <ToolMenu
            label={t("textStyle", { style })}
            tooltip={t("textStyleHint", { style })}
            disabled={disabled}
            active={Boolean(level)}
            trigger={
              <span className="flex items-baseline gap-1">
                <span className="font-semibold">Aa</span>
                <span className="text-xs text-text-muted">{level ? `H${level}` : t("paragraph")}</span>
              </span>
            }
            items={[
              { key: "p", label: t("paragraph"), shortcut: "Ctrl+Alt+0", checked: !level, onSelect: () => run().setParagraph().run() },
              ...([1, 2, 3] as const).map((l) => ({ key: `h${l}`, label: t("heading", { level: String(l) }), shortcut: `Ctrl+Alt+${l}`, checked: level === l, onSelect: () => run().setHeading({ level: l }).run() })),
            ]}
          />
          <Divider />
          <Toggle label={t("bold")} shortcut="Ctrl+B" active={editor.isActive("bold")} disabled={disabled} onClick={() => run().toggleBold().run()}>
            <span className="font-bold">B</span>
          </Toggle>
          <Toggle label={t("italic")} shortcut="Ctrl+I" active={editor.isActive("italic")} disabled={disabled} onClick={() => run().toggleItalic().run()}>
            <span className="font-serif italic">I</span>
          </Toggle>
          <Divider />
          <ToolMenu
            label={t("moreFormatting")}
            disabled={disabled}
            active={editor.isActive("underline") || editor.isActive("strike")}
            trigger={<span aria-hidden="true">…</span>}
            items={[
              { key: "underline", label: t("underline"), shortcut: "Ctrl+U", checked: editor.isActive("underline"), className: "underline", onSelect: () => run().toggleUnderline().run() },
              { key: "strike", label: t("strikethrough"), shortcut: "Ctrl+Shift+S", checked: editor.isActive("strike"), className: "line-through", onSelect: () => run().toggleStrike().run() },
            ]}
          />
          <Divider />
          <ToolMenu
            label={t("textColor", { color: color ? tRoot(TEXT_COLOR_LABEL[color]) : t("default") })}
            disabled={disabled}
            active={Boolean(color)}
            trigger={
              <span className="flex flex-col items-center leading-none">
                <span className={cn("font-semibold", color && TEXT_COLOR_CLASS[color])}>A</span>
                <span aria-hidden="true" className={cn("mt-0.5 h-1 w-4 rounded-sm bg-current", color ? TEXT_COLOR_CLASS[color] : "text-text")} />
              </span>
            }
            items={[
              { key: "default", label: t("defaultColor"), checked: !color, onSelect: () => run().unsetMark("textColor").run() },
              ...TEXT_COLORS.map((c) => ({
                key: c,
                label: tRoot(TEXT_COLOR_LABEL[c]),
                checked: color === c,
                adornment: <span aria-hidden="true" className={cn("size-3 rounded-full bg-current", TEXT_COLOR_CLASS[c])} />,
                onSelect: () => run().setMark("textColor", { color: c }).run(),
              })),
            ]}
          />
          <Divider />
          <ToolMenu
            label={t("lists")}
            disabled={disabled}
            active={editor.isActive("bulletList") || editor.isActive("orderedList")}
            trigger={<span aria-hidden="true">☰</span>}
            items={[
              { key: "bullet", label: t("bulleted"), shortcut: "Ctrl+Shift+8", checked: editor.isActive("bulletList"), onSelect: () => run().toggleBulletList().run() },
              { key: "ordered", label: t("numbered"), shortcut: "Ctrl+Shift+7", checked: editor.isActive("orderedList"), onSelect: () => run().toggleOrderedList().run() },
            ]}
          />
          <Divider />
          <ToolMenu
            label={t("alignment", { name: alignName })}
            tooltip={align === null ? t("noAlignment") : t("alignmentHint", { name: alignName })}
            disabled={disabled || align === null}
            active={align !== null && align !== "left"}
            trigger={<AlignIcon align={align === null || align === "mixed" ? "left" : align} />}
            items={TEXT_ALIGNS.filter((a) => a !== "justify" || canJustify(editor.state)).map((a) => ({
              key: a,
              label: t("alignAction", { align: a }),
              shortcut: `Ctrl/Cmd+Shift+${ALIGN_KEY[a]}`,
              checked: align === a,
              adornment: <AlignIcon align={a} />,
              onSelect: () => applyAlign(editor, a),
            }))}
          />
          <Divider />
          <Toggle label={t("insertLink")} shortcut="Ctrl+K" active={editor.isActive("link")} disabled={disabled} onClick={() => setLinkOpen((open) => !open)}>
            <span aria-hidden="true">🔗</span>
          </Toggle>
          {onUploadImage ? (
            <>
              <Divider />
              <label title={t("insertImageHint")} className={cn(TOOL_CLASS, "cursor-pointer focus-within:outline-2 focus-within:outline-focus-ring", (disabled || atCap || uploading) && "pointer-events-none opacity-50")}>
                <span aria-hidden="true">{uploading ? "…" : "🖼"}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  aria-label={t("insertImage")}
                  disabled={disabled || atCap || uploading}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    void pickImage(file);
                  }}
                />
              </label>
              {maxImages !== undefined ? (
                <span className="px-1 text-xs text-text-muted" data-testid="image-count">
                  {t("imageCount", { count: String(imageCount), max: String(maxImages) })}
                </span>
              ) : null}
            </>
          ) : null}
          <Divider />
          <ToolMenu
            label={t("insertMore")}
            disabled={disabled}
            trigger={<span aria-hidden="true">+</span>}
            items={[
              { key: "rule", label: t("rule"), onSelect: () => run().setHorizontalRule().run() },
              { key: "break", label: t("lineBreak"), shortcut: "Shift+Enter", onSelect: () => run().setHardBreak().run() },
            ]}
          />
        </div>
        {linkOpen ? <LinkPopover editor={editor} onClose={() => setLinkOpen(false)} /> : null}
      </div>
      {notice ? (
        <p role="alert" className="border-b border-border-subtle px-4 py-2 text-sm text-danger">
          {tm(notice)}
        </p>
      ) : null}
      <div className="relative">
        {editor.isEmpty ? (
          <p aria-hidden="true" data-testid="editor-placeholder" className="pointer-events-none absolute left-4 top-4 text-[0.9375rem] leading-relaxed text-text-muted">
            {placeholder}
          </p>
        ) : null}
        <ImageLoaderContext.Provider value={loadImage}>
          <EditorContent editor={editor} />
        </ImageLoaderContext.Provider>
      </div>
    </div>
  );
}
