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
        actions={
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" href="/manager/activities/import">
              Import from file
            </Button>
            <Button href="/manager/activities/new">Create activity</Button>
          </div>
        }
      />
      <ActivityList />
    </>
  );
}
