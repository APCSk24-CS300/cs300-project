"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { FormPageSkeleton } from "@/components/ui/skeletons/PageSkeletons";
import { useAuth } from "@/hooks/useAuth";
import { NotificationSettingsSection } from "@/features/notification-settings/NotificationSettingsSection";
import { msg } from "@/i18n/message";
import { useMessage } from "@/i18n/useMessage";
import { usePreferences } from "../hooks/usePreferences";
import type { Preferences } from "../preferences";
import { updatePreferences } from "../store";
import { AppearanceSection } from "./AppearanceSection";
import { DateTimeSection } from "./DateTimeSection";
import { LanguageSection } from "./LanguageSection";
import { PlannedSection } from "./PlannedSection";
import { RestoreSection } from "./RestoreSection";
import { SecuritySection } from "./SecuritySection";

const SECTIONS = [
  { id: "appearance", label: "appearance" },
  { id: "language", label: "language" },
  { id: "date-time", label: "dateTime" },
  { id: "notifications", label: "notifications" },
  { id: "security", label: "security" },
  { id: "restore", label: "restore" },
  { id: "planned", label: "planned" },
] as const;

const CONFIRMATION_MS = 4000;

/** Students and managers receive notifications; the administrator role has none. */
const NOTIFICATION_ROLES = ["student", "manager"];

/**
 * Personal Settings (specs/008-user-settings): preferences of this browser, applied as they are
 * chosen. Section links sit beside the sections from lg up and form a scrollable tab bar above them below that.
 */
export function SettingsPage() {
  const t = useTranslations("settings");
  const tm = useMessage();
  const { ready, preferences, storageWorking } = usePreferences();
  const { user } = useAuth();
  const [confirmation, setConfirmation] = useState<{ text: string; at: number } | null>(null);

  useEffect(() => {
    if (!confirmation) return;
    const timer = window.setTimeout(() => setConfirmation(null), CONFIRMATION_MS);
    return () => window.clearTimeout(timer);
  }, [confirmation]);

  const hasNotifications = user ? NOTIFICATION_ROLES.includes(user.role) : false;
  const isAdmin = user?.role === "administrator";
  const confirm = (text: string) => setConfirmation({ text, at: Date.now() });
  const change = (patch: Partial<Preferences>, message: string) => {
    updatePreferences(patch);
    confirm(message);
  };

  if (!ready) return <FormPageSkeleton fields={4} />;

  return (
    // One centered block: the title, the section menu and the cards share its left edge.
    <div className="mx-auto w-full max-w-[1040px]">
      <PageHeader title={t("title")} description={t("description")} />

      {storageWorking ? null : (
        <Alert variant="warning" className="mb-6">
          {t("storageWarning")}
        </Alert>
      )}

      <div className="lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:items-start lg:gap-8">
        {/* A scrollable tab bar on narrow screens, a sticky column from lg. */}
        <nav
          aria-label={t("sectionsLabel")}
          className="mb-6 lg:sticky lg:top-[calc(var(--header-height)+1.5rem)] lg:mb-0"
        >
          <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:thin] lg:mx-0 lg:flex-col lg:overflow-visible lg:p-0">
            {SECTIONS.filter((section) => (section.id !== "notifications" || hasNotifications) && (section.id !== "planned" || !isAdmin)).map((section) => (
              <li key={section.id} className="shrink-0">
                <a
                  href={`#${section.id}`}
                  className="flex min-h-11 items-center whitespace-nowrap rounded-xl px-3 text-[0.9375rem] font-semibold text-text-muted transition-colors hover:bg-surface-muted hover:text-heading"
                >
                  {t(`sections.${section.label}`)}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex min-w-0 flex-col gap-6">
          <AppearanceSection preferences={preferences} onChange={change} />
          <LanguageSection onChanged={confirm} />
          <DateTimeSection preferences={preferences} onChange={change} hidePlanned={isAdmin} />
          {hasNotifications ? (
            <NotificationSettingsSection onResult={(result) => confirm(msg(result === "saved" ? "notificationSettings.saved" : "notificationSettings.saveFailed"))} />
          ) : null}
          {user ? <SecuritySection user={user} /> : null}
          <RestoreSection onRestored={confirm} />
          {isAdmin ? null : <PlannedSection />}
        </div>
      </div>

      <div role="status" aria-live="polite" className="pointer-events-none sticky bottom-4 mt-4 flex min-h-11 justify-center">
        {confirmation ? (
          <span key={confirmation.at} className="animate-fade-up rounded-pill border border-divider bg-surface px-4 py-2.5 text-sm font-semibold text-heading shadow-lg">
            {tm(confirmation.text)}
          </span>
        ) : null}
      </div>
    </div>
  );
}
