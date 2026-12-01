import { PageHeader } from "@/components/layout/PageHeader";
import { MyRegistrationsView, REGISTRATION_CONTENT } from "@/features/registrations";

export const metadata = { title: `${REGISTRATION_CONTENT.myRegistrations.title} | myHCMUS` };

/** My Registrations (UC-11, UC-12, UC-13 A7). */
export default function MyRegistrationsPage() {
  return (
    <>
      <PageHeader title={REGISTRATION_CONTENT.myRegistrations.title} description={REGISTRATION_CONTENT.myRegistrations.description} />
      <MyRegistrationsView />
    </>
  );
}
