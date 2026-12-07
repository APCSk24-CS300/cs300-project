"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Suspense, useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { LinkPending } from "@/components/ui/progress/LinkPending";
import { ChevronDownIcon, NavItemIcon } from "@/components/icons/NavIcons";
import { cn } from "@/libs/cn";
import type { NavItem } from "@/libs/navigation";
import { ComingSoonBadge } from "@/components/ui/ComingSoonBadge";
import { participationDevelopmentLanguage, participationLocale } from "@/features/participation-shared/locale";
import { historyMessages } from "@/features/student-participation/messages";
import { evidenceMessages } from "@/features/non-activity-scores/messages";
import { scoreMessages } from "@/features/student-training-scores/messages";
import { useNotifications } from "@/features/notifications/NotificationsProvider";

type SideNavProps = {
  items: NavItem[];
  currentPath: string;
  onNavigate?: () => void;
  /** Icons only from lg up; the labels stay available to assistive technology and in a tooltip. */
  collapsed?: boolean;
};

function ParticipationLink({ icon, href, messages, ...props }: Omit<ComponentProps<typeof Link>, "href"> & {
  href: string;
  icon: React.ReactNode;
  messages: Record<"vi" | "en", { title: string }>;
}) {
  const language = participationDevelopmentLanguage(useSearchParams().get("lang"));
  const locale = participationLocale(language);
  return <Link {...props} href={locale === "en" ? `${href}?lang=en` : href} aria-label={messages[locale].title}>
    {icon}<span data-nav-label="" className="lg:group-data-[collapsed=true]/nav:sr-only" lang={locale}>{messages[locale].title}</span><LinkPending />
  </Link>;
}

/** Label flyout of a collapsed item. Shown on hover and keyboard focus, from lg up only. */
function Flyout({ children }: { children: ReactNode }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 items-center gap-2 whitespace-nowrap rounded-xl border border-divider bg-surface px-3 py-2 text-sm font-semibold text-heading shadow-lg animate-fade-in lg:flex"
    >
      {children}
    </span>
  );
}

const HIDE_LABEL = "lg:group-data-[collapsed=true]/nav:sr-only";

function childLinkClass(current: boolean) {
  return cn(
    "flex min-h-10 items-center rounded-xl px-3 py-2 text-[0.9375rem] font-semibold transition-[color,background-color,outline-offset,scale] duration-(--duration-base) active:scale-[0.98]",
    current ? "bg-primary text-on-primary shadow-xs" : "text-heading hover:bg-surface-muted hover:text-primary",
  );
}

/**
 * A nav item with sub-items. Expanded: a button that opens the sub-list in place. Collapsed rail
 * (lg and up): one icon whose sub-items open in a flyout on hover, focus or press.
 */
function NavGroup({ item, currentPath, onNavigate, collapsed }: { item: NavItem; currentPath: string; onNavigate?: () => void; collapsed: boolean }) {
  const tRoot = useTranslations();
  const listId = useId();
  const children = item.children ?? [];
  const hasCurrent = children.some((child) => isCurrent(child, currentPath));
  const [open, setOpen] = useState(hasCurrent);
  const [flyout, setFlyout] = useState(false);
  // Arriving at a sub-page opens its group (adjusted while rendering, not in an effect).
  const [wasCurrent, setWasCurrent] = useState(hasCurrent);
  if (hasCurrent !== wasCurrent) {
    setWasCurrent(hasCurrent);
    if (hasCurrent) setOpen(true);
  }
  const label = tRoot(item.label);
  const hover = collapsed
    ? {
        onMouseEnter: () => setFlyout(true),
        onMouseLeave: () => setFlyout(false),
        onFocus: () => setFlyout(true),
        onBlur: (event: React.FocusEvent<HTMLLIElement>) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFlyout(false);
        },
        onKeyDown: (event: React.KeyboardEvent) => {
          if (event.key === "Escape") setFlyout(false);
        },
      }
    : {};
  const pick = () => {
    setFlyout(false);
    onNavigate?.();
  };

  return (
    <li className="relative" {...hover}>
      <button
        type="button"
        aria-expanded={collapsed ? flyout : open}
        aria-controls={listId}
        aria-label={collapsed ? label : undefined}
        data-group-current={hasCurrent ? "" : undefined}
        onClick={() => {
          setOpen((v) => !v);
          setFlyout((v) => !v);
        }}
        className={cn(
          "flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[0.9375rem] font-semibold transition-[color,background-color,scale] duration-(--duration-base) active:scale-[0.98]",
          "lg:group-data-[collapsed=true]/nav:justify-center lg:group-data-[collapsed=true]/nav:px-0",
          hasCurrent && !open ? "bg-primary text-on-primary shadow-xs" : hasCurrent ? "text-primary" : "text-heading hover:bg-surface-muted hover:text-primary",
          hasCurrent && "lg:group-data-[collapsed=true]/nav:bg-primary lg:group-data-[collapsed=true]/nav:text-on-primary",
        )}
      >
        <NavItemIcon id={item.id} className={cn("size-4.5 shrink-0", hasCurrent && !open ? "text-on-primary" : "text-text-muted", hasCurrent && "lg:group-data-[collapsed=true]/nav:text-on-primary")} />
        <span data-nav-label="" className={cn("min-w-0 flex-1", HIDE_LABEL)}>{label}</span>
        <ChevronDownIcon className={cn("size-4 shrink-0 transition-transform duration-(--duration-base) motion-reduce:transition-none lg:group-data-[collapsed=true]/nav:hidden", open && "rotate-180")} />
      </button>
      <ul id={listId} className={cn("mt-1 ml-5 flex flex-col gap-1 border-l border-divider pl-2", open ? "flex" : "hidden", "lg:group-data-[collapsed=true]/nav:hidden")}>
        {children.map((child) => {
          const current = isCurrent(child, currentPath);
          return (
            <li key={child.id}>
              <Link href={child.href} onClick={onNavigate} aria-current={current ? "page" : undefined} className={childLinkClass(current)}>
                <span data-nav-label="">{tRoot(child.label)}</span>
                <LinkPending />
              </Link>
            </li>
          );
        })}
      </ul>
      {collapsed && flyout ? (
        <div data-flyout="" className="absolute left-full top-0 z-50 hidden pl-3 lg:block">
          <div role="group" aria-label={label} className="min-w-56 animate-fade-in rounded-xl border border-divider bg-surface p-2 shadow-lg">
            <p aria-hidden="true" className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted">{label}</p>
            <ul className="flex flex-col gap-1">
              {children.map((child) => {
                const current = isCurrent(child, currentPath);
                return (
                  <li key={child.id}>
                    <Link href={child.href} onClick={pick} aria-current={current ? "page" : undefined} className={childLinkClass(current)}>
                      {tRoot(child.label)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function isCurrent(item: NavItem, currentPath: string): boolean {
  return currentPath === item.href || currentPath.startsWith(`${item.href}/`);
}

/**
 * Role navigation (FR-024). Available items are links; coming-soon items are not links,
 * are not focusable, and are announced as unavailable.
 */
export function SideNav({ items, currentPath, onNavigate, collapsed = false }: SideNavProps) {
  const tRoot = useTranslations();
  const t = useTranslations("shell");
  const wrapperRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const [tip, setTip] = useState<string | null>(null);
  const notifications = useNotifications();
  const unread = notifications?.enabled ? notifications.unreadCount : 0;
  const tipHandlers = (id: string) => ({
    onMouseEnter: () => setTip(id),
    onMouseLeave: () => setTip((v) => (v === id ? null : v)),
    onFocus: () => setTip(id),
    onBlur: () => setTip((v) => (v === id ? null : v)),
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Escape") setTip(null);
    },
  });
  // The text that hides when collapsed: `sr-only` keeps it readable for assistive technology.
  const hideLabel = HIDE_LABEL;

  // Places the highlight behind the current link; it slides there when the page changes. Decoration only.
  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const indicator = indicatorRef.current;
    if (!wrapper || !indicator) return;
    let frame = 0;
    const place = () => {
      // The current link, or its group's button while the group is closed or the rail is collapsed.
      const visible = Array.from(wrapper.querySelectorAll<HTMLElement>('[aria-current="page"], [data-group-current]')).filter(
        (el) => !el.closest("[data-flyout]") && el.offsetHeight > 0,
      );
      const current = visible.find((el) => el.hasAttribute("aria-current")) ?? visible[0];
      if (!current) {
        wrapper.removeAttribute("data-indicator");
        wrapper.removeAttribute("data-indicator-ready");
        return;
      }
      indicator.style.height = `${current.offsetHeight}px`;
      // Measured from the wrapper: each item is its own offset parent (the flyout is positioned inside it).
      const top = current.getBoundingClientRect().top - wrapper.getBoundingClientRect().top;
      indicator.style.transform = `translateY(${top}px)`;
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
        if (item.children) {
          return <NavGroup key={item.id} item={item} currentPath={currentPath} onNavigate={onNavigate} collapsed={collapsed} />;
        }
        if (item.status === "coming-soon") {
          return (
            <li key={item.id} className="relative" {...(collapsed ? tipHandlers(item.id) : {})}>
              <span
                aria-disabled="true"
                className="flex min-h-10.5 cursor-not-allowed items-center justify-between gap-2 rounded-xl px-3 py-2 text-[0.9375rem] text-text-muted/85 lg:group-data-[collapsed=true]/nav:justify-center lg:group-data-[collapsed=true]/nav:px-0"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <NavItemIcon id={item.id} className="size-4.5 shrink-0 text-text-muted/65" />
                  <span data-nav-label="" className={hideLabel}>{tRoot(item.label)}</span>
                </span>
                <span className={cn("shrink-0", hideLabel)}>
                  <ComingSoonBadge className="bg-transparent px-0 text-xs font-medium normal-case tracking-normal text-text-muted/75" />
                </span>
                <span className="sr-only">{t("unavailable")}</span>
              </span>
              {collapsed && tip === item.id ? (
                <Flyout>
                  {tRoot(item.label)}
                  <ComingSoonBadge />
                </Flyout>
              ) : null}
            </li>
          );
        }
        const current = isCurrent(item, currentPath);
        const linkProps = {
          href: item.href,
          onClick: onNavigate,
          "aria-current": current ? "page" as const : undefined,
          className: cn(
            "flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2 text-[0.9375rem] font-semibold lg:group-data-[collapsed=true]/nav:justify-center lg:group-data-[collapsed=true]/nav:px-0 transition-[color,background-color,outline-offset,scale] duration-(--duration-base) active:scale-[0.98]",
            current ? "bg-primary text-on-primary shadow-xs" : "text-heading hover:bg-surface-muted hover:text-primary",
          ),
        };
        const icon = <NavItemIcon id={item.id} className={cn("size-4.5 shrink-0", current ? "text-on-primary" : "text-text-muted")} />;
        const messages = item.ucId === "UC-23" ? historyMessages
          : item.ucId === "UC-22" ? evidenceMessages
          : item.ucId === "UC-24" && item.href === "/student/training-scores" ? scoreMessages : undefined;
        const link = <Link {...linkProps}>
          {icon}
          {messages ? <span data-nav-label="" className={hideLabel} lang="vi">{messages.vi.title}</span> : <span data-nav-label="" className={hideLabel}>{tRoot(item.label)}</span>}
          <LinkPending />
        </Link>;
        return (
          <li key={item.id} className="relative" {...(collapsed ? tipHandlers(item.id) : {})}>
            {messages
              ? <Suspense fallback={link}><ParticipationLink {...linkProps} icon={icon} messages={messages} /></Suspense>
              : <Link
                  {...linkProps}
                  aria-label={collapsed ? tRoot(item.label) : undefined}
                >
                  {icon}
                  <span data-nav-label="" className={cn(hideLabel, item.id === "notifications" && unread > 0 && "flex-1")}>{tRoot(item.label)}</span>
                  {item.id === "notifications" && unread > 0 ? (
                    <>
                      <span aria-hidden="true" className="flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1.5 text-[0.6875rem] font-bold leading-none text-on-primary lg:group-data-[collapsed=true]/nav:absolute lg:group-data-[collapsed=true]/nav:right-1.5 lg:group-data-[collapsed=true]/nav:top-1.5 lg:group-data-[collapsed=true]/nav:size-2.5 lg:group-data-[collapsed=true]/nav:min-w-0 lg:group-data-[collapsed=true]/nav:p-0">
                        <span className="lg:group-data-[collapsed=true]/nav:hidden">{unread > 99 ? "99+" : unread}</span>
                      </span>
                      <span className="sr-only">{t("unreadCount", { count: unread })}</span>
                    </>
                  ) : null}
                  <LinkPending />
                </Link>}
            {collapsed && tip === item.id && !messages ? <Flyout>{tRoot(item.label)}</Flyout> : null}
          </li>
        );
      })}
    </ul>
    </div>
  );
}
