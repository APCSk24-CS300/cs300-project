import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { ImportWizard } from "@/features/admin-users/components/ImportWizard";

/** Bulk import of accounts or roles (UC-29 steps 3-8): upload, review, confirm. */
export default function ImportUsersPage() {
  const t = useTranslations("pages.importUsers");
  const tUsers = useTranslations("pages.users");
  return (
    <>
      <PageHeader
        backHref="/admin/users"
        backLabel={tUsers("back")}
        title={t("title")}
        description={t("description")}
      />
      <ImportWizard />
    </>
  );
}
