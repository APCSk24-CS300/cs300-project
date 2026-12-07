import { getTranslations } from "next-intl/server";
import { CompactFooter } from "@/components/layout/CompactFooter";
import { ActivityRegistrationView } from "@/features/registrations";

export async function generateMetadata() {
  const t = await getTranslations("pages.activity");
  return { title: t("metaTitle") };
}

/** Public activity information linked from the homepage. Student actions remain session gated. */
export default async function PublicActivityPage({ params }: { params: Promise<{ activityId: string }> }) {
  const { activityId } = await params;
  return (
    <div className="flex min-h-screen flex-col">
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:px-8 lg:py-12">
        <ActivityRegistrationView
          activityId={decodeURIComponent(activityId)}
          backHref="/"
          unavailableFallback
        />
      </main>
      <CompactFooter />
    </div>
  );
}
