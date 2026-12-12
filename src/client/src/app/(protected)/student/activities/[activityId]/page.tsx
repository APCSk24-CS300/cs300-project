import { getTranslations } from "next-intl/server";
import { ActivityRegistrationView } from "@/features/registrations";

export async function generateMetadata() {
  const t = await getTranslations("pages.activity");
  return { title: t("metaTitle") };
}

/** One activity with its registration action (UC-10, UC-13). */
export default async function StudentActivityPage({ params }: { params: Promise<{ activityId: string }> }) {
  const { activityId } = await params;
  return <ActivityRegistrationView activityId={decodeURIComponent(activityId)} />;
}
