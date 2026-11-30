import { PageHeader } from "@/components/layout/PageHeader";
import { AuditLogView } from "@/features/admin-audit/components/AuditLogView";

/** Audit trail (UC-29, UC-30): who changed what, when, why, and the values before and after. */
export default function AuditLogsPage() {
  return (
    <>
      <PageHeader title="Audit Logs" description="Changes to accounts, roles and configuration, newest first." />
      <AuditLogView />
    </>
  );
}
