"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useState, ViewTransition, type ReactNode } from "react";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { RouteProgressBar } from "@/components/ui/progress/RouteProgressBar";
import { cn } from "@/libs/cn";
import type { NavItem } from "@/libs/navigation";
import { ROLE_LABEL } from "@/libs/roles";
import { CompactFooter } from "@/components/layout/CompactFooter";
import { AppHeader } from "@/components/layout/AppHeader";
import type { AccountAvatarSize, AccountMenuUser } from "@/components/layout/AccountMenu";
import { Logo } from "@/components/layout/Logo";
import { SideNav } from "@/components/layout/SideNav";

type AppShellProps = {
  user: AccountMenuUser;
  homeHref: string;
  navItems: NavItem[];
  currentPath: string;
  onLogout: () => void;
  logoutPending?: boolean;
  demoMode?: boolean;
  /** The user's picture for the account menu (plan 006 O8); see AccountMenu. */
  renderAvatar?: (size: AccountAvatarSize) => ReactNode;
  children: ReactNode;
};

/**
 * The one authenticated shell for every role (FR-023): skip link, header with account menu,
 * role navigation (persistent at lg, drawer below), and the main content area.
 */
export function AppShell({
  user,
  homeHref,
  navItems,
  currentPath,
  onLogout,
  logoutPending,
  demoMode,
  renderAvatar,
  children,
}: AppShellProps) {
  const tRoot = useTranslations();
  const t = useTranslations("shell");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const navId = useId();
  const hasNav = navItems.length > 0;

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  return (
    <div className="flex min-h-screen flex-col bg-page">
      <RouteProgressBar />
      <a
        href="#main"
        className="sr-only z-50 rounded-pill bg-surface px-4 py-2 font-semibold text-primary focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        {t("skipToMain")}
      </a>
      <AppHeader
        user={user}
        homeHref={homeHref}
        onLogout={onLogout}
        logoutPending={logoutPending}
        demoMode={demoMode}
        renderAvatar={renderAvatar}
        nav={hasNav ? { open: drawerOpen, controlsId: navId, onToggle: () => setDrawerOpen((v) => !v) } : undefined}
      />
      <div className="mx-auto flex w-full max-w-[1440px] flex-1 gap-6 px-4 py-6 pb-14 sm:px-6 lg:gap-8 lg:px-8">
        {hasNav ? (
          <>
            {drawerOpen ? (
              <button
                type="button"
                aria-label={t("closeNav")}
                tabIndex={-1}
                onClick={() => setDrawerOpen(false)}
                className="fixed inset-0 z-30 animate-fade-in bg-overlay/35 backdrop-blur-[1px] lg:hidden"
              />
            ) : null}
            <nav
              id={navId}
              aria-label={t("mainNav")}
              className={cn(
                "w-72 shrink-0 rounded-card border border-divider bg-surface p-3.5 shadow-card",
                "app-drawer lg:sticky lg:top-22 lg:block lg:self-start",
                // Below lg the drawer keeps its place while closed, so it can slide out.
                "max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-40 max-lg:w-76 max-lg:flex-col max-lg:overflow-y-auto max-lg:rounded-none max-lg:border-y-0 max-lg:border-l-0 max-lg:p-4",
                drawerOpen ? "flex" : "hidden",
              )}
              data-open={drawerOpen}
            >
              <div className="mb-3 flex items-center justify-between border-b border-divider pb-3 lg:hidden">
                <div className="flex items-center gap-2">
                  <Logo href={homeHref} onClick={() => setDrawerOpen(false)} />
                  <span className="rounded-pill bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-text-muted">
                    {tRoot(ROLE_LABEL[user.role])}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label={t("closeNav")}
                  className="flex size-9 items-center justify-center rounded-xl text-text-muted transition-colors hover:bg-surface-muted hover:text-heading"
                >
                  <CloseIcon className="size-5" />
                </button>
              </div>
              <p className="mb-2 hidden px-3 text-xs font-semibold uppercase tracking-wider text-text-muted lg:block">
                {t("navigation")}
              </p>
              <SideNav items={navItems} currentPath={currentPath} onNavigate={() => setDrawerOpen(false)} />
            </nav>
          </>
        ) : null}
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
          {/* Page content cross-fades on navigation where the browser supports view transitions. */}
          <ViewTransition default="page">
            <div>{children}</div>
          </ViewTransition>
        </main>
      </div>
      <CompactFooter />
    </div>
  );
}
