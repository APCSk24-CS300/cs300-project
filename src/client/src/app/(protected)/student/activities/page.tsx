import { PageHeader } from "@/components/layout/PageHeader";
import { OpenActivitiesView, REGISTRATION_CONTENT } from "@/features/registrations";

export const metadata = { title: `${REGISTRATION_CONTENT.openActivities.title} | myHCMUS` };

/** Activities open for registration (UC-10 step 1). */
export default function StudentActivitiesPage() {
  return (
    <>
      <PageHeader title={REGISTRATION_CONTENT.openActivities.title} description={REGISTRATION_CONTENT.openActivities.description} />
      <OpenActivitiesView />
    </>
  );
}
