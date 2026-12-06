import { Button } from "@/components/ui/Button";
import type { CurrentUser } from "@/features/auth/types/auth";
import { CHANGE_PASSWORD_ANCHOR, PROFILE_PATH } from "@/libs/route-access";
import { ROLE_LABEL } from "@/libs/roles";
import { SettingsSection } from "./SettingsSection";

/** Read-only account facts the app already holds, and the way to the password form (FR-018, FR-019). */
export function SecuritySection({ user }: { user: CurrentUser }) {
  const facts = [
    ["Account", user.fullName],
    ["Email", user.email],
    ["Role", ROLE_LABEL[user.role]],
  ];
  return (
    <SettingsSection id="security" title="Security" description="The account you are signed in with on this browser.">
      <dl className="grid gap-4 sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-divider bg-surface-muted/40 px-4 py-3">
            <dt className="text-sm font-medium text-text-muted">{label}</dt>
            <dd className="mt-1 break-words text-base font-semibold text-heading">{value}</dd>
          </div>
        ))}
      </dl>
      <Button href={`${PROFILE_PATH}#${CHANGE_PASSWORD_ANCHOR}`} variant="outline" className="w-fit">
        Change password
      </Button>
    </SettingsSection>
  );
}
