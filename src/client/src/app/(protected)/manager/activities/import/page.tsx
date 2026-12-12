import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { ActivityImportPage } from "@/features/manager-activities/components/ActivityImportPage";

/** Import activities (UC-18 A11). */
export default function ImportActivitiesPage() {
  const t = useTranslations("pages.importActivities");
  const tList = useTranslations("pages.manageActivities");
  return (
    <>
      <PageHeader backHref="/manager/activities" backLabel={tList("back")} title={t("title")} description={t("description")} />
      <ActivityImportPage />
    </>
  );
}
