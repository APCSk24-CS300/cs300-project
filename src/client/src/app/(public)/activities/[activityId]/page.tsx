import { ActivityRegistrationView } from "@/features/registrations";

export const metadata = { title: "Activity | myHCMUS" };

/** Public activity information linked from the homepage. Student actions remain session gated. */
export default async function PublicActivityPage({ params }: { params: Promise<{ activityId: string }> }) {
  const { activityId } = await params;
  return (
    <ActivityRegistrationView
      activityId={decodeURIComponent(activityId)}
      backHref="/"
      unavailableFallback
    />
  );
}
