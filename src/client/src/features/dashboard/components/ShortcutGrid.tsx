import { useTranslations } from "next-intl";
import Link from "next/link";
import { ArrowRightIcon } from "@/components/icons/ArrowRightIcon";
import { NavItemIcon } from "@/components/icons/NavIcons";
import { ComingSoonBadge } from "@/components/ui/ComingSoonBadge";
import { LinkPending } from "@/components/ui/progress/LinkPending";
import type { NavItem } from "@/libs/navigation";

/** Shortcuts derived from the role navigation (FR-024a): separates active actions from upcoming modules. */
export function ShortcutGrid({ items }: { items: NavItem[] }) {
  const tShell = useTranslations("shell");
  const t = useTranslations("dashboard.shortcuts");
  const tRoot = useTranslations();
  const available = items.filter((item) => item.status === "available");
  const upcoming = items.filter((item) => item.status === "coming-soon");

  return (
    <section aria-labelledby="shortcuts-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="shortcuts-heading" className="text-lg font-semibold text-heading">
          {t("title")}
        </h2>
        <span className="text-xs text-text-muted sm:text-sm">{t("subtitle")}</span>
      </div>

      {available.length > 0 ? (
        <ul className="stagger grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {available.map((item) => (
            <li key={item.id}>
              <Link
                href={item.href}
                className="lift group flex min-h-14 items-center justify-between gap-2.5 rounded-xl border border-primary/20 bg-surface px-3.5 py-2.5 text-sm font-semibold text-heading shadow-card hover:border-primary hover:text-primary"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary-dark text-on-primary shadow-sm">
                    <NavItemIcon id={item.id} className="size-4" />
                  </span>
                  <span className="truncate">{tRoot(item.label)}</span>
                </span>
                <ArrowRightIcon className="size-4 shrink-0 text-primary transition-transform duration-(--duration-base) group-hover:translate-x-1" />
                <LinkPending />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      {upcoming.length > 0 ? (
        <div className="rounded-xl border border-divider bg-surface p-4 shadow-xs">
          <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-text-muted">
            {t("upcoming")}
          </p>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {upcoming.map((item) => (
              <li key={item.id}>
                <div
                  aria-disabled="true"
                  className="flex items-center justify-between gap-2 rounded-lg bg-surface-muted/50 px-3 py-2 text-sm text-text-muted"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <NavItemIcon id={item.id} className="size-4.5 shrink-0 text-text-muted/70" />
                    <span className="font-medium text-heading/85">{tRoot(item.label)}</span>
                  </span>
                  <ComingSoonBadge className="shrink-0 bg-transparent px-0 text-xs font-medium normal-case tracking-normal text-text-muted/80" />
                  <span className="sr-only">{tShell("unavailable")}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
