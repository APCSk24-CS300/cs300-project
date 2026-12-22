import { api, unwrap } from "@/libs/api-client";
import type { FlagDetail, FlagFilters, FlagPage, FlagSummary, ReviewStatus } from "@/features/admin-ai-flags/types/admin-ai-flags";

interface FlagListResponseDTO {
  success: boolean;
  data: { items: FlagSummary[]; pagination: { page: number; limit: number; totalItems: number; totalPages: number } };
}

export const FLAG_PAGE_SIZE = 20;

/** FR-033: the AI flag review queue (permission `ai.flags.review`). */
export interface AdminAiFlagService {
  listFlags(filters: FlagFilters): Promise<FlagPage>;
  getFlag(flagId: string): Promise<FlagDetail>;
  /** Moves an open flag to a reviewed status once; a second review is a 409 INVALID_STATE. */
  reviewFlag(flagId: string, status: ReviewStatus, note: string): Promise<FlagDetail>;
}

class HttpAdminAiFlagService implements AdminAiFlagService {
  async listFlags(filters: FlagFilters) {
    const params = new URLSearchParams({ status: filters.status, page: String(filters.page), limit: String(FLAG_PAGE_SIZE) });
    if (filters.severity) params.set("severity", filters.severity);
    const data = unwrap(await api.get<FlagListResponseDTO>(`/admin/ai/flags?${params.toString()}`));
    return {
      items: data.items ?? [],
      page: data.pagination.page,
      totalItems: data.pagination.totalItems,
      totalPages: Math.max(1, data.pagination.totalPages),
    };
  }

  async getFlag(flagId: string) {
    return unwrap(await api.get<{ success: boolean; data: FlagDetail }>(`/admin/ai/flags/${encodeURIComponent(flagId)}`));
  }

  async reviewFlag(flagId: string, status: ReviewStatus, note: string) {
    return unwrap(await api.patch<{ success: boolean; data: FlagDetail }>(`/admin/ai/flags/${encodeURIComponent(flagId)}`, { status, note }));
  }
}

export const adminAiFlagService: AdminAiFlagService = new HttpAdminAiFlagService();
