import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { ReportsView } from "@/features/admin-reports/components/ReportsView";

/** System Reports (UC-31): activity organization, registration trends and training-score distribution. */
export default function ReportsPage() {
  const t = useTranslations("pages.reports");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <ReportsView />
    </>
  );
}
