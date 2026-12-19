import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { AuditLogView } from "@/features/admin-audit/components/AuditLogView";

/** Audit trail (UC-29, UC-30): who changed what, when, why, and the values before and after. */
export default function AuditLogsPage() {
  const t = useTranslations("pages.auditLogs");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <AuditLogView />
    </>
  );
}
