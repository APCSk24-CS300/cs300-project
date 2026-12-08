import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { ManagerActivityTabs } from "@/features/manager-activities/components/ManagerActivityTabs";
import { ActivityList } from "@/features/manager-activities/components/ActivityList";

/** Manage Activities (UC-18). */
export default function ManageActivitiesPage() {
  const t = useTranslations("pages.manageActivities");
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" href="/manager/activities/import">
              {t("import")}
            </Button>
            <Button href="/manager/activities/new">{t("create")}</Button>
          </div>
        }
      />
      <ManagerActivityTabs current="/manager/activities" />
      <ActivityList />
    </>
  );
}
