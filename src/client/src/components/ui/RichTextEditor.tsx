"use client";

import { useTranslations } from "next-intl";
import { lazy, Suspense, useState } from "react";
import { RenderBoundary } from "@/components/ui/RenderBoundary";
import { Skeleton } from "@/components/ui/Skeleton";
import type { RichTextEditorProps } from "@/components/ui/RichTextEditorImpl";

const load = () => lazy(() => import("@/components/ui/RichTextEditorImpl"));

/**
 * The rich-text writing area, loaded on demand: the Tiptap code is a separate chunk, fetched only when a page that writes a description or an
 * announcement renders it (D-049). While it loads a placeholder box shows; if it cannot load or render, an error with a retry, never a blank
 * area. Pages that only read use `RichTextView`.
 */
export function RichTextEditor(props: RichTextEditorProps) {
  const t = useTranslations("ui");
  const [Editor, setEditor] = useState(load);
  return (
    <RenderBoundary what={t("theEditor")} onRetry={() => setEditor(load)}>
      <Suspense
        fallback={
          <div role="status" aria-label={t("loadingEditor")}>
            <Skeleton className="h-72 w-full" />
          </div>
        }
      >
        <Editor {...props} />
      </Suspense>
    </RenderBoundary>
  );
}

export type { RichTextEditorProps };
