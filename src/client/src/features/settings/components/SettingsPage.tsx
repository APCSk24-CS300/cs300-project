"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { FormPageSkeleton } from "@/components/ui/skeletons/PageSkeletons";
import { useAuth } from "@/hooks/useAuth";
import { usePreferences } from "../hooks/usePreferences";
import type { Preferences } from "../preferences";
import { updatePreferences } from "../store";
import { AppearanceSection } from "./AppearanceSection";
import { DateTimeSection } from "./DateTimeSection";
import { PlannedSection } from "./PlannedSection";
import { RestoreSection } from "./RestoreSection";
import { SecuritySection } from "./SecuritySection";

const SECTIONS = [
  { id: "appearance", label: "Appearance" },
  { id: "date-time", label: "Date and time" },
  { id: "security", label: "Security" },
  { id: "restore", label: "Restore defaults" },
  { id: "planned", label: "Planned" },
];

const CONFIRMATION_MS = 4000;

/**
 * Personal Settings (specs/008-user-settings): preferences of this browser, applied as they are
 * chosen. Section links sit beside the sections on wide screens; below that the sections stack.
 */
export function SettingsPage() {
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
      <PageHeader title="Settings" description="How myHCMUS looks and behaves in this browser. Changes apply at once." />

      {storageWorking ? null : (
        <Alert variant="warning" className="mb-6">
          This browser is not letting myHCMUS save settings. Your choices apply now but will not be remembered.
        </Alert>
      )}

      <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start lg:gap-8">
        <nav aria-label="Settings sections" className="sticky top-[calc(var(--header-height)+1.5rem)] hidden lg:block">
          <ul className="flex flex-col gap-1">
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`} className="flex min-h-11 items-center rounded-xl px-3 text-[0.9375rem] font-semibold text-text-muted transition-colors hover:bg-surface-muted hover:text-heading">
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex max-w-3xl flex-col gap-6">
          <AppearanceSection preferences={preferences} onChange={change} />
          <DateTimeSection preferences={preferences} onChange={change} />
          {user ? <SecuritySection user={user} /> : null}
          <RestoreSection onRestored={confirm} />
          <PlannedSection />
        </div>
      </div>

      <div role="status" aria-live="polite" className="pointer-events-none sticky bottom-4 mt-4 flex min-h-11 justify-center">
        {confirmation ? (
          <span key={confirmation.at} className="animate-fade-up rounded-pill border border-divider bg-surface px-4 py-2.5 text-sm font-semibold text-heading shadow-lg">
            {confirmation.text}
          </span>
        ) : null}
      </div>
    </>
  );
}
