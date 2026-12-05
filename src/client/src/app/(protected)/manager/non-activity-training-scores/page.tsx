import { NonActivityTrainingScoresView } from "@/features/non-activity-scores/NonActivityTrainingScoresView";
import { countMessages } from "@/features/non-activity-scores/messages";
import { participationLocale, participationPreviewLanguage } from "@/features/participation-shared/locale";
import { isMockDataSource } from "@/libs/service-mode";
import { EmptyState } from "@/components/ui/EmptyState";

export default async function NonActivityTrainingScoresPage({ searchParams }: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  const language = await participationPreviewLanguage(searchParams);
  if (isMockDataSource()) return <NonActivityTrainingScoresView language={language} />;

  const locale = participationLocale(language);
  const messages = countMessages[locale];
  return <main lang={locale} className="space-y-6 p-4 sm:p-6">
    <h1 className="text-2xl font-semibold">{messages.title}</h1>
    <EmptyState title={messages.unavailable} />
  </main>;
}
