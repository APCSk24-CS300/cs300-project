import { historyApi } from "@/features/student-participation/history-api";
import { api, unwrap } from "@/libs/api-client";
import type { operations } from "@/types/openapi.gen";

type Summary = operations["getOwnTrainingScores"]["responses"][200]["content"]["application/json"];
type Detail = operations["listOwnScoreContributions"]["responses"][200]["content"]["application/json"];

export const trainingScoresApi = {
  semesters: historyApi.semesters,
  async summary(semesterId: string, page: number) {
    const query = new URLSearchParams({ semesterId, page: String(page) });
    return unwrap(await api.get<Summary>(`/training-scores/me?${query}`));
  },
  async detail(semesterId: string, criterionId: string, page: number) {
    const query = new URLSearchParams({ semesterId, page: String(page) });
    return unwrap(await api.get<Detail>(
      `/training-scores/me/criteria/${encodeURIComponent(criterionId)}/contributions?${query}`,
    ));
  },
};
