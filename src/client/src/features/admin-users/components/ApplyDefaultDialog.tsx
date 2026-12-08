"use client";

import { useMessage } from "@/i18n/useMessage";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { FormField } from "@/components/ui/FormField";
import { LoadingState } from "@/components/ui/LoadingState";
import { TextInput } from "@/components/ui/TextInput";
import { toUserMessage } from "@/libs/error-messages";
import { ROLE_LABEL } from "@/libs/roles";
import { useReason } from "@/features/admin-users/components/ChangeFeedback";
import { useAccountMutation } from "@/features/admin-users/hooks/useAccount";
import { adminUsersService } from "@/features/admin-users/services/admin-users.service";
import type { DefaultApplicationPreview, RolePermissionSet } from "@/features/admin-users/types/admin-users";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";

type BodyProps = {
  set: RolePermissionSet;
  onClose: () => void;
  onApplied: (updated: number) => void;
};

function Body({ set, onClose, onApplied }: BodyProps) {
  const t = useTranslations("adminUsers.applyDefault");
  const tm = useMessage();
  const preview = useAsyncResource<DefaultApplicationPreview>(() => adminUsersService.previewDefaultApplication(set.roleId), [set.roleId]);
  const reason = useReason();
  const apply = useAccountMutation();
  // Set when the list changed between showing it and confirming it.
  const [changed, setChanged] = useState(false);
  const conflict = isApiError(apply.error) && apply.error.code === "PRECONDITION_FAILED";
  const accounts = preview.data?.accounts ?? [];

  async function submit(event: FormEvent) {
    event.preventDefault();
    reason.setTouched(true);
    if (!reason.valid || !preview.data || accounts.length === 0) return;
    const { version } = preview.data;
    setChanged(false);
    const updated = await apply.run(async () => {
      try {
        return await adminUsersService.applyDefault(set.roleId, accounts.map((a) => a.userId), reason.reason, version);
      } catch (cause) {
        if (isApiError(cause) && cause.code === "PRECONDITION_FAILED") {
          setChanged(true);
          preview.retry();
        }
        throw cause;
      }
    });
    if (updated !== null) onApplied(updated);
  }

  const close = (
    <Button variant="ghost" onClick={onClose} disabled={apply.pending}>
      {t("cancel")}
    </Button>
  );

  if (preview.status === "loading") {
    return (
      <div className="flex flex-col gap-4">
        <LoadingState label={t("loading")} />
        <div className="flex justify-end">{close}</div>
      </div>
    );
  }
  if (preview.status !== "success") {
    return (
      <div className="flex flex-col gap-4">
        <Alert variant="error">
          {isApiError(preview.error) && preview.error.status === 403 ? tm(toUserMessage(preview.error, "manageAccount")) : t("failed")}
        </Alert>
        <div className="flex justify-end gap-3">
          {close}
          {isApiError(preview.error) && preview.error.status === 403 ? null : <Button onClick={preview.retry}>{t("retry")}</Button>}
        </div>
      </div>
    );
  }
  if (accounts.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-[0.9375rem] text-text">{t("none")}</p>
        <div className="flex justify-end">{close}</div>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate aria-label={t("formLabel")} className="flex flex-col gap-4">
      {changed ? <Alert variant="warning">{t("changed")}</Alert> : null}
      <p className="text-[0.9375rem] text-text">
        {t("willChange", { count: accounts.length })}
      </p>
      <ul className="max-h-56 divide-y divide-divider overflow-y-auto rounded-xl border border-divider" tabIndex={0} aria-label={t("listLabel")}>
        {accounts.map((a) => (
          <li key={a.userId} className="px-4 py-2.5 text-sm">
            <p className="font-medium text-heading">
              {a.fullName} <span className="font-normal text-text-muted">{a.email}{a.status === "inactive" ? ` ${t("disabled")}` : ""}</span>
            </p>
            {a.added.length > 0 ? <p className="text-text-muted">{t("adds", { list: a.added.join(", ") })}</p> : null}
            {a.removed.length > 0 ? <p className="text-text-muted">{t("removes", { list: a.removed.join(", ") })}</p> : null}
          </li>
        ))}
      </ul>
      <FormField label={t("reason")} size="comfortable" required error={reason.error}>
        <TextInput value={reason.reason} onChange={(e) => reason.setReason(e.target.value)} onBlur={() => reason.setTouched(true)} />
      </FormField>
      {apply.error && !conflict ? <Alert variant="error">{tm(toUserMessage(apply.error, "manageAccount"))}</Alert> : null}
      <div className="flex justify-end gap-3">
        {close}
        <Button type="submit" isLoading={apply.pending}>
          {t("submit", { count: accounts.length })}
        </Button>
      </div>
    </form>
  );
}

/** "Apply default to existing accounts": the affected accounts are shown first and exactly those change (FR-005). */
export function ApplyDefaultDialog({ set, open, onClose, onApplied }: BodyProps & { open: boolean }) {
  const tRoot = useTranslations();
  const t = useTranslations("adminUsers.applyDefault");
  return (
    <Dialog
      open={open}
      title={t("title", { role: tRoot(ROLE_LABEL[set.role]) })}
      description={t("description")}
      onClose={onClose}
    >
      <Body set={set} onClose={onClose} onApplied={onApplied} />
    </Dialog>
  );
}
