import { participationPreviewLanguage } from "@/features/participation-shared/locale";
import { ParticipationHistoryView } from "@/features/student-participation/ParticipationHistoryView";

// UC-23
export default async function ParticipationHistoryPage({ searchParams }: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  const language = await participationPreviewLanguage(searchParams);
  return <ParticipationHistoryView language={language} />;
}
