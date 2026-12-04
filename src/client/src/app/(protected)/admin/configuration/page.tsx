import { PageHeader } from "@/components/layout/PageHeader";
import { ConfigurationView } from "@/features/admin-config/components/ConfigurationView";

/** System Configuration (UC-30): criteria with their ranges, and activity categories. */
export default function ConfigurationPage() {
  return (
    <>
      <PageHeader title="System Configuration" description="Training-score criteria, their ranges and effective semesters, and activity categories." />
      <ConfigurationView />
    </>
  );
}
