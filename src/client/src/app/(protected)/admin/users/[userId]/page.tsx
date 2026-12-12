import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/PageHeader";
import { AccountDetailsView } from "@/features/admin-users/components/AccountDetailsView";

/** UC-29 steps 2-8 for one account: details, edit, change role, enable or disable. */
export default async function AccountDetailsPage({ params }: { params: Promise<{ userId: string }> }) {
  const t = await getTranslations("pages.account");
  const tUsers = await getTranslations("pages.users");
  const { userId } = await params;
  return (
    <>
      <PageHeader
        backHref="/admin/users"
        backLabel={tUsers("back")}
        title={t("title")}
        description={t("description")}
      />
      <AccountDetailsView userId={userId} />
    </>
  );
}
