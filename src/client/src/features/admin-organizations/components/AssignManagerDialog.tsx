"use client";

import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { adminOrganizationsService } from "@/features/admin-organizations/services/admin-organizations.service";
import { expectedScopeLevel, SCOPE_LEVEL_LABEL, type ScopeLevel } from "@/features/admin-organizations/types/admin-organizations";
import { adminUsersService } from "@/features/admin-users/services/admin-users.service";
import type { AccountSummary } from "@/features/admin-users/types/admin-users";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";

type Props = {
  open: boolean;
  organization: { id: string; name: string; type: string };
  onClose: () => void;
  /** Called once the server has stored the membership. */
  onAssigned: () => void;
};

const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const LEVELS = Object.keys(SCOPE_LEVEL_LABEL) as ScopeLevel[];

/**
 * Assign a manager to an organization (UC-29). The scope level starts at the one this organization type takes; the server refuses another and
 * the message is shown on the field. The form keeps what was typed on every error and blocks a second submit while one is running.
 */
export function AssignManagerDialog({ open, organization, onClose, onAssigned }: Props) {
  const t = useTranslations("adminOrganizations.assign");
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<AccountSummary[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [userId, setUserId] = useState("");
  const [responsibility, setResponsibility] = useState("");
  const [startsOn, setStartsOn] = useState(today);
  const [scopeLevel, setScopeLevel] = useState<ScopeLevel>(expectedScopeLevel(organization.type));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const tm = useMessage();
  const [pending, setPending] = useState(false);

  async function search() {
    if (searching) return;
    setSearching(true);
    setProblem(null);
    try {
      const page = await adminUsersService.listUsers({ search: typed, role: "manager", page: 1 });
      setFound(page.items);
      if (page.items.length > 0 && !page.items.some((u) => u.id === userId)) setUserId("");
    } catch (error) {
      setProblem(toUserMessage(error, "load"));
    } finally {
      setSearching(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const local: Record<string, string> = {};
    if (!userId) local.userId = t("chooseManager");
    if (!responsibility.trim()) local.responsibility = t("describe");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn)) local.startsOn = t("startDate");
    setErrors(local);
    setProblem(null);
    if (Object.keys(local).length > 0) return;
    setPending(true);
    try {
      await adminOrganizationsService.assign(organization.id, { userId, responsibility, startsOn, scopeLevel });
      onAssigned();
    } catch (error) {
      if (isApiError(error) && Object.keys(error.fieldErrors).length > 0) {
        const mapped: Record<string, string> = {};
        for (const [field, message] of Object.entries(error.fieldErrors)) mapped[field === "startsAt" ? "startsOn" : field] = message;
        setErrors(mapped);
      } else {
        setProblem(isApiError(error) && error.message ? error.message : toUserMessage(error, "manageAccount"));
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} title={t("title", { name: organization.name })} description={t("description")} onClose={() => (pending ? undefined : onClose())}>
      <form onSubmit={submit} noValidate aria-label={t("formLabel")} className="flex flex-col gap-4">
        <div className="flex items-end gap-3">
          <FormField label={t("find")} size="comfortable" hideRequirementBadge className="flex-1">
            <TextInput value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t("searchPlaceholder")} maxLength={100} disabled={pending} />
          </FormField>
          <Button type="button" variant="outline" size="sm" onClick={() => void search()} disabled={searching || pending}>
            {searching ? t("searching") : t("search")}
          </Button>
        </div>
        {found !== null && found.length === 0 ? <p className="text-sm text-text-muted">{t("noMatch")}</p> : null}
        <FormField label={t("manager")} size="comfortable" required error={errors.userId}>
          <Select
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            disabled={pending || !found || found.length === 0}
            options={(found ?? []).map((u) => ({ value: u.id, label: `${u.fullName} (${u.email})` }))}
            placeholder={found ? t("choose") : t("searchFirst")}
          />
        </FormField>
        <FormField label={t("responsibility")} size="comfortable" required error={errors.responsibility}>
          <TextInput value={responsibility} onChange={(e) => setResponsibility(e.target.value)} maxLength={200} disabled={pending} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("startsOn")} size="comfortable" required error={errors.startsOn}>
            <TextInput type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} disabled={pending} />
          </FormField>
          <FormField label={t("scopeLevel")} size="comfortable" required error={errors.scopeLevel}>
            <Select value={scopeLevel} onChange={(e) => setScopeLevel(e.target.value as ScopeLevel)} disabled={pending} options={LEVELS.map((l) => ({ value: l, label: tm(SCOPE_LEVEL_LABEL[l]) }))} />
          </FormField>
        </div>
        {problem ? <Alert variant="error">{tm(problem)}</Alert> : null}
        <div className="flex justify-end gap-3 border-t border-divider pt-4">
          <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
            {t("cancel")}
          </Button>
          <Button type="submit" isLoading={pending} disabled={pending}>
            {pending ? t("assigning") : t("submit")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
