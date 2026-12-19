"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { cn } from "@/libs/cn";

const TABS = [
  { href: "/manager/activity-discovery", label: "nav.activityDiscovery" },
  { href: "/manager/activities", label: "nav.activityManagement" },
] as const;

/** The two views of a manager's activities, shown above the page content. `current` is the open tab's href. */
export function ManagerActivityTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  const t = useTranslations();
  return (
    <nav aria-label={t("pages.managerActivityDiscovery.tabsLabel")} className="mb-6 border-b border-divider">
      <ul className="-mb-px flex gap-1 overflow-x-auto">
        {TABS.map((tab) => {
          const active = tab.href === current;
          return (
            <li key={tab.href} className="shrink-0">
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center whitespace-nowrap border-b-2 px-4 text-[0.9375rem] font-semibold transition-colors",
                  active ? "border-primary text-primary" : "border-transparent text-text-muted hover:text-heading",
                )}
              >
                {t(tab.label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
