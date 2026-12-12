import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { OrganizationManagersView } from "@/features/admin-organizations/components/OrganizationManagersView";

/** Organization managers (UC-29, spec 007 D-054): who manages which organization, and at which level. */
export default function OrganizationManagersPage() {
  const t = useTranslations("pages.organizations");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <OrganizationManagersView />
    </>
  );
}
