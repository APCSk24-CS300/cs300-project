import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { CreateActivityView } from "@/features/manager-activities/components/CreateActivityView";

/** Create Activity (UC-18 steps 2 to 4). */
export default function CreateActivityPage() {
  const t = useTranslations("pages.newActivity");
  const tList = useTranslations("pages.manageActivities");
  return (
    <>
      <PageHeader backHref="/manager/activities" backLabel={tList("back")} title={t("title")} description={t("description")} />
      <CreateActivityView />
    </>
  );
}
