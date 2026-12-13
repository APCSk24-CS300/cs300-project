import { Suspense } from "react";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/PageHeader";
import { ActivityDiscoveryView } from "@/features/activity-discovery/ActivityDiscoveryView";

export async function generateMetadata() {
  const t = await getTranslations("pages.activities");
  return { title: t("metaTitle") };
}

export default function StudentActivitiesPage() {
  const t = useTranslations("pages.activities");
  return <><PageHeader title={t("title")} description={t("description")} /><Suspense><ActivityDiscoveryView /></Suspense></>;
}
