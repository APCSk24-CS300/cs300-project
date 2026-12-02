import { PageHeader } from "@/components/layout/PageHeader";
import { OrganizationManagersView } from "@/features/admin-organizations/components/OrganizationManagersView";

/** Organization managers (UC-29, spec 007 D-054): who manages which organization, and at which level. */
export default function OrganizationManagersPage() {
  return (
    <>
      <PageHeader title="Organization Managers" description="Assign managers to clubs, faculties and the Student Affairs Office, and end their memberships." />
      <OrganizationManagersView />
    </>
  );
}
