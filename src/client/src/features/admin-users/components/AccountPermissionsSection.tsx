"use client";

import { msg } from "@/i18n/message";
import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { FormField } from "@/components/ui/FormField";
import { LoadingState } from "@/components/ui/LoadingState";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { TextInput } from "@/components/ui/TextInput";
import { toUserMessage } from "@/libs/error-messages";
import { ChangeErrors, useChange, useReason } from "@/features/admin-users/components/ChangeFeedback";
import { PermissionChecklist } from "@/features/admin-users/components/PermissionChecklist";
import { adminUsersService } from "@/features/admin-users/services/admin-users.service";
import type { AccountDetails, AccountPermissions, PermissionReadOnlyReason } from "@/features/admin-users/types/admin-users";
import { useAsyncResource } from "@/hooks/useAsyncResource";

const READ_ONLY: Record<PermissionReadOnlyReason, string> = {
  self: msg("adminUsers.permissions.self"),
  administrators_manage_required: msg("adminUsers.permissions.adminsRequired"),
  roles_manage_required: msg("adminUsers.permissions.rolesRequired"),
};

type SectionCallbacks = {
  onSaved: (message: string) => void;
  /** Loads the latest account after another administrator changed it. */
  onConflict: () => void;
};

type EditorProps = SectionCallbacks & {
  account: AccountDetails;
  data: AccountPermissions;
};

function Editor({ account, data, onSaved, onConflict }: EditorProps) {
  const t = useTranslations("adminUsers.permissions");
  const current = data.permissions.map((p) => p.id);
  const [selected, setSelected] = useState<string[]>(current);
  const [confirming, setConfirming] = useState(false);
  const reason = useReason();
  const change = useChange(onConflict);

  const added = data.allowed.filter((p) => selected.includes(p.id) && !current.includes(p.id)).map((p) => p.code);
  const removed = data.permissions.filter((p) => !selected.includes(p.id)).map((p) => p.code);
  const unchanged = added.length === 0 && removed.length === 0;

  function review(event: FormEvent) {
    event.preventDefault();
    reason.setTouched(true);
    if (!reason.valid || unchanged) return;
    setConfirming(true);
  }

  async function confirm() {
    setConfirming(false);
    // Only ids the role allows are sent, so a stale selection can never exceed the ceiling.
    const ids = selected.filter((id) => data.allowed.some((p) => p.id === id));
    const saved = await change.run(() => adminUsersService.replaceAccountPermissions(account.id, ids, reason.reason, data.version));
    if (saved) {
      reason.reset();
      onSaved(msg("adminUsers.permissions.saved"));
    }
  }

  return (
    <form onSubmit={review} noValidate aria-label={t("formLabel")} className="flex flex-col gap-4">
      {data.permissions.length === 0 ? <p className="text-[0.9375rem] text-text-muted">{t("none")}</p> : null}
      <PermissionChecklist
        legend={t("ofName", { name: account.fullName })}
        allowed={data.allowed}
        selected={selected}
        onChange={setSelected}
        disabled={change.pending}
      />
      {!unchanged ? (
        <p className="text-sm text-text-muted" role="status">
          {added.length > 0 ? `${t("adds", { list: added.join(", ") })} ` : ""}
          {removed.length > 0 ? t("removes", { list: removed.join(", ") }) : ""}
        </p>
      ) : null}
      <FormField label={t("reason")} size="comfortable" required error={reason.error}>
        <TextInput value={reason.reason} onChange={(e) => reason.setReason(e.target.value)} onBlur={() => reason.setTouched(true)} />
      </FormField>
      <ChangeErrors change={change} />
      <div>
        <Button type="submit" isLoading={change.pending} disabled={unchanged}>
          {t("review")}
        </Button>
      </div>
      <ConfirmDialog open={confirming} title={t("question")} confirmLabel={t("save")} onConfirm={confirm} onCancel={() => setConfirming(false)}>
        {added.length > 0 ? `${t("confirmAdds", { list: added.join(", ") })} ` : ""}
        {removed.length > 0 ? `${t("confirmRemoves", { list: removed.join(", ") })} ` : ""}
        {t("onlyAffected", { name: account.fullName })}
      </ConfirmDialog>
    </form>
  );
}

function ReadOnly({ data, reason }: { data: AccountPermissions; reason: PermissionReadOnlyReason }) {
  const t = useTranslations("adminUsers.permissions");
  const tm = useMessage();
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-text-muted">{tm(READ_ONLY[reason])}</p>
      {data.permissions.length === 0 ? (
        <p className="text-[0.9375rem] text-text-muted">{t("none")}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {data.permissions.map((p) => (
            <li key={p.id} className="rounded-pill bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-heading">
              {p.code}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The permission set of one account (spec 008 FR-010, FR-013, FR-019). */
export function AccountPermissionsSection({ account, onSaved, onConflict }: SectionCallbacks & { account: AccountDetails }) {
  const t = useTranslations("adminUsers.permissions");
  const tm = useMessage();
  const resource = useAsyncResource<AccountPermissions>(() => adminUsersService.getAccountPermissions(account.id), [account.id, account.version]);

  return (
    <SurfaceCard className="flex flex-col gap-4 p-6">
      <h2 className="text-lg font-semibold text-heading">{t("title")}</h2>
      {!account.role ? (
        <p className="text-[0.9375rem] text-text-muted">{t("none")}</p>
      ) : resource.status === "loading" ? (
        <LoadingState label={t("loading")} />
      ) : resource.status === "forbidden" ? (
        <p className="text-[0.9375rem] text-text-muted">{t("forbidden")}</p>
      ) : resource.status === "error" || !resource.data ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[0.9375rem] text-danger">
            {t("failed", { reason: tm(toUserMessage(resource.error, "load")) })}
          </p>
          <Button variant="ghost" size="sm" className="border border-divider" onClick={resource.retry}>
            {t("retry")}
          </Button>
        </div>
      ) : resource.data.readOnlyReason ? (
        <ReadOnly data={resource.data} reason={resource.data.readOnlyReason} />
      ) : (
        <Editor
          key={resource.data.version}
          account={account}
          data={resource.data}
          onSaved={onSaved}
          onConflict={() => {
            resource.retry();
            onConflict();
          }}
        />
      )}
    </SurfaceCard>
  );
}
