import { Suspense } from "react";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/PageHeader";
import { ActivityDiscoveryView } from "@/features/activity-discovery/ActivityDiscoveryView";
import { ManagerActivityTabs } from "@/features/manager-activities/components/ManagerActivityTabs";

export async function generateMetadata() {
  const t = await getTranslations("pages.managerActivityDiscovery");
  return { title: t("metaTitle") };
}

/** Activity Discovery for managers (UC-04 read): the student catalog, with an Edit action that opens Activity Management. */
export default function ManagerActivityDiscoveryPage() {
  const t = useTranslations("pages.managerActivityDiscovery");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <ManagerActivityTabs current="/manager/activity-discovery" />
      <Suspense><ActivityDiscoveryView /></Suspense>
    </>
  );
}
