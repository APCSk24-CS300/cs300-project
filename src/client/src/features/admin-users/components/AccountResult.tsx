import { useTranslations } from "next-intl";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { CopyField } from "@/components/ui/CopyField";
import { ROLE_LABEL } from "@/libs/roles";
import type { CreatedAccount } from "@/features/admin-users/types/admin-users";

/** UC-29 step 8: the created account and its temporary password, shown once (FR-036c). */
export function AccountResult({ created, onCreateAnother }: { created: CreatedAccount; onCreateAnother: () => void }) {
  const tRoot = useTranslations();
  const t = useTranslations("adminUsers.result");
  const { account, temporaryPassword } = created;
  return (
    <div className="flex flex-col gap-5">
      <Alert variant="success" title={t("title")}>
        {t("canSignIn", { name: account.fullName, email: account.email, role: account.role ? tRoot(ROLE_LABEL[account.role]) : "—" })}
      </Alert>
      <CopyField label={t("temporaryPassword")} value={temporaryPassword} />
      <p className="text-[0.9375rem] leading-relaxed text-text-muted">
        {t("once")}
      </p>
      <div className="flex flex-wrap justify-end gap-3 border-t border-divider pt-5">
        <Button
          variant="ghost"
          className="border border-divider bg-surface hover:bg-surface-muted"
          onClick={onCreateAnother}
        >
          {t("another")}
        </Button>
        <Button href="/admin/users">{t("back")}</Button>
      </div>
    </div>
  );
}
