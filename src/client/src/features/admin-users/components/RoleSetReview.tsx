"use client";

import { useEffect } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAuth } from "@/hooks/useAuth";
import { toUserMessage } from "@/libs/error-messages";
import { ROLE_LABEL, type RoleCode } from "@/libs/roles";
import { PermissionChecklist } from "@/features/admin-users/components/PermissionChecklist";
import { useRoleSet } from "@/features/admin-users/hooks/useRoleSet";

type RoleSetReviewProps = {
  role: RoleCode;
  /** The reviewed set; null until the default has been read. */
  selected: string[] | null;
  onChange: (ids: string[]) => void;
  disabled?: boolean;
};

/** The permissions an account is about to receive with a role: pre-filled with the default, editable (FR-008, FR-009). */
export function RoleSetReview({ role, selected, onChange, disabled }: RoleSetReviewProps) {
  const set = useRoleSet(role);
  const { user } = useAuth();
  // Only hides the controls: the server refuses a changed set without this right (constitution C-IV).
  const mayEdit = user?.permissions.includes("roles.manage") ?? true;
  const defaults = set.data?.permissions;

  useEffect(() => {
    if (defaults && selected === null) onChange(defaults.map((p) => p.id));
  }, [defaults, selected, onChange]);

  return (
    <section aria-label={`Permissions for ${ROLE_LABEL[role]}`} className="flex flex-col gap-3 rounded-2xl border border-divider bg-surface p-5">
      <h3 className="text-base font-semibold text-heading">Permissions for {ROLE_LABEL[role]}</h3>
      {set.status === "loading" ? (
        <LoadingState label="Loading permissions…" />
      ) : set.status === "success" && set.data ? (
        <>
          <p className="text-sm text-text-muted">
            Starts from the default of the role. Only permissions this role can hold are listed.
            {mayEdit ? "" : " Changing it needs the right to edit permissions."}
          </p>
          <PermissionChecklist
            legend={`Permissions for ${ROLE_LABEL[role]}`}
            allowed={set.data.allowed}
            selected={selected ?? []}
            onChange={onChange}
            disabled={disabled || !mayEdit}
          />
          <div>
            <Button variant="ghost" size="sm" className="border border-divider" disabled={disabled || !mayEdit} onClick={() => onChange(set.data!.permissions.map((p) => p.id))}>
              Reset to the role default
            </Button>
          </div>
        </>
      ) : set.status === "success" ? (
        <p className="text-[0.9375rem] text-text-muted">This role is not configured.</p>
      ) : (
        <Alert variant="error">
          <span>{set.status === "forbidden" ? toUserMessage(set.error, "load") : "The permissions could not be loaded."} </span>
          <button type="button" className="font-semibold underline" onClick={set.retry}>
            Retry
          </button>
        </Alert>
      )}
    </section>
  );
}
