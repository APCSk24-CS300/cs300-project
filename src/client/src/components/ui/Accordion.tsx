"use client";

import { useId, useState, type ReactNode } from "react";
import { cn } from "@/libs/cn";

type HeadingLevel = 2 | 3 | 4;

/**
 * One disclosure section: a heading whose button shows or hides a labelled region (WAI-ARIA accordion pattern). The region stays
 * mounted and is hidden with `hidden`, so its content is not read while collapsed.
 */
export function Accordion({
  title,
  children,
  defaultOpen = false,
  level = 2,
  className,
  headingClassName,
}: {
  title: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  level?: HeadingLevel;
  className?: string;
  headingClassName?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const Heading = `h${level}` as const;
  return (
    <section className={className}>
      <Heading className={cn("m-0", headingClassName)}>
        <button
          type="button"
          id={`${id}-button`}
          aria-expanded={open}
          aria-controls={`${id}-region`}
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus-ring"
        >
          <span>{title}</span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn("size-5 shrink-0 text-primary-dark transition-transform motion-reduce:transition-none", open && "rotate-180")}>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </Heading>
      <div id={`${id}-region`} role="region" aria-labelledby={`${id}-button`} hidden={!open}>
        {children}
      </div>
    </section>
  );
}
