import { PageHeader } from "@/components/layout/PageHeader";
import { ReportsView } from "@/features/admin-reports/components/ReportsView";

/** System Reports (UC-31): activity organization, registration trends and training-score distribution. */
export default function ReportsPage() {
  return (
    <>
      <PageHeader title="Reports and Analytics" description="Activity organization, registration trends and the distribution of training scores." />
      <ReportsView />
    </>
  );
}
