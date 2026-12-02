import { ActivityRegistrationView } from "@/features/registrations";

export const metadata = { title: "Activity | myHCMUS" };

/** One activity with its registration action (UC-10, UC-13). */
export default async function StudentActivityPage({ params }: { params: Promise<{ activityId: string }> }) {
  const { activityId } = await params;
  return <ActivityRegistrationView activityId={decodeURIComponent(activityId)} />;
}
