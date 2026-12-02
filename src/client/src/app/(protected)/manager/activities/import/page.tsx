import { PageHeader } from "@/components/layout/PageHeader";
import { ActivityImportPage } from "@/features/manager-activities/components/ActivityImportPage";

/** Import activities (UC-18 A11). */
export default function ImportActivitiesPage() {
  return (
    <>
      <PageHeader backHref="/manager/activities" backLabel="Back to Manage Activities" title="Import activities" description="Create several draft activities from a CSV or XLSX file." />
      <ActivityImportPage />
    </>
  );
}
