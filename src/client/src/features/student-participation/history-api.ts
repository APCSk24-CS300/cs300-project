import { api, unwrap } from "@/libs/api-client";
import type { components, operations } from "@/types/openapi.gen";

export type HistoryItem = components["schemas"]["ParticipationHistoryItem"];
type List = operations["listOwnParticipation"]["responses"][200]["content"]["application/json"];
type Detail = operations["getOwnParticipation"]["responses"][200]["content"]["application/json"];
type Semesters = operations["listOwnTrainingScoreSemesters"]["responses"][200]["content"]["application/json"];

export const historyApi = {
  async list(page: number, semesterId: string, keyword: string, semesterIds = "") {
    const query = new URLSearchParams({ page: String(page) });
    if (semesterId) query.set("semesterId", semesterId);
    if (keyword) query.set("q", keyword);
    if (!semesterId && semesterIds) query.set("semesterIds", semesterIds);
    return unwrap(await api.get<List>(`/participation/me?${query}`));
  },
  async detail(registrationId: string) {
    return unwrap(await api.get<Detail>(`/participation/me/${encodeURIComponent(registrationId)}`));
  },
  async semesters() {
    return unwrap(await api.get<Semesters>("/training-scores/me/semesters")).items;
  },
};
