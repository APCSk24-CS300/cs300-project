import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/PageHeader";
import { ManagerRegistrationsView } from "@/features/registrations";

export async function generateMetadata() {
  const t = await getTranslations("registrations.content.manager");
  return { title: `${t("title")} | myHCMUS` };
}

/** Registration Management for Activity Managers (UC-14). */
export default function ManagerRegistrationsPage() {
  const t = useTranslations("registrations.content.manager");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <ManagerRegistrationsView />
    </>
  );
}
