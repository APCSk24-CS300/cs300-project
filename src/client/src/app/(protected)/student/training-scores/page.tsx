import { participationPreviewLanguage } from "@/features/participation-shared/locale";
import { TrainingScoresView } from "@/features/student-training-scores/TrainingScoresView";

export default async function TrainingScoresPage({ searchParams }: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  return <TrainingScoresView language={await participationPreviewLanguage(searchParams)} />;
}
