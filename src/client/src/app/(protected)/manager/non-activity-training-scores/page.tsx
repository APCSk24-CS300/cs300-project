import { NonActivityTrainingScoresView } from "@/features/non-activity-scores/NonActivityTrainingScoresView";
import { getLocale } from "next-intl/server";
export default async function NonActivityTrainingScoresPage() {
  return <NonActivityTrainingScoresView language={await getLocale()} />;
}
