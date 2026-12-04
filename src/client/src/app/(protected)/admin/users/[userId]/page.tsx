import { PageHeader } from "@/components/layout/PageHeader";
import { AccountDetailsView } from "@/features/admin-users/components/AccountDetailsView";

/** UC-29 steps 2-8 for one account: details, edit, change role, enable or disable. */
export default async function AccountDetailsPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  return (
    <>
      <PageHeader
        backHref="/admin/users"
        backLabel="Back to User Management"
        title="Account"
        description="Details, role and status of one account."
      />
      <AccountDetailsView userId={userId} />
    </>
  );
}
