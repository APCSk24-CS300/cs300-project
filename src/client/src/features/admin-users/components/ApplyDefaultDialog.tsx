"use client";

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
      Cancel
    </Button>
  );

  if (preview.status === "loading") {
    return (
      <div className="flex flex-col gap-4">
        <LoadingState label="Loading affected accounts…" />
        <div className="flex justify-end">{close}</div>
      </div>
    );
  }
  if (preview.status !== "success") {
    return (
      <div className="flex flex-col gap-4">
        <Alert variant="error">
          {isApiError(preview.error) && preview.error.status === 403 ? toUserMessage(preview.error, "manageAccount") : "The affected accounts could not be loaded."}
        </Alert>
        <div className="flex justify-end gap-3">
          {close}
          {isApiError(preview.error) && preview.error.status === 403 ? null : <Button onClick={preview.retry}>Retry</Button>}
        </div>
      </div>
    );
  }
  if (accounts.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-[0.9375rem] text-text">No account would change.</p>
        <div className="flex justify-end">{close}</div>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate aria-label="Apply default to existing accounts" className="flex flex-col gap-4">
      {changed ? <Alert variant="warning">The list changed. Review it again before applying.</Alert> : null}
      <p className="text-[0.9375rem] text-text">
        {accounts.length} {accounts.length === 1 ? "account" : "accounts"} will change.
      </p>
      <ul className="max-h-56 divide-y divide-divider overflow-y-auto rounded-xl border border-divider" tabIndex={0} aria-label="Accounts that will change">
        {accounts.map((a) => (
          <li key={a.userId} className="px-4 py-2.5 text-sm">
            <p className="font-medium text-heading">
              {a.fullName} <span className="font-normal text-text-muted">{a.email}{a.status === "inactive" ? " (disabled)" : ""}</span>
            </p>
            {a.added.length > 0 ? <p className="text-text-muted">Adds: {a.added.join(", ")}</p> : null}
            {a.removed.length > 0 ? <p className="text-text-muted">Removes: {a.removed.join(", ")}</p> : null}
          </li>
        ))}
      </ul>
      <FormField label="Reason for the change" size="comfortable" required error={reason.error}>
        <TextInput value={reason.reason} onChange={(e) => reason.setReason(e.target.value)} onBlur={() => reason.setTouched(true)} />
      </FormField>
      {apply.error && !conflict ? <Alert variant="error">{toUserMessage(apply.error, "manageAccount")}</Alert> : null}
      <div className="flex justify-end gap-3">
        {close}
        <Button type="submit" isLoading={apply.pending}>
          Apply to {accounts.length} {accounts.length === 1 ? "account" : "accounts"}
        </Button>
      </div>
    </form>
  );
}

/** "Apply default to existing accounts": the affected accounts are shown first and exactly those change (FR-005). */
export function ApplyDefaultDialog({ set, open, onClose, onApplied }: BodyProps & { open: boolean }) {
  return (
    <Dialog
      open={open}
      title={`Apply the ${ROLE_LABEL[set.role]} default`}
      description="Each listed account gets the saved default of its role. Your own account is never included."
      onClose={onClose}
    >
      <Body set={set} onClose={onClose} onApplied={onApplied} />
    </Dialog>
  );
}
