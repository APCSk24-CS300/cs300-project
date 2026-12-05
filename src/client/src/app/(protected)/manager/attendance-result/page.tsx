import { AttendanceResultView } from "@/features/manager-participation/AttendanceResultView";
import { participationPreviewLanguage } from "@/features/participation-shared/locale";

export default async function AttendanceResultPage({ searchParams }: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  const language = await participationPreviewLanguage(searchParams);
  return <AttendanceResultView language={language} />;
}
