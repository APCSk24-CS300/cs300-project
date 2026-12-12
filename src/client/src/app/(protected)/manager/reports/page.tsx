import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { ManagerReportsView } from "@/features/manager-reports/components/ManagerReportsView";

/** Activity Reports (UC-20): statistics for one activity or the department, with CSV and PDF export. */
export default function ManagerReportsPage() {
  const t = useTranslations("pages.managerReports");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <ManagerReportsView />
    </>
  );
}
