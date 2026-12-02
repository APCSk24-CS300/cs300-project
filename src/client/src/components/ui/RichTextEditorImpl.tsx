"use client";

import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/libs/cn";
import { isHttpsUrl, normalizeEditorDoc, type RichDoc } from "@/libs/rich-document";

export interface RichTextEditorProps {
  /** The document to start from (the editor is not controlled after that). */
  value: RichDoc | null;
  onChange: (doc: RichDoc) => void;
  /** Accessible name of the writing area. */
  label: string;
  disabled?: boolean;
  invalid?: boolean;
  /** With it, the toolbar shows an image button; it uploads the file as an inline attachment and returns its id (T126). */
  onUploadImage?: (file: File) => Promise<{ attachmentId: string; alt?: string }>;
  /** Shown beside the image button and disables it at the cap (T127). */
  imageCount?: number;
  maxImages?: number;
  /** Hands the editor to a caller that needs commands (tests). */
  onReady?: (editor: Editor) => void;
}

/** A link keeps only its address: no `target`, `rel` or `class` is stored (D-047); the view adds `rel` and `target` when it renders. */
const HttpsLink = Link.extend({
  addAttributes() {
    return { href: { default: null } };
  },
});

/** An image is an attachment id, never an address (D-048). In the editor it shows as a labelled block; the reader view loads the file. */
const AttachmentImage = Image.extend({
  addAttributes() {
    return { attachmentId: { default: null }, alt: { default: null } };
  },
  parseHTML() {
    return [{ tag: "div[data-attachment-id]", getAttrs: (el) => ({ attachmentId: (el as HTMLElement).getAttribute("data-attachment-id"), alt: (el as HTMLElement).getAttribute("data-alt") }) }];
  },
  renderHTML({ node }) {
    const alt = node.attrs.alt as string | null;
    return ["div", { "data-attachment-id": String(node.attrs.attachmentId), "data-alt": alt ?? "", class: "my-2 rounded-lg border border-dashed border-divider px-3 py-2 text-sm text-text-muted" }, `Image ${String(node.attrs.attachmentId)}${alt ? `: ${alt}` : ""}`];
  },
});

function ToolButton({ label, active, onClick, disabled, children }: { label: string; active?: boolean; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active ?? false}
      title={label}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn("min-h-9 min-w-9 rounded-md border px-2 text-sm font-semibold transition-colors disabled:opacity-50", active ? "border-primary bg-primary/10 text-primary" : "border-divider text-text hover:bg-skeleton/60")}
    >
      {children}
    </button>
  );
}

/**
 * The writing area of a description or an announcement (spec 007 D-046, D-076): headings 2 and 3, bold, italic, bullet and numbered lists,
 * https links and inline images. Loaded only on the pages that edit (next/dynamic in `RichTextEditor`). StarterKit is cut down to the allowlist:
 * link and underline (Tiptap 3 adds both), code block, quote, strike, code and rule are off. The document it reports has only allowed attributes.
 */
export default function RichTextEditorImpl({ value, onChange, label, disabled, invalid, onUploadImage, imageCount = 0, maxImages, onReady }: RichTextEditorProps) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const linkId = useId();

  const editor = useEditor({
    immediatelyRender: false,
    editable: !disabled,
    content: value ?? undefined,
    extensions: [
      StarterKit.configure({ link: false, underline: false, codeBlock: false, blockquote: false, strike: false, code: false, horizontalRule: false, trailingNode: false, heading: { levels: [2, 3] } }),
      HttpsLink.configure({ openOnClick: false, autolink: false, linkOnPaste: false, protocols: ["https"], isAllowedUri: (url) => isHttpsUrl(url) }),
      AttachmentImage,
    ],
    editorProps: { attributes: { role: "textbox", "aria-multiline": "true", "aria-label": label, ...(invalid ? { "aria-invalid": "true" } : {}), class: "min-h-40 px-3 py-3 outline-none text-[15px] leading-relaxed text-text" } },
    onUpdate: ({ editor: e }) => onChange(normalizeEditorDoc(e.getJSON() as RichDoc)),
    onCreate: ({ editor: e }) => onReady?.(e),
  });

  if (!editor) return <div aria-busy="true" className="min-h-40 rounded-lg border border-divider" />;

  const atCap = maxImages !== undefined && imageCount >= maxImages;

  function applyLink(event: FormEvent) {
    event.preventDefault();
    if (href.trim() === "") {
      editor?.chain().focus().extendMarkRange("link").unsetLink().run();
      setLinkOpen(false);
      setLinkError(null);
      return;
    }
    if (!isHttpsUrl(href.trim())) {
      setLinkError("Use a full address that starts with https://");
      return;
    }
    editor?.chain().focus().extendMarkRange("link").setLink({ href: href.trim() }).run();
    setLinkOpen(false);
    setLinkError(null);
    setHref("");
  }

  async function pickImage(file: File | undefined) {
    if (!file || !onUploadImage || uploading) return;
    setImageError(null);
    setUploading(true);
    try {
      const out = await onUploadImage(file);
      editor?.chain().focus().insertContent({ type: "image", attrs: { attachmentId: out.attachmentId, alt: out.alt ?? null } }).run();
    } catch (error) {
      setImageError(error instanceof Error && error.message ? error.message : "The image could not be added.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className={cn("rounded-lg border bg-surface", invalid ? "border-danger" : "border-divider")}>
      <div role="toolbar" aria-label={`${label} formatting`} className="flex flex-wrap items-center gap-1.5 border-b border-divider p-2">
        <ToolButton label="Heading 2" active={editor.isActive("heading", { level: 2 })} disabled={disabled} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>H2</ToolButton>
        <ToolButton label="Heading 3" active={editor.isActive("heading", { level: 3 })} disabled={disabled} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>H3</ToolButton>
        <ToolButton label="Bold" active={editor.isActive("bold")} disabled={disabled} onClick={() => editor.chain().focus().toggleBold().run()}>B</ToolButton>
        <ToolButton label="Italic" active={editor.isActive("italic")} disabled={disabled} onClick={() => editor.chain().focus().toggleItalic().run()}><em>I</em></ToolButton>
        <ToolButton label="Bullet list" active={editor.isActive("bulletList")} disabled={disabled} onClick={() => editor.chain().focus().toggleBulletList().run()}>• List</ToolButton>
        <ToolButton label="Numbered list" active={editor.isActive("orderedList")} disabled={disabled} onClick={() => editor.chain().focus().toggleOrderedList().run()}>1. List</ToolButton>
        <ToolButton
          label="Link"
          active={editor.isActive("link")}
          disabled={disabled}
          onClick={() => {
            setHref((editor.getAttributes("link").href as string | undefined) ?? "");
            setLinkError(null);
            setLinkOpen((open) => !open);
          }}
        >
          Link
        </ToolButton>
        {onUploadImage ? (
          <>
            <label className={cn("inline-flex min-h-9 cursor-pointer items-center rounded-md border border-divider px-2 text-sm font-semibold text-text hover:bg-skeleton/60", (disabled || atCap || uploading) && "pointer-events-none opacity-50")}>
              {uploading ? "Adding…" : "Image"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                aria-label="Add an image"
                disabled={disabled || atCap || uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  void pickImage(file);
                }}
              />
            </label>
            {maxImages !== undefined ? (
              <span className="text-xs text-text-muted" data-testid="image-count">
                {imageCount} of {maxImages} images
              </span>
            ) : null}
          </>
        ) : null}
      </div>
      {linkOpen ? (
        <form onSubmit={applyLink} noValidate className="flex flex-wrap items-start gap-2 border-b border-divider p-2" aria-label="Add a link">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <label htmlFor={linkId} className="text-xs font-medium text-text-muted">
              Link address (https only)
            </label>
            <input id={linkId} value={href} onChange={(e) => setHref(e.target.value)} placeholder="https://" className="min-h-9 rounded-md border border-divider bg-surface px-2 text-sm text-text" aria-invalid={linkError ? true : undefined} />
            {linkError ? <p role="alert" className="text-xs text-danger">{linkError}</p> : null}
          </div>
          <Button type="submit" size="sm" variant="outline" className="mt-5">
            Apply
          </Button>
        </form>
      ) : null}
      {imageError ? <p role="alert" className="border-b border-divider px-3 py-2 text-sm text-danger">{imageError}</p> : null}
      <EditorContent editor={editor} />
    </div>
  );
}
