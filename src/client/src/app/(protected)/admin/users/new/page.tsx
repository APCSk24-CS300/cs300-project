import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { CreateAccountWizard } from "@/features/admin-users/components/CreateAccountWizard";

/** UC-29 steps 3–8 (subset): create one account with exactly one role. */
export default function CreateAccountPage() {
  const t = useTranslations("pages.newUser");
  const tUsers = useTranslations("pages.users");
  return (
    <>
      <PageHeader
        backHref="/admin/users"
        backLabel={tUsers("back")}
        title={t("title")}
        description={t("description")}
      />
      <CreateAccountWizard />
    </>
  );
}
