import { PageHeader } from "@/components/layout/PageHeader";
import { ActivityDiscoveryView } from "@/features/activity-discovery/ActivityDiscoveryView";

export const metadata = { title: "Activities | myHCMUS" };

export default function StudentActivitiesPage() {
  return <><PageHeader title="Activities" description="Find activities and follow those that interest you." /><ActivityDiscoveryView /></>;
}
