import { getTranslations } from "next-intl/server";
import { ActivityRegistrationView } from "@/features/registrations";

export async function generateMetadata() {
  const t = await getTranslations("pages.activity");
  return { title: t("metaTitle") };
}

/** A manager's read-only view of one activity, the same page a student sees, with an Edit shortcut to Activity Management. */
export default async function ManagerActivityDiscoveryDetailPage({ params }: { params: Promise<{ activityId: string }> }) {
  const { activityId } = await params;
  const id = decodeURIComponent(activityId);
  return <ActivityRegistrationView activityId={id} backHref="/manager/activity-discovery" editHref={`/manager/activities/${encodeURIComponent(id)}`} />;
}
