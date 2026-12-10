"use client";

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { RichTextView, type ImageLoader } from "@/components/ui/RichTextView";
import { cn } from "@/libs/cn";
import type { RichDoc } from "@/libs/rich-document";
import { collapseLimit, collapseState } from "./collapse";

/** A white card of the activity page body. */
export function DetailCard({ className, children, labelledBy }: { className?: string; children: ReactNode; labelledBy?: string }) {
  return (
    <section aria-labelledby={labelledBy} className={cn("flex min-w-0 flex-col gap-4 rounded-[22px] border border-divider bg-surface p-5 @4xl/detail:px-7.5 @4xl/detail:py-7", className)}>
      {children}
    </section>
  );
}

export const CARD_HEADING = "m-0 text-[1.125rem] font-extrabold text-heading @4xl/detail:text-[1.375rem]";

/**
 * "About this activity": exactly what the manager wrote, through the shared read-only renderer. A long description is cut to a measured
 * height (about 560px on desktop, 170px on a phone) with a fade and a button; short ones are never cut. Moving focus into a cut part
 * opens it, so keyboard users never land on hidden links.
 */
export function ActivityAbout({
  heading,
  doc,
  notes,
  loadImage,
  missingImageLabel,
  showMoreLabel,
  showLessLabel,
  emptyText,
}: {
  heading: string;
  doc: RichDoc | null;
  notes?: string | null;
  loadImage?: ImageLoader;
  missingImageLabel?: string;
  showMoreLabel: string;
  showLessLabel: string;
  /** Shown when there is no description; without it an empty description hides the card (unless there are notes). */
  emptyText?: string;
}) {
  const id = useId();
  const content = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ height: 0, width: 0 });
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => {
    const el = content.current;
    if (!el) return;
    const measure = () => setSize((old) => (old.height === el.scrollHeight && old.width === el.clientWidth ? old : { height: el.scrollHeight, width: el.clientWidth }));
    measure();
    // Images arrive later and make the text taller: measure again whenever the box changes.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [doc]);

  if (!doc && !notes && !emptyText) return null;
  const limit = collapseLimit(size.width);
  const state = collapseState(size.height, limit, expanded);

  return (
    <DetailCard labelledBy={`${id}-heading`}>
      <h2 id={`${id}-heading`} className={CARD_HEADING}>{heading}</h2>
      {doc ? (
        <>
          <div
            id={`${id}-text`}
            className="relative overflow-hidden"
            style={state.clamped ? { maxHeight: limit } : undefined}
            onFocusCapture={() => {
              if (state.clamped) setExpanded(true);
            }}
          >
            <div ref={content}>
              <RichTextView doc={doc} loadImage={loadImage} missingImageLabel={missingImageLabel} />
            </div>
            {state.clamped ? <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-22 bg-linear-to-b from-transparent to-surface" /> : null}
          </div>
          {state.showToggle ? (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={`${id}-text`}
              onClick={() => setExpanded((value) => !value)}
              className="inline-flex min-h-11 w-fit items-center gap-2 rounded-xl border border-border-subtle bg-surface px-4 text-sm font-semibold text-primary-dark hover:bg-hover-tint focus-visible:outline-2 focus-visible:outline-focus-ring"
            >
              {expanded ? showLessLabel : showMoreLabel}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn("size-4", expanded && "rotate-180")}>
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
          ) : null}
        </>
      ) : emptyText ? (
        <p className="m-0 text-sm text-text-muted">{emptyText}</p>
      ) : null}
      {notes ? <p className="m-0 text-sm leading-6 whitespace-pre-line text-text-muted">{notes}</p> : null}
    </DetailCard>
  );
}
