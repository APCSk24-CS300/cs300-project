import { PageHeader } from "@/components/layout/PageHeader";
import { ManagerRegistrationsView, REGISTRATION_CONTENT } from "@/features/registrations";

export const metadata = { title: `${REGISTRATION_CONTENT.manager.title} | myHCMUS` };

/** Registration Management for Activity Managers (UC-14). */
export default function ManagerRegistrationsPage() {
  return (
    <>
      <PageHeader title={REGISTRATION_CONTENT.manager.title} description={REGISTRATION_CONTENT.manager.description} />
      <ManagerRegistrationsView />
    </>
  );
}
