"use client";

import { msg } from "@/i18n/message";
import { useMessage } from "@/i18n/useMessage";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { LoadingState } from "@/components/ui/LoadingState";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { TextInput } from "@/components/ui/TextInput";
import { toUserMessage } from "@/libs/error-messages";
import { ROLE_LABEL } from "@/libs/roles";
import { ApplyDefaultDialog } from "@/features/admin-users/components/ApplyDefaultDialog";
import { ChangeErrors, useChange, useReason } from "@/features/admin-users/components/ChangeFeedback";
import { PermissionChecklist } from "@/features/admin-users/components/PermissionChecklist";
import { useRolePermissionEditor } from "@/features/admin-users/hooks/useRolePermissionEditor";
import { adminUsersService } from "@/features/admin-users/services/admin-users.service";
import type { RolePermissionSet } from "@/features/admin-users/types/admin-users";

/** Never part of a default: it is given to one account at a time (D-010). */
const NEVER_DEFAULT = "administrators.manage";

interface RoleCardProps {
  set: RolePermissionSet;
  onSaved: (set: RolePermissionSet) => void;
  onConflict: () => void;
}

function RoleCard({ set, onSaved, onConflict, onApplied }: RoleCardProps & { onApplied: (message: string) => void }) {
  const tRoot = useTranslations();
  const [selected, setSelected] = useState<string[]>(() => set.permissions.map((p) => p.id));
  const [confirming, setConfirming] = useState(false);
  const [applying, setApplying] = useState(false);
  const reason = useReason();
  const change = useChange(onConflict);

  const current = new Set(set.permissions.map((p) => p.id));
  const offered = set.allowed.filter((p) => p.code !== NEVER_DEFAULT);
  const added = offered.filter((p) => selected.includes(p.id) && !current.has(p.id));
  const removed = set.permissions.filter((p) => !selected.includes(p.id));
  const unchanged = added.length === 0 && removed.length === 0;
  const label = tRoot(ROLE_LABEL[set.role]);
  const msgRole = msg(ROLE_LABEL[set.role]);
  const t = useTranslations("adminUsers.roleDefaults");

  function review(event: FormEvent) {
    event.preventDefault();
    reason.setTouched(true);
    if (!reason.valid || unchanged) return;
    setConfirming(true);
  }

  async function confirm() {
    setConfirming(false);
    const saved = await change.run(() => adminUsersService.replaceRolePermissions(set.roleId, selected, reason.reason, set.version));
    if (saved) {
      reason.reset();
      onSaved(saved);
    }
  }

  return (
    <SurfaceCard className="p-6">
      <form onSubmit={review} noValidate aria-label={t("ofRole", { role: label })} className="flex flex-col gap-4">
        <h3 className="text-lg font-semibold text-heading">{label}</h3>
        <p className="text-sm text-text-muted">
          {t("allowed")}{" "}
          <span className="font-mono text-[0.8125rem]">{set.allowed.map((p) => p.code).join(", ") || t("none")}</span>
        </p>
        <PermissionChecklist
          legend={t("defaultsOf", { role: label })}
          allowed={offered}
          selected={selected}
          onChange={setSelected}
          disabled={change.pending}
        />
        {!unchanged ? (
          <p className="text-sm text-text-muted" role="status">
            {added.length > 0 ? `${t("adds", { list: added.map((p) => p.code).join(", ") })} ` : ""}
            {removed.length > 0 ? t("removes", { list: removed.map((p) => p.code).join(", ") }) : ""}
          </p>
        ) : null}
        <FormField label={t("reason")} size="comfortable" required error={reason.error}>
          <TextInput value={reason.reason} onChange={(e) => reason.setReason(e.target.value)} onBlur={() => reason.setTouched(true)} />
        </FormField>
        <ChangeErrors change={change} />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" isLoading={change.pending} disabled={unchanged}>
            {t("review")}
          </Button>
          <Button variant="ghost" className="border border-divider" disabled={!unchanged || change.pending} onClick={() => setApplying(true)}>
            {t("apply")}
          </Button>
        </div>
      </form>
      <ConfirmDialog open={confirming} title={t("question", { role: label })} confirmLabel={t("save")} onConfirm={confirm} onCancel={() => setConfirming(false)}>
        {added.length > 0 ? `${t("confirmAdds", { list: added.map((p) => p.code).join(", ") })} ` : ""}
        {removed.length > 0 ? `${t("confirmRemoves", { list: removed.map((p) => p.code).join(", ") })} ` : ""}
        {t("onlyNew")}
      </ConfirmDialog>
      <ApplyDefaultDialog
        set={set}
        open={applying}
        onClose={() => setApplying(false)}
        onApplied={(updated) => {
          setApplying(false);
          onApplied(msg("adminUsers.roleDefaults.applied", { role: msgRole, count: updated }));
        }}
      />
    </SurfaceCard>
  );
}

/** UC-29 step 3: the default permissions of each role, inside its fixed allowed set (spec 008 FR-001, FR-003 to FR-005). */
export function RolePermissionsEditor() {
  const t = useTranslations("adminUsers.roleDefaults");
  const tm = useMessage();
  const resource = useRolePermissionEditor();
  const [saved, setSaved] = useState<Record<string, RolePermissionSet>>({});
  const [message, setMessage] = useState<string | null>(null);

  if (resource.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;
  if (resource.status === "loading") return <LoadingState label={t("loading")} />;
  if (resource.status === "error" || !resource.data) {
    return <ErrorState title={t("failed")} description={toUserMessage(resource.error, "load")} onRetry={resource.retry} />;
  }
  const roles = resource.data;
  if (roles.length === 0) {
    return <p className="text-[0.9375rem] text-text-muted">{t("noRoles")}</p>;
  }

  return (
    <section aria-labelledby="role-permissions-editor" className="flex flex-col gap-4">
      <h2 id="role-permissions-editor" className="text-xl font-semibold text-heading">
        {t("title")}
      </h2>
      <p className="text-sm text-text-muted">
        {t("intro")}
      </p>
      {message ? <Alert variant="success">{tm(message)}</Alert> : null}
      {roles.map((role) => {
        const current = saved[role.roleId] && saved[role.roleId].version > role.version ? saved[role.roleId] : role;
        return (
          <RoleCard
            key={`${role.roleId}-${current.version}`}
            set={current}
            onApplied={setMessage}
            onSaved={(next) => {
              setSaved((prev) => ({ ...prev, [next.roleId]: next }));
              setMessage(msg("adminUsers.roleDefaults.saved", { role: msg(ROLE_LABEL[next.role]) }));
            }}
            onConflict={() => {
              setSaved({});
              setMessage(null);
              resource.retry();
            }}
          />
        );
      })}
    </section>
  );
}
