"use client";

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
import { ChangeErrors, useChange, useReason } from "@/features/admin-users/components/ChangeFeedback";
import { useRolePermissionEditor } from "@/features/admin-users/hooks/useRolePermissionEditor";
import { adminUsersService } from "@/features/admin-users/services/admin-users.service";
import type { PermissionOption, RolePermissionSet } from "@/features/admin-users/types/admin-users";

interface RoleCardProps {
  set: RolePermissionSet;
  all: PermissionOption[];
  onSaved: (set: RolePermissionSet) => void;
  onConflict: () => void;
}

function RoleCard({ set, all, onSaved, onConflict }: RoleCardProps) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(set.permissions.map((p) => p.id)));
  const [confirming, setConfirming] = useState(false);
  const reason = useReason();
  const change = useChange(onConflict);

  const current = new Set(set.permissions.map((p) => p.id));
  const added = all.filter((p) => selected.has(p.id) && !current.has(p.id));
  const removed = all.filter((p) => !selected.has(p.id) && current.has(p.id));
  const unchanged = added.length === 0 && removed.length === 0;
  const label = ROLE_LABEL[set.role];

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function review(event: FormEvent) {
    event.preventDefault();
    reason.setTouched(true);
    if (!reason.valid || unchanged) return;
    setConfirming(true);
  }

  async function confirm() {
    setConfirming(false);
    const saved = await change.run(() => adminUsersService.replaceRolePermissions(set.roleId, [...selected], reason.reason, set.version));
    if (saved) {
      reason.reset();
      onSaved(saved);
    }
  }

  return (
    <SurfaceCard className="p-6">
      <form onSubmit={review} noValidate aria-label={`Permissions of ${label}`} className="flex flex-col gap-4">
        <h3 className="text-lg font-semibold text-heading">{label}</h3>
        <fieldset className="flex flex-col gap-2.5">
          <legend className="sr-only">Permissions granted to {label}</legend>
          {all.map((p) => (
            <label key={p.id} className="flex cursor-pointer items-start gap-3 text-[15px] text-text">
              <input type="checkbox" className="mt-1 size-4 accent-primary" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
              <span>
                {p.description || p.code} <span className="font-mono text-[13px] text-text-muted">({p.code})</span>
              </span>
            </label>
          ))}
        </fieldset>
        {!unchanged ? (
          <p className="text-sm text-text-muted" role="status">
            {added.length > 0 ? `Adds: ${added.map((p) => p.code).join(", ")}. ` : ""}
            {removed.length > 0 ? `Removes: ${removed.map((p) => p.code).join(", ")}.` : ""}
          </p>
        ) : null}
        <FormField label="Reason for the change" size="comfortable" required error={reason.error}>
          <TextInput value={reason.reason} onChange={(e) => reason.setReason(e.target.value)} onBlur={() => reason.setTouched(true)} />
        </FormField>
        <ChangeErrors change={change} />
        <div>
          <Button type="submit" isLoading={change.pending} disabled={unchanged}>
            Review permission change
          </Button>
        </div>
      </form>
      <ConfirmDialog open={confirming} title={`Change the permissions of ${label}?`} confirmLabel="Save permissions" onConfirm={confirm} onCancel={() => setConfirming(false)}>
        {added.length > 0 ? `Adds ${added.map((p) => p.code).join(", ")}. ` : ""}
        {removed.length > 0 ? `Removes ${removed.map((p) => p.code).join(", ")}. ` : ""}
        Every account with this role is affected on its next request.
      </ConfirmDialog>
    </SurfaceCard>
  );
}

/** UC-29 step 3: edit which permissions each of the three roles grants (spec FR-005). */
export function RolePermissionsEditor() {
  const resource = useRolePermissionEditor();
  const [saved, setSaved] = useState<Record<string, RolePermissionSet>>({});
  const [message, setMessage] = useState<string | null>(null);

  if (resource.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;
  if (resource.status === "loading") return <LoadingState label="Loading permissions…" />;
  if (resource.status === "error" || !resource.data) {
    return <ErrorState title="The permissions could not be loaded" description={toUserMessage(resource.error, "load")} onRetry={resource.retry} />;
  }
  const { roles, permissions } = resource.data;
  if (roles.length === 0 || permissions.length === 0) {
    return <p className="text-[15px] text-text-muted">No roles or permissions are configured.</p>;
  }

  return (
    <section aria-labelledby="role-permissions-editor" className="flex flex-col gap-4">
      <h2 id="role-permissions-editor" className="text-xl font-semibold text-heading">
        Role permissions
      </h2>
      {message ? <Alert variant="success">{message}</Alert> : null}
      {roles.map((role) => {
        const current = saved[role.roleId] && saved[role.roleId].version > role.version ? saved[role.roleId] : role;
        return (
          <RoleCard
            key={`${role.roleId}-${current.version}`}
            set={current}
            all={permissions}
            onSaved={(next) => {
              setSaved((prev) => ({ ...prev, [next.roleId]: next }));
              setMessage(`Permissions of ${ROLE_LABEL[next.role]} saved. They apply on each affected account's next request.`);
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
