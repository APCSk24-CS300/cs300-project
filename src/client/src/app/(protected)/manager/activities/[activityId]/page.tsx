import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/PageHeader";
import { ActivityDetailView } from "@/features/manager-activities/components/ActivityDetailView";

type Props = { params: Promise<{ activityId: string }> };

/** One activity (UC-18 A2, A7). */
export default async function ActivityPage({ params }: Props) {
  const t = await getTranslations("pages.activity");
  const tList = await getTranslations("pages.manageActivities");
  const { activityId } = await params;
  return (
    <>
      <PageHeader backHref="/manager/activities" backLabel={tList("back")} title={t("title")} description={t("description")} />
      <ActivityDetailView activityId={activityId} />
    </>
  );
}
