import { EmptyState } from "@/components/ui/EmptyState";
import { participationLocale, participationPreviewLanguage } from "@/features/participation-shared/locale";
import { scoreMessages } from "@/features/student-training-scores/messages";
import { TrainingScoresView } from "@/features/student-training-scores/TrainingScoresView";
import { isMockDataSource } from "@/libs/service-mode";

export default async function TrainingScoresPage({ searchParams }: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  const language = await participationPreviewLanguage(searchParams);
  if (isMockDataSource()) return <TrainingScoresView language={language} />;

  const locale = participationLocale(language);
  const m = scoreMessages[locale];
  return <section lang={locale} className="space-y-6 p-4 sm:p-6">
    <h1 className="text-2xl font-semibold">{m.title}</h1>
    <EmptyState title={m.unavailable} />
  </section>;
}
