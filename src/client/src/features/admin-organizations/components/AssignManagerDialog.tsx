"use client";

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
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<AccountSummary[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [userId, setUserId] = useState("");
  const [responsibility, setResponsibility] = useState("");
  const [startsOn, setStartsOn] = useState(today);
  const [scopeLevel, setScopeLevel] = useState<ScopeLevel>(expectedScopeLevel(organization.type));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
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
    if (!userId) local.userId = "Search for a manager and choose one";
    if (!responsibility.trim()) local.responsibility = "Describe the responsibility";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn)) local.startsOn = "Choose the start date";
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
    <Dialog open={open} title={`Assign a manager to ${organization.name}`} description="The manager can act on this organization from their next request." onClose={() => (pending ? undefined : onClose())}>
      <form onSubmit={submit} noValidate aria-label="Assign a manager" className="flex flex-col gap-4">
        <div className="flex items-end gap-3">
          <FormField label="Find a manager" size="comfortable" hideRequirementBadge className="flex-1">
            <TextInput value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name or email" maxLength={100} disabled={pending} />
          </FormField>
          <Button type="button" variant="outline" size="sm" onClick={() => void search()} disabled={searching || pending}>
            {searching ? "Searching…" : "Search"}
          </Button>
        </div>
        {found !== null && found.length === 0 ? <p className="text-sm text-text-muted">No manager account matches.</p> : null}
        <FormField label="Manager" size="comfortable" required error={errors.userId}>
          <Select
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            disabled={pending || !found || found.length === 0}
            options={(found ?? []).map((u) => ({ value: u.id, label: `${u.fullName} (${u.email})` }))}
            placeholder={found ? "Choose" : "Search first"}
          />
        </FormField>
        <FormField label="Responsibility" size="comfortable" required error={errors.responsibility}>
          <TextInput value={responsibility} onChange={(e) => setResponsibility(e.target.value)} maxLength={200} disabled={pending} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Starts on" size="comfortable" required error={errors.startsOn}>
            <TextInput type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} disabled={pending} />
          </FormField>
          <FormField label="Scope level" size="comfortable" required error={errors.scopeLevel}>
            <Select value={scopeLevel} onChange={(e) => setScopeLevel(e.target.value as ScopeLevel)} disabled={pending} options={LEVELS.map((l) => ({ value: l, label: SCOPE_LEVEL_LABEL[l] }))} />
          </FormField>
        </div>
        {problem ? <Alert variant="error">{problem}</Alert> : null}
        <div className="flex justify-end gap-3 border-t border-divider pt-4">
          <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" isLoading={pending} disabled={pending}>
            {pending ? "Assigning…" : "Assign manager"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
