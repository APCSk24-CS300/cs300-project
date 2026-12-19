import { api, unwrap } from "@/libs/api-client";
import type { ActivityHistoryEntry, Page } from "@/features/manager-activities/types/manager-activities";

interface Envelope<T> {
  success: boolean;
  data: T;
}
type ListData = { items: ActivityHistoryEntry[]; pagination: { page: number; limit: number; totalItems: number; totalPages: number } };

/** The recorded changes of one activity, newest first (spec 007 FR-057). Read only. */
export const managerHistoryService = {
  async list(activityId: string, page = 1, limit = 10): Promise<Page<ActivityHistoryEntry>> {
    const data = unwrap(await api.get<Envelope<ListData>>(`/manager/activities/${encodeURIComponent(activityId)}/history?page=${page}&limit=${limit}`));
    return { items: data.items, ...data.pagination };
  },
};
