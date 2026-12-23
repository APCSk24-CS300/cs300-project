import { api, unwrap } from "@/libs/api-client";
import type { AiSettingsView, SeriesGroup, SeriesPoint, TopUser, UsageSummary, UserQuota, UserQuotaChange } from "@/features/admin-ai/types/admin-ai";

type Envelope<T> = { success: boolean; data: T };

/** specs/003 T050: usage (`ai.usage.read`), settings and per-user limits (`ai.settings.manage`). */
export interface AdminAiService {
  getSummary(): Promise<UsageSummary>;
  getSeries(groupBy: SeriesGroup): Promise<SeriesPoint[]>;
  getTopUsers(): Promise<TopUser[]>;
  getSettings(): Promise<AiSettingsView>;
  /** Writes the changed settings with a reason (one AuditLog row); takes effect within 10 s. */
  updateSettings(changes: Record<string, unknown>, reason: string): Promise<Record<string, unknown>>;
  getUserQuota(userId: string): Promise<UserQuota>;
  updateUserQuota(userId: string, change: UserQuotaChange): Promise<UserQuota>;
}

class HttpAdminAiService implements AdminAiService {
  async getSummary() {
    return unwrap(await api.get<Envelope<UsageSummary>>("/admin/ai/usage/summary"));
  }
  async getSeries(groupBy: SeriesGroup) {
    return unwrap(await api.get<Envelope<SeriesPoint[]>>(`/admin/ai/usage/series?groupBy=${groupBy}`));
  }
  async getTopUsers() {
    return unwrap(await api.get<Envelope<TopUser[]>>("/admin/ai/usage/top-users?limit=10"));
  }
  async getSettings() {
    return unwrap(await api.get<Envelope<AiSettingsView>>("/admin/ai/settings"));
  }
  async updateSettings(changes: Record<string, unknown>, reason: string) {
    return unwrap(await api.put<Envelope<{ settings: Record<string, unknown> }>>("/admin/ai/settings", { changes, reason })).settings;
  }
  async getUserQuota(userId: string) {
    return unwrap(await api.get<Envelope<UserQuota>>(`/admin/ai/users/${encodeURIComponent(userId)}/quota`));
  }
  async updateUserQuota(userId: string, change: UserQuotaChange) {
    return unwrap(await api.put<Envelope<UserQuota>>(`/admin/ai/users/${encodeURIComponent(userId)}/quota`, change));
  }
}

export const adminAiService: AdminAiService = new HttpAdminAiService();
