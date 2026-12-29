"use client";

import { useTranslations } from "next-intl";
import { Logo } from "@/components/layout/Logo";
import { AccountMenu, type AccountAvatarSize, type AccountMenuUser } from "@/components/layout/AccountMenu";
import { MenuIcon } from "@/components/icons/MenuIcon";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import type { ReactNode } from "react";
import { ROLE_LABEL } from "@/libs/roles";

type AppHeaderProps = {
  user: AccountMenuUser;
  renderAvatar?: (size: AccountAvatarSize) => ReactNode;
  homeHref: string;
  onLogout: () => void;
  logoutPending?: boolean;
  /** Shown when the mock data source is active (edge case "Demo data"). */
  demoMode?: boolean;
  /** Mobile nav toggle; omitted when there is no navigation (Set a new password). */
  nav?: { open: boolean; controlsId: string; onToggle: () => void };
};

export function AppHeader({ user, homeHref, onLogout, logoutPending, demoMode = false, nav, renderAvatar }: AppHeaderProps) {
  const tRoot = useTranslations();
  const t = useTranslations("shell");
  return (
    <header className="sticky top-0 z-30 border-b border-divider bg-surface/85 shadow-xs backdrop-blur-md">
      <span aria-hidden="true" className="block h-0.5 bg-gradient-to-r from-primary-dark via-primary to-accent-gold" />
      <div className="mx-auto flex h-16 w-full max-w-[1520px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-5 xl:px-6">
        <div className="flex items-center gap-3">
          {nav ? (
            <button
              type="button"
              onClick={nav.onToggle}
              aria-expanded={nav.open}
              aria-controls={nav.controlsId}
              aria-label={nav.open ? t("closeNav") : t("openNav")}
              className="flex size-11 items-center justify-center rounded-xl text-heading transition-colors hover:bg-surface-muted lg:hidden"
            >
              <MenuIcon className="size-6" />
            </button>
          ) : null}
          <Logo href={homeHref} />
          <span className="hidden rounded-pill bg-surface-muted px-3 py-1 text-[0.8125rem] font-medium text-text-muted md:inline-flex">
            {t("portal", { role: tRoot(ROLE_LABEL[user.role]) })}
          </span>
          {demoMode ? (
            <span className="inline-flex items-center gap-1.5 rounded-pill border border-accent-gold/30 bg-accent-gold/12 px-2.5 py-0.5 text-xs font-semibold text-accent-gold-strong">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-accent-gold-strong" />
              {t("demoData")}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <NotificationBell />
          <AccountMenu user={user} onLogout={onLogout} pending={logoutPending} renderAvatar={renderAvatar} />
        </div>
      </div>
    </header>
  );
}
