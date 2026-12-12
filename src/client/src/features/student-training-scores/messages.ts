import en from "@/messages/en.json";
import vi from "@/messages/vi.json";
export const scoreMessages = {
  en: en.trainingScores,
  vi: vi.trainingScores,
};

export const policyScoreMessages = {
  en: { ...en.trainingScorePolicy, categoryNames: Object.values(en.trainingScorePolicy.categoryNames) },
  vi: { ...vi.trainingScorePolicy, categoryNames: Object.values(vi.trainingScorePolicy.categoryNames) },
};
