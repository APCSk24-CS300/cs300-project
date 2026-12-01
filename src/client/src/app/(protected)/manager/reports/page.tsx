import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";

/** Activity Reports (UC-20): built in the reports phase of spec 007. */
export default function ManagerReportsPage() {
  return (
    <>
      <PageHeader title="Activity Reports" description="Statistics for your activities and department." />
      <EmptyState title="Coming soon" description="This screen is added in the next step of the feature." />
    </>
  );
}
