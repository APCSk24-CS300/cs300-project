"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDownIcon, LogoutIcon, NavItemIcon } from "@/components/icons/NavIcons";
import { LinkPending } from "@/components/ui/progress/LinkPending";
import { PROFILE_PATH, SETTINGS_PATH } from "@/libs/route-access";
import { cn } from "@/libs/cn";
import { ROLE_LABEL, type RoleCode } from "@/libs/roles";

export interface AccountMenuUser {
  fullName: string;
  email: string;
  role: RoleCode;
}

/** Sizes the menu asks for: the trigger and the menu header. */
export type AccountAvatarSize = "trigger" | "header";

type AccountMenuProps = {
  user: AccountMenuUser;
  onLogout: () => void;
  pending?: boolean;
  /**
   * The user's picture (plan 006 O8). A slot so this shared component stays independent of the
   * profile feature; the protected layout passes the authenticated ProfileAvatar. Without it: initials.
   */
  renderAvatar?: (size: AccountAvatarSize) => ReactNode;
};

/** Menu-button with the account name, role label, "My profile" (UC-03), "Settings" and "Log out" (UC-02 step 1, A1). */
export function AccountMenu({ user, onLogout, pending = false, renderAvatar }: AccountMenuProps) {
  const tRoot = useTranslations();
  const t = useTranslations("shell");
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRef = useRef<HTMLAnchorElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    itemRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const initials = user.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(-2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 items-center gap-2.5 rounded-pill px-2 py-1 text-left transition-colors hover:bg-surface-muted"
      >
        {renderAvatar ? (
          <span aria-hidden="true" className="flex">
            {renderAvatar("trigger")}
          </span>
        ) : (
          <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-bold text-on-primary shadow-xs">
            {initials}
          </span>
        )}
        <span className="hidden flex-col sm:flex">
          <span className="text-[0.9375rem] font-semibold leading-tight text-heading">{user.fullName}</span>
          <span className="text-[0.8125rem] text-text-muted">{tRoot(ROLE_LABEL[user.role])}</span>
        </span>
        <ChevronDownIcon className={cn("hidden size-4 text-text-muted transition-transform duration-(--duration-base) sm:block", open && "rotate-180")} />
        <span className="sr-only">{t("accountMenu")}</span>
      </button>

      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={t("account")}
          className="absolute right-0 z-40 mt-2 w-72 origin-top-right animate-pop-in rounded-card border border-divider bg-surface p-2.5 shadow-lg"
        >
          <div className="flex items-start gap-3 px-3 py-2.5">
            {renderAvatar ? (
              <span aria-hidden="true" className="flex shrink-0">
                {renderAvatar("header")}
              </span>
            ) : (
              <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">
                {initials}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[0.9375rem] font-semibold text-heading">{user.fullName}</p>
              <p className="truncate text-[0.8125rem] text-text-muted">{user.email}</p>
              <span className="mt-1.5 inline-flex rounded-pill bg-info-surface px-2.5 py-0.5 text-xs font-semibold text-primary">
                {tRoot(ROLE_LABEL[user.role])}
              </span>
            </div>
          </div>
          <div className="mt-1 flex flex-col gap-0.5 border-t border-divider pt-1.5">
            <Link
              ref={itemRef}
              href={PROFILE_PATH}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[0.9375rem] font-semibold text-heading transition-colors hover:bg-surface-muted"
            >
              <NavItemIcon id="profile" className="size-4 shrink-0" />
              <span>{t("myProfile")}</span>
              <LinkPending />
            </Link>
            <Link
              href={SETTINGS_PATH}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[0.9375rem] font-semibold text-heading transition-colors hover:bg-surface-muted"
            >
              <NavItemIcon id="settings" className="size-4 shrink-0" />
              <span>{t("settings")}</span>
              <LinkPending />
            </Link>
            <button
              type="button"
              role="menuitem"
              disabled={pending}
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[0.9375rem] font-semibold text-danger transition-colors hover:bg-danger-surface disabled:cursor-not-allowed disabled:opacity-60"
            >
              <LogoutIcon className="size-4 shrink-0" />
              <span>{pending ? t("loggingOut") : t("logOut")}</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
