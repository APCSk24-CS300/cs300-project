"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { FormPageSkeleton } from "@/components/ui/skeletons/PageSkeletons";
import { useAuth } from "@/hooks/useAuth";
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
  { id: "security", label: "security" },
  { id: "restore", label: "restore" },
  { id: "planned", label: "planned" },
] as const;

const CONFIRMATION_MS = 4000;

/**
 * Personal Settings (specs/008-user-settings): preferences of this browser, applied as they are
 * chosen. Section links sit beside the sections on wide screens; below that the sections stack.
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

  const confirm = (text: string) => setConfirmation({ text, at: Date.now() });
  const change = (patch: Partial<Preferences>, message: string) => {
    updatePreferences(patch);
    confirm(message);
  };

  if (!ready) return <FormPageSkeleton fields={4} />;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      {storageWorking ? null : (
        <Alert variant="warning" className="mb-6">
          {t("storageWarning")}
        </Alert>
      )}

      <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start lg:gap-8">
        <nav aria-label={t("sectionsLabel")} className="sticky top-[calc(var(--header-height)+1.5rem)] hidden lg:block">
          <ul className="flex flex-col gap-1">
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`} className="flex min-h-11 items-center rounded-xl px-3 text-[0.9375rem] font-semibold text-text-muted transition-colors hover:bg-surface-muted hover:text-heading">
                  {t(`sections.${section.label}`)}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex max-w-3xl flex-col gap-6">
          <AppearanceSection preferences={preferences} onChange={change} />
          <LanguageSection onChanged={confirm} />
          <DateTimeSection preferences={preferences} onChange={change} />
          {user ? <SecuritySection user={user} /> : null}
          <RestoreSection onRestored={confirm} />
          <PlannedSection />
        </div>
      </div>

      <div role="status" aria-live="polite" className="pointer-events-none sticky bottom-4 mt-4 flex min-h-11 justify-center">
        {confirmation ? (
          <span key={confirmation.at} className="animate-fade-up rounded-pill border border-divider bg-surface px-4 py-2.5 text-sm font-semibold text-heading shadow-lg">
            {tm(confirmation.text)}
          </span>
        ) : null}
      </div>
    </>
  );
}
