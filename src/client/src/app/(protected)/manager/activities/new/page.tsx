import { PageHeader } from "@/components/layout/PageHeader";
import { CreateActivityView } from "@/features/manager-activities/components/CreateActivityView";

/** Create Activity (UC-18 steps 2 to 4). */
export default function CreateActivityPage() {
  return (
    <>
      <PageHeader backHref="/manager/activities" backLabel="Back to Manage Activities" title="Create activity" description="Save a draft now; publish it when it is complete." />
      <CreateActivityView />
    </>
  );
}
