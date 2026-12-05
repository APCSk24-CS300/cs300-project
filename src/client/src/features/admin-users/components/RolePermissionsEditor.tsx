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
  const label = ROLE_LABEL[set.role];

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
      <form onSubmit={review} noValidate aria-label={`Permissions of ${label}`} className="flex flex-col gap-4">
        <h3 className="text-lg font-semibold text-heading">{label}</h3>
        <p className="text-sm text-text-muted">
          Allowed for this role (fixed, changed only by a database migration):{" "}
          <span className="font-mono text-[0.8125rem]">{set.allowed.map((p) => p.code).join(", ") || "none"}</span>
        </p>
        <PermissionChecklist
          legend={`Default permissions of ${label}`}
          allowed={offered}
          selected={selected}
          onChange={setSelected}
          disabled={change.pending}
        />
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
        <div className="flex flex-wrap gap-3">
          <Button type="submit" isLoading={change.pending} disabled={unchanged}>
            Review permission change
          </Button>
          <Button variant="ghost" className="border border-divider" disabled={!unchanged || change.pending} onClick={() => setApplying(true)}>
            Apply default to existing accounts
          </Button>
        </div>
      </form>
      <ConfirmDialog open={confirming} title={`Change the permissions of ${label}?`} confirmLabel="Save permissions" onConfirm={confirm} onCancel={() => setConfirming(false)}>
        {added.length > 0 ? `Adds ${added.map((p) => p.code).join(", ")}. ` : ""}
        {removed.length > 0 ? `Removes ${removed.map((p) => p.code).join(", ")}. ` : ""}
        Only accounts created afterwards receive the new default. Existing accounts keep their permissions.
      </ConfirmDialog>
      <ApplyDefaultDialog
        set={set}
        open={applying}
        onClose={() => setApplying(false)}
        onApplied={(updated) => {
          setApplying(false);
          onApplied(`The ${label} default was applied to ${updated} ${updated === 1 ? "account" : "accounts"}.`);
        }}
      />
    </SurfaceCard>
  );
}

/** UC-29 step 3: the default permissions of each role, inside its fixed allowed set (spec 008 FR-001, FR-003 to FR-005). */
export function RolePermissionsEditor() {
  const resource = useRolePermissionEditor();
  const [saved, setSaved] = useState<Record<string, RolePermissionSet>>({});
  const [message, setMessage] = useState<string | null>(null);

  if (resource.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;
  if (resource.status === "loading") return <LoadingState label="Loading permissions…" />;
  if (resource.status === "error" || !resource.data) {
    return <ErrorState title="The permissions could not be loaded" description={toUserMessage(resource.error, "load")} onRetry={resource.retry} />;
  }
  const roles = resource.data;
  if (roles.length === 0) {
    return <p className="text-[0.9375rem] text-text-muted">No roles are configured.</p>;
  }

  return (
    <section aria-labelledby="role-permissions-editor" className="flex flex-col gap-4">
      <h2 id="role-permissions-editor" className="text-xl font-semibold text-heading">
        Role defaults
      </h2>
      <p className="text-sm text-text-muted">
        The default is copied to new accounts. To change one existing account, open it from the list above.
      </p>
      {message ? <Alert variant="success">{message}</Alert> : null}
      {roles.map((role) => {
        const current = saved[role.roleId] && saved[role.roleId].version > role.version ? saved[role.roleId] : role;
        return (
          <RoleCard
            key={`${role.roleId}-${current.version}`}
            set={current}
            onApplied={setMessage}
            onSaved={(next) => {
              setSaved((prev) => ({ ...prev, [next.roleId]: next }));
              setMessage(`Permissions of ${ROLE_LABEL[next.role]} saved. New accounts receive them; existing accounts are unchanged.`);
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
