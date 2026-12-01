import { PageHeader } from "@/components/layout/PageHeader";
import { ActivityDetailView } from "@/features/manager-activities/components/ActivityDetailView";

type Props = { params: Promise<{ activityId: string }> };

/** One activity (UC-18 A2, A7). */
export default async function ActivityPage({ params }: Props) {
  const { activityId } = await params;
  return (
    <>
      <PageHeader backHref="/manager/activities" backLabel="Back to Manage Activities" title="Activity" description="Details, sessions and status." />
      <ActivityDetailView activityId={activityId} />
    </>
  );
}
