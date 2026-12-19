"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/libs/cn";
import { ALIGN_CLASS, IMAGE_ALIGN_CLASS, isHttpsUrl, isImageAlign, isTextAlign, isTextColor, TEXT_COLOR_CLASS, type RichDoc, type RichMark, type RichNode } from "@/libs/rich-document";

/** Loads the bytes of an inline image by attachment id. The caller picks the manager or the student path; both go through `api.blob` with the token (D-074). */
export type ImageLoader = (attachmentId: string) => Promise<Blob>;

type Props = {
  doc: RichDoc | null | undefined;
  /** Without it, or when it fails, an image shows a placeholder. */
  loadImage?: ImageLoader;
  /** What the placeholder says when an image cannot be shown. A preview of unsaved work says "Image not saved yet". */
  missingImageLabel?: string;
  /** For the HTML source: an image is an inert element carrying its attachment id, with no address and nothing fetched. */
  imagesAsReference?: boolean;
  className?: string;
};

type ImageState = { id: string; status: "loading" } | { id: string; status: "ready"; url: string } | { id: string; status: "removed" };

/**
 * An inline image. The file is fetched with the bearer token and shown through a blob URL; the URL is revoked when the image unmounts or its id
 * changes (D-074). A missing, deleted or failing image is a visible placeholder, never a broken icon.
 */
export function RichImage({ attachmentId, alt, align, loadImage, missingImageLabel: missing }: { attachmentId: string; alt?: string; align?: unknown; loadImage?: ImageLoader; missingImageLabel?: string }) {
  const t = useTranslations("richText");
  const missingImageLabel = missing ?? t("imageRemoved");
  const place = isImageAlign(align) ? align : "center";
  const [state, setState] = useState<ImageState>({ id: attachmentId, status: "loading" });
  useEffect(() => {
    let active = true;
    let url: string | null = null;
    (loadImage ? loadImage(attachmentId) : Promise.reject(new Error("no loader")))
      .then((blob) => {
        url = URL.createObjectURL(blob);
        if (active) setState({ id: attachmentId, status: "ready", url });
        else URL.revokeObjectURL(url);
      })
      .catch(() => {
        if (active) setState({ id: attachmentId, status: "removed" });
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [attachmentId, loadImage]);
  const current = state.id === attachmentId ? state : ({ id: attachmentId, status: "loading" } as ImageState);
  if (current.status === "ready") {
    // The image keeps its own size and shape: it only shrinks, to the width of the text or to the height limit. The wrapper is a plain
    // block, because a flex column (like the text itself) would stretch the image to its full width (D-097).
    return (
      <div className="my-3" data-image-align={place}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a blob URL of a protected file, fetched with the token (D-074) */}
        <img src={current.url} alt={alt ?? ""} loading="lazy" decoding="async" className={cn("block h-auto max-h-96 w-auto max-w-full rounded-2xl border border-divider", IMAGE_ALIGN_CLASS[place])} />
      </div>
    );
  }
  return (
    <div role="img" aria-label={current.status === "loading" ? t("imageLoading") : missingImageLabel} className="my-3 rounded-2xl border border-dashed border-divider bg-skeleton/40 px-4 py-6 text-center text-sm text-text-muted">
      {current.status === "loading" ? t("imageLoadingText") : missingImageLabel}
    </div>
  );
}

function withMarks(text: string, marks: RichMark[] | undefined, key: string): ReactNode {
  let out: ReactNode = text;
  for (const mark of marks ?? []) {
    if (mark.type === "bold") out = <strong key={key}>{out}</strong>;
    else if (mark.type === "underline") out = <u key={key}>{out}</u>;
    else if (mark.type === "strike") out = <s key={key}>{out}</s>;
    else if (mark.type === "textColor" && isTextColor(mark.attrs?.color)) {
      out = (
        <span key={key} data-color={mark.attrs!.color} className={TEXT_COLOR_CLASS[mark.attrs!.color as keyof typeof TEXT_COLOR_CLASS]}>
          {out}
        </span>
      );
    }
    else if (mark.type === "italic") out = <em key={key}>{out}</em>;
    else if (mark.type === "link" && isHttpsUrl(mark.attrs?.href)) {
      out = (
        <a key={key} href={mark.attrs!.href} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline underline-offset-2">
          {out}
        </a>
      );
    }
  }
  return out;
}

function Inline({ nodes, prefix }: { nodes: RichNode[] | undefined; prefix: string }) {
  return (
    <>
      {(nodes ?? []).map((n, i) => {
        const key = `${prefix}.${i}`;
        if (n.type === "text") return <span key={key}>{withMarks(n.text ?? "", n.marks, key)}</span>;
        if (n.type === "hardBreak") return <br key={key} />;
        return null;
      })}
    </>
  );
}

const alignClass = (value: unknown) => (isTextAlign(value) ? ALIGN_CLASS[value] : undefined);

type BlockOptions = { loadImage?: ImageLoader; missingImageLabel?: string; imagesAsReference?: boolean };

function Blocks({ nodes, prefix, options }: { nodes: RichNode[] | undefined; prefix: string; options: BlockOptions }) {
  return (
    <>
      {(nodes ?? []).map((n, i) => {
        const key = `${prefix}.${i}`;
        switch (n.type) {
          case "paragraph":
            return (n.content ?? []).length === 0 ? (
              <p key={key} className={cn("min-h-[1.5em]", alignClass(n.attrs?.textAlign))} />
            ) : (
              <p key={key} className={alignClass(n.attrs?.textAlign)}>
                <Inline nodes={n.content} prefix={key} />
              </p>
            );
          case "heading": {
            // the page title is the h1, so a heading of level 1 in a description is an h2, and so on down
            const content = <Inline nodes={n.content} prefix={key} />;
            const align = alignClass(n.attrs?.textAlign);
            if (n.attrs?.level === 1) return <h2 key={key} className={cn("mt-4 text-[1.625rem] leading-[1.25] font-extrabold text-heading", align)}>{content}</h2>;
            if (n.attrs?.level === 2) return <h3 key={key} className={cn("mt-4 text-[1.3125rem] leading-[1.3] font-extrabold text-heading", align)}>{content}</h3>;
            return <h4 key={key} className={cn("mt-3 text-[1.0625rem] leading-[1.35] font-bold text-heading", align)}>{content}</h4>;
          }
          case "horizontalRule":
            return <hr key={key} className="border-divider" />;
          case "bulletList":
            return <ul key={key} className="list-disc space-y-1.5 pl-6 marker:font-bold marker:text-primary"><Blocks nodes={n.content} prefix={key} options={options} /></ul>;
          case "orderedList":
            return <ol key={key} start={n.attrs?.start} className="list-decimal space-y-1.5 pl-6 marker:font-bold marker:text-primary"><Blocks nodes={n.content} prefix={key} options={options} /></ol>;
          case "listItem":
            return <li key={key}><Blocks nodes={n.content} prefix={key} options={options} /></li>;
          case "image":
            if (!n.attrs?.attachmentId) return null;
            if (options.imagesAsReference) {
              // eslint-disable-next-line @next/next/no-img-element -- source view only: an inert element without an address
              return <img key={key} data-attachment-id={n.attrs.attachmentId} alt={n.attrs.alt ?? ""} className={IMAGE_ALIGN_CLASS[isImageAlign(n.attrs.textAlign) ? n.attrs.textAlign : "center"]} />;
            }
            return <RichImage key={key} attachmentId={n.attrs.attachmentId} alt={n.attrs.alt} align={n.attrs.textAlign} loadImage={options.loadImage} missingImageLabel={options.missingImageLabel} />;
          default:
            return null;
        }
      })}
    </>
  );
}

/**
 * Read-only view of a rich document (spec 007 D-046 to D-048): a small React renderer for the allowed node types. It never builds HTML from
 * strings (no raw-HTML setter anywhere in the client, checked by a test), renders every link with `rel="noopener noreferrer"` and `target="_blank"`
 * whatever the document stores, shows only https links, and shows an image through the loader or a placeholder. The student pages of the
 * landing and registration group use this same component (D-078).
 */
export function RichTextView({ doc, loadImage, missingImageLabel, imagesAsReference, className }: Props) {
  if (!doc || doc.content.length === 0) return null;
  return (
    <div data-testid="rich-text" className={cn("flex flex-col gap-3 text-[0.96875rem] leading-[1.7] text-text break-words [&_strong]:text-heading", className)}>
      <Blocks nodes={doc.content} prefix="n" options={{ loadImage, missingImageLabel, imagesAsReference }} />
    </div>
  );
}
