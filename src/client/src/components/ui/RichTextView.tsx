"use client";

import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/libs/cn";
import { isHttpsUrl, type RichDoc, type RichMark, type RichNode } from "@/libs/rich-document";

/** Loads the bytes of an inline image by attachment id. The caller picks the manager or the student path; both go through `api.blob` with the token (D-074). */
export type ImageLoader = (attachmentId: string) => Promise<Blob>;

type Props = {
  doc: RichDoc | null | undefined;
  /** Without it, or when it fails, an image shows the "image removed" placeholder. */
  loadImage?: ImageLoader;
  className?: string;
};

type ImageState = { id: string; status: "loading" } | { id: string; status: "ready"; url: string } | { id: string; status: "removed" };

/**
 * An inline image. The file is fetched with the bearer token and shown through a blob URL; the URL is revoked when the image unmounts or its id
 * changes (D-074). A missing, deleted or failing image is a visible placeholder, never a broken icon.
 */
function RichImage({ attachmentId, alt, loadImage }: { attachmentId: string; alt?: string; loadImage?: ImageLoader }) {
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
    // eslint-disable-next-line @next/next/no-img-element -- a blob URL of a protected file, fetched with the token (D-074)
    return <img src={current.url} alt={alt ?? ""} className="my-3 max-h-96 max-w-full rounded-lg border border-divider" />;
  }
  return (
    <div role="img" aria-label={current.status === "loading" ? "Loading image" : "Image removed"} className="my-3 rounded-lg border border-dashed border-divider bg-skeleton/40 px-4 py-6 text-center text-sm text-text-muted">
      {current.status === "loading" ? "Loading image…" : "Image removed"}
    </div>
  );
}

function withMarks(text: string, marks: RichMark[] | undefined, key: string): ReactNode {
  let out: ReactNode = text;
  for (const mark of marks ?? []) {
    if (mark.type === "bold") out = <strong key={key}>{out}</strong>;
    else if (mark.type === "italic") out = <em key={key}>{out}</em>;
    else if (mark.type === "link" && isHttpsUrl(mark.attrs?.href)) {
      out = (
        <a key={key} href={mark.attrs!.href} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">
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

function Blocks({ nodes, prefix, loadImage }: { nodes: RichNode[] | undefined; prefix: string; loadImage?: ImageLoader }) {
  return (
    <>
      {(nodes ?? []).map((n, i) => {
        const key = `${prefix}.${i}`;
        switch (n.type) {
          case "paragraph":
            return (n.content ?? []).length === 0 ? <p key={key} className="min-h-[1.5em]" /> : <p key={key}><Inline nodes={n.content} prefix={key} /></p>;
          case "heading":
            return n.attrs?.level === 2 ? (
              <h3 key={key} className="mt-4 text-lg font-semibold text-heading"><Inline nodes={n.content} prefix={key} /></h3>
            ) : (
              <h4 key={key} className="mt-3 text-base font-semibold text-heading"><Inline nodes={n.content} prefix={key} /></h4>
            );
          case "bulletList":
            return <ul key={key} className="list-disc space-y-1 pl-6"><Blocks nodes={n.content} prefix={key} loadImage={loadImage} /></ul>;
          case "orderedList":
            return <ol key={key} start={n.attrs?.start} className="list-decimal space-y-1 pl-6"><Blocks nodes={n.content} prefix={key} loadImage={loadImage} /></ol>;
          case "listItem":
            return <li key={key}><Blocks nodes={n.content} prefix={key} loadImage={loadImage} /></li>;
          case "image":
            return n.attrs?.attachmentId ? <RichImage key={key} attachmentId={n.attrs.attachmentId} alt={n.attrs.alt} loadImage={loadImage} /> : null;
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
export function RichTextView({ doc, loadImage, className }: Props) {
  if (!doc || doc.content.length === 0) return null;
  return (
    <div data-testid="rich-text" className={cn("flex flex-col gap-3 text-[15px] leading-relaxed text-text break-words", className)}>
      <Blocks nodes={doc.content} prefix="n" loadImage={loadImage} />
    </div>
  );
}
