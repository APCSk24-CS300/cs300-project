import { PageHeader } from "@/components/layout/PageHeader";
import { ManagerReportsView } from "@/features/manager-reports/components/ManagerReportsView";

/** Activity Reports (UC-20): statistics for one activity or the department, with CSV and PDF export. */
export default function ManagerReportsPage() {
  return (
    <>
      <PageHeader title="Activity Reports" description="Registrations, attendance, verified participation and training-score distribution for your activities and department." />
      <ManagerReportsView />
    </>
  );
}
