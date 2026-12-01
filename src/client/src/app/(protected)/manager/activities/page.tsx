import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { ActivityList } from "@/features/manager-activities/components/ActivityList";

/** Manage Activities (UC-18). */
export default function ManageActivitiesPage() {
  return (
    <>
      <PageHeader
        title="Manage Activities"
        description="The activities of your organizations: create drafts, publish them and follow them through to completion."
        actions={<Button href="/manager/activities/new">Create activity</Button>}
      />
      <ActivityList />
    </>
  );
}
