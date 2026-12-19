import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/PageHeader";
import { MyRegistrationsView } from "@/features/registrations";

export async function generateMetadata() {
  const t = await getTranslations("registrations.content.myRegistrations");
  return { title: `${t("title")} | myHCMUS` };
}

/** My Registrations (UC-11, UC-12, UC-13 A7). */
export default function MyRegistrationsPage() {
  const t = useTranslations("registrations.content.myRegistrations");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <MyRegistrationsView />
    </>
  );
}
