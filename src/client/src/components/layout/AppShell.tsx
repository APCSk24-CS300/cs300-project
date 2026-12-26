"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useState, ViewTransition, type ReactNode } from "react";
import { CloseIcon } from "@/components/icons/CloseIcon";
import { CollapseIcon } from "@/components/icons/NavIcons";
import { NotificationsProvider } from "@/features/notifications/NotificationsProvider";
import { usePreferences } from "@/features/settings/hooks/usePreferences";
import { updatePreferences } from "@/features/settings/store";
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
  const { ready, preferences } = usePreferences();
  // Collapsing only applies from lg up; the drawer below lg always shows labels.
  const collapsed = preferences.sidebarCollapsed;

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  // Students and managers have notifications; the admin role has none, and nothing is loaded while a new password is pending.
  const notificationsEnabled = hasNav && (user.role === "student" || user.role === "manager");

  return (
    <NotificationsProvider enabled={notificationsEnabled}>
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
      <div className="mx-auto flex w-full max-w-[1520px] flex-1 gap-6 px-4 py-6 pb-14 sm:px-6 lg:gap-5 lg:px-5 xl:gap-6 xl:px-6">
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
                "group/nav w-72 shrink-0 rounded-card border border-divider bg-surface p-3.5 shadow-card",
                "app-drawer lg:sticky lg:top-22 lg:z-20 lg:block lg:self-start",
                // The rail narrows smoothly; no transition until the stored choice is known, so it never animates on load.
                ready && "lg:transition-[width,padding] lg:duration-(--duration-slow) lg:ease-(--ease-out) motion-reduce:lg:transition-none",
                "lg:data-[collapsed=true]:w-18 lg:data-[collapsed=true]:p-2",
                // Below lg the drawer keeps its place while closed, so it can slide out.
                "max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-40 max-lg:w-76 max-lg:flex-col max-lg:overflow-y-auto max-lg:rounded-none max-lg:border-y-0 max-lg:border-l-0 max-lg:p-4",
                drawerOpen ? "flex" : "hidden",
              )}
              data-open={drawerOpen}
              data-collapsed={collapsed}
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
              <div className="mb-2 hidden items-center justify-between gap-2 lg:flex lg:group-data-[collapsed=true]/nav:justify-center">
                <p className="truncate px-3 text-xs font-semibold uppercase tracking-wider text-text-muted lg:group-data-[collapsed=true]/nav:sr-only">
                  {t("navigation")}
                </p>
                <button
                  type="button"
                  onClick={() => updatePreferences({ sidebarCollapsed: !collapsed })}
                  aria-expanded={!collapsed}
                  aria-controls={navId}
                  aria-label={collapsed ? t("expandSidebar") : t("collapseSidebar")}
                  title={collapsed ? t("expandSidebar") : t("collapseSidebar")}
                  className="flex size-9 shrink-0 items-center justify-center rounded-xl text-text-muted transition-colors hover:bg-surface-muted hover:text-heading"
                >
                  <CollapseIcon className={cn("size-4.5 transition-transform duration-(--duration-base) motion-reduce:transition-none", collapsed && "rotate-180")} />
                </button>
              </div>
              <SideNav items={navItems} currentPath={currentPath} collapsed={collapsed} onNavigate={() => setDrawerOpen(false)} />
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
      <CompactFooter fullWidthOnDesktop />
    </div>
    </NotificationsProvider>
  );
}
