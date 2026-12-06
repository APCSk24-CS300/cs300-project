"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useLayoutEffect, useRef } from "react";
import { LinkPending } from "@/components/ui/progress/LinkPending";
import { NavItemIcon } from "@/components/icons/NavIcons";
import { cn } from "@/libs/cn";
import type { NavItem } from "@/libs/navigation";
import { ComingSoonBadge } from "@/components/ui/ComingSoonBadge";

type SideNavProps = {
  items: NavItem[];
  currentPath: string;
  onNavigate?: () => void;
};

function isCurrent(item: NavItem, currentPath: string): boolean {
  return currentPath === item.href || currentPath.startsWith(`${item.href}/`);
}

/**
 * Role navigation (FR-024). Available items are links; coming-soon items are not links,
 * are not focusable, and are announced as unavailable.
 */
export function SideNav({ items, currentPath, onNavigate }: SideNavProps) {
  const tRoot = useTranslations();
  const t = useTranslations("shell");
  const wrapperRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);

  // Places the highlight behind the current link; it slides there when the page changes. Decoration only.
  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const indicator = indicatorRef.current;
    if (!wrapper || !indicator) return;
    let frame = 0;
    const place = () => {
      const current = wrapper.querySelector<HTMLElement>('[aria-current="page"]');
      if (!current || current.offsetHeight === 0) {
        wrapper.removeAttribute("data-indicator");
        wrapper.removeAttribute("data-indicator-ready");
        return;
      }
      indicator.style.height = `${current.offsetHeight}px`;
      indicator.style.transform = `translateY(${current.offsetTop}px)`;
      wrapper.setAttribute("data-indicator", "on");
      // Transitions start only after the first placement, so the highlight never flies in from the top.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => wrapper.setAttribute("data-indicator-ready", ""));
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(wrapper);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [currentPath, items]);

  return (
    <div ref={wrapperRef} className="relative isolate">
    <span ref={indicatorRef} aria-hidden="true" className="nav-indicator pointer-events-none absolute inset-x-0 top-0 -z-10 rounded-xl bg-gradient-to-r from-primary to-primary-dark shadow-sm" />
    <ul className="flex flex-col gap-1">
      {items.map((item) => {
        if (item.status === "coming-soon") {
          return (
            <li key={item.id}>
              <span
                aria-disabled="true"
                className="flex min-h-10.5 cursor-not-allowed items-center justify-between gap-2 rounded-xl px-3 py-2 text-[0.9375rem] text-text-muted/85"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <NavItemIcon id={item.id} className="size-4.5 shrink-0 text-text-muted/65" />
                  <span>{tRoot(item.label)}</span>
                </span>
                <ComingSoonBadge className="shrink-0 bg-transparent px-0 text-xs font-medium normal-case tracking-normal text-text-muted/75" />
                <span className="sr-only">{t("unavailable")}</span>
              </span>
            </li>
          );
        }
        const current = isCurrent(item, currentPath);
        return (
          <li key={item.id}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={current ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2 text-[0.9375rem] font-semibold transition-[color,background-color,outline-offset,scale] duration-(--duration-base) active:scale-[0.98]",
                current
                  ? "bg-primary text-on-primary shadow-xs"
                  : "text-heading hover:bg-surface-muted hover:text-primary",
              )}
            >
              <NavItemIcon id={item.id} className={cn("size-4.5 shrink-0", current ? "text-on-primary" : "text-text-muted")} />
              <span>{tRoot(item.label)}</span>
              <LinkPending />
            </Link>
          </li>
        );
      })}
    </ul>
    </div>
  );
}
