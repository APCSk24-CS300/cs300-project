import { NonActivityTrainingScoresView } from "@/features/non-activity-scores/NonActivityTrainingScoresView";
import { participationPreviewLanguage } from "@/features/participation-shared/locale";

export default async function NonActivityTrainingScoresPage({ searchParams }: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  return <NonActivityTrainingScoresView language={await participationPreviewLanguage(searchParams)} />;
}
