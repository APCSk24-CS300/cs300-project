"use client";

import { msg } from "@/i18n/message";
import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { FormField } from "@/components/ui/FormField";
import { TextInput } from "@/components/ui/TextInput";
import { adminOrganizationsService } from "@/features/admin-organizations/services/admin-organizations.service";
import type { OrganizationMember } from "@/features/admin-organizations/types/admin-organizations";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";

type Props = {
  organizationId: string;
  /** The membership to end; the dialog is closed when this is null. */
  member: OrganizationMember | null;
  onClose: () => void;
  onEnded: () => void;
};

/** End a membership (UC-29): a reason is required, it is audited, and the person loses the scope from their next request. */
export function EndMembershipDialog({ organizationId, member, onClose, onEnded }: Props) {
  const t = useTranslations("adminOrganizations.end");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const tm = useMessage();
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || !member) return;
    setProblem(null);
    if (!reason.trim()) {
      setError(msg("adminOrganizations.end.giveReason"));
      return;
    }
    setError(null);
    setPending(true);
    try {
      await adminOrganizationsService.end(organizationId, member.membershipId, reason);
      setReason("");
      onEnded();
    } catch (e) {
      setProblem(isApiError(e) && e.message ? e.message : toUserMessage(e, "manageAccount"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={member !== null}
      title={member ? t("title", { name: member.userFullName }) : t("formLabel")}
      description={t("description")}
      onClose={() => (pending ? undefined : onClose())}
    >
      <form onSubmit={submit} noValidate aria-label={t("formLabel")} className="flex flex-col gap-4">
        <FormField label={t("reason")} size="comfortable" required error={error ?? undefined}>
          <TextInput value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} disabled={pending} />
        </FormField>
        {problem ? <Alert variant="error">{tm(problem)}</Alert> : null}
        <div className="flex justify-end gap-3 border-t border-divider pt-4">
          <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
            {t("cancel")}
          </Button>
          <Button type="submit" variant="danger" isLoading={pending} disabled={pending}>
            {pending ? t("ending") : t("formLabel")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
