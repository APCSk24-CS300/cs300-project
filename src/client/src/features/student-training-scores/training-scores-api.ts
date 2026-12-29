import { historyApi } from "@/features/student-participation/history-api";
import { api, unwrap } from "@/libs/api-client";
import type { operations } from "@/types/openapi.gen";

type Summary = operations["getOwnTrainingScores"]["responses"][200]["content"]["application/json"];
type Detail = operations["listOwnScoreContributions"]["responses"][200]["content"]["application/json"];

type OwnedSummary = operations["getOwnPolicyTrainingScoreSummary"]["responses"][200]["content"]["application/json"];
type OwnedDetail = operations["listOwnPolicyTrainingScoreContributions"]["responses"][200]["content"]["application/json"];
export type PolicySummary = OwnedSummary["data"];

export const trainingScoresApi = {
  async currentPolicySummary() {
    return unwrap(await api.get<OwnedSummary>("/training-scores/me/current-policy-summary"));
  },
  async policySummary(semesterId: string, includeFinalAggregates = false) {
    const query = new URLSearchParams({ semesterId });
    if (includeFinalAggregates) query.set("includeFinalAggregates", "true");
    return unwrap(await api.get<OwnedSummary>("/training-scores/me/policy-summary?" + query));
  },
  async policyDetail(semesterId: string, category: number, sectionKey: string, ruleKey: string, page: number) {
    const query = new URLSearchParams({ semesterId, category:String(category), page:String(page) });
    if (sectionKey) query.set("sectionKey",sectionKey);
    if (ruleKey) query.set("ruleKey",ruleKey);
    return unwrap(await api.get<OwnedDetail>("/training-scores/me/policy-contributions?" + query));
  },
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
