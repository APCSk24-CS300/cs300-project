import { PageHeader } from "@/components/layout/PageHeader";
import { ImportWizard } from "@/features/admin-users/components/ImportWizard";

/** Bulk import of accounts or roles (UC-29 steps 3-8): upload, review, confirm. */
export default function ImportUsersPage() {
  return (
    <>
      <PageHeader
        backHref="/admin/users"
        backLabel="Back to User Management"
        title="Import accounts"
        description="Create accounts or change roles from a CSV or XLSX file. Review every row before anything is saved."
      />
      <ImportWizard />
    </>
  );
}
