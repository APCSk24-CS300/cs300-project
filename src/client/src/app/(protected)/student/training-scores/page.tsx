import { TrainingScoresView } from "@/features/student-training-scores/TrainingScoresView";
import { getLocale } from "next-intl/server";
export default async function TrainingScoresPage() {
  return <TrainingScoresView language={await getLocale()} />;
}
