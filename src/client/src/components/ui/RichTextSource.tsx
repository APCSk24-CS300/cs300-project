"use client";

import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/Button";
import { RichTextView } from "@/components/ui/RichTextView";
import type { RichDoc } from "@/libs/rich-document";

/** One block per line, for reading. */
const onLines = (html: string) => html.replace(/(<(?:ul|ol|div)\b[^>]*>|<\/(?:p|h2|h3|h4|ul|ol|li|div)>|<hr\b[^>]*>)/g, "$1\n").trim();

/**
 * The HTML of a description, read only (spec 007 D-093). The document is rendered by the same read-only renderer into a hidden element and
 * its markup is read back as text: nothing here accepts HTML, and no string is ever put into the page as markup. Images appear as inert
 * elements with their attachment id, because their files have no public address.
 */
export function RichTextSource({ doc }: { doc: RichDoc }) {
  const t = useTranslations("richText");
  const [source, setSource] = useState("");
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const read = useCallback((node: HTMLDivElement | null) => {
    if (node) setSource(onLines(node.innerHTML));
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(source);
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div ref={read} hidden aria-hidden="true">
        <RichTextView doc={doc} imagesAsReference />
      </div>
      <pre tabIndex={0} aria-label={t("source")} className="max-h-96 min-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-border-subtle bg-surface-muted p-4 font-mono text-xs text-text">
        {source}
      </pre>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
          {t("copySource")}
        </Button>
        <p role="status" className="text-sm text-text-muted">
          {copied === "done" ? t("sourceCopied") : copied === "failed" ? t("sourceCopyFailed") : t("sourceHint")}
        </p>
      </div>
    </div>
  );
}
