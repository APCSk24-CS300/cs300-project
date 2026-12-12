"use client";

import { useMessage } from "@/i18n/useMessage";
import { useTranslations } from "next-intl";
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
  const tm = useMessage();
  const tRoot = useTranslations();
  const t = useTranslations("adminUsers.roleSet");
  const set = useRoleSet(role);
  const { user } = useAuth();
  // Only hides the controls: the server refuses a changed set without this right (constitution C-IV).
  const mayEdit = user?.permissions.includes("roles.manage") ?? true;
  const defaults = set.data?.permissions;

  useEffect(() => {
    if (defaults && selected === null) onChange(defaults.map((p) => p.id));
  }, [defaults, selected, onChange]);

  return (
    <section aria-label={t("label", { role: tRoot(ROLE_LABEL[role]) })} className="flex flex-col gap-3 rounded-2xl border border-divider bg-surface p-5">
      <h3 className="text-base font-semibold text-heading">{t("label", { role: tRoot(ROLE_LABEL[role]) })}</h3>
      {set.status === "loading" ? (
        <LoadingState label={t("loading")} />
      ) : set.status === "success" && set.data ? (
        <>
          <p className="text-sm text-text-muted">
            {t("intro")}
            {mayEdit ? "" : ` ${t("needsRight")}`}
          </p>
          <PermissionChecklist
            legend={t("label", { role: tRoot(ROLE_LABEL[role]) })}
            allowed={set.data.allowed}
            selected={selected ?? []}
            onChange={onChange}
            disabled={disabled || !mayEdit}
          />
          <div>
            <Button variant="ghost" size="sm" className="border border-divider" disabled={disabled || !mayEdit} onClick={() => onChange(set.data!.permissions.map((p) => p.id))}>
              {t("reset")}
            </Button>
          </div>
        </>
      ) : set.status === "success" ? (
        <p className="text-[0.9375rem] text-text-muted">{t("notConfigured")}</p>
      ) : (
        <Alert variant="error">
          <span>{set.status === "forbidden" ? tm(toUserMessage(set.error, "load")) : t("failed")} </span>
          <button type="button" className="font-semibold underline" onClick={set.retry}>
            {t("retry")}
          </button>
        </Alert>
      )}
    </section>
  );
}
