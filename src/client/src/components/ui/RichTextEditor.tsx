"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/Skeleton";
import type { RichTextEditorProps } from "@/components/ui/RichTextEditorImpl";

/**
 * The rich-text writing area, loaded on demand (next/dynamic) so the Tiptap code is only in the first-load JS of nothing: it is fetched when
 * a page that edits a description or an announcement renders it (D-049, bundle gate T114). Pages that only read use `RichTextView`.
 */
export const RichTextEditor = dynamic<RichTextEditorProps>(() => import("@/components/ui/RichTextEditorImpl"), {
  ssr: false,
  loading: () => <Skeleton className="h-48 w-full" />,
});

export type { RichTextEditorProps };
