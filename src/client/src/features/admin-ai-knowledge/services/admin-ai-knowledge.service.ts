import { api, unwrap } from "@/libs/api-client";
import type { KnowledgeFilters, KnowledgeSource, KnowledgeUpload, KnowledgeUploadResult } from "@/features/admin-ai-knowledge/types/admin-ai-knowledge";

type Envelope<T> = { success: boolean; data: T };

/** specs/003 T076: list, upload or replace, and stop using AI knowledge documents (`ai.knowledge.manage`). */
export interface AdminAiKnowledgeService {
  list(filters: KnowledgeFilters): Promise<KnowledgeSource[]>;
  /** Chunks, embeds and indexes the document; the same type and id replace the earlier upload. */
  upload(input: KnowledgeUpload): Promise<KnowledgeUploadResult>;
  /** Stops using every piece of the source, with a reason (one AuditLog row). */
  remove(sourceType: string, sourceId: string, reason: string): Promise<void>;
}

class HttpAdminAiKnowledgeService implements AdminAiKnowledgeService {
  async list(filters: KnowledgeFilters) {
    const query = new URLSearchParams();
    if (filters.sourceType) query.set("sourceType", filters.sourceType);
    if (filters.flaggedOnly) query.set("flagged", "true");
    const qs = query.toString();
    return unwrap(await api.get<Envelope<KnowledgeSource[]>>(`/admin/ai/knowledge${qs ? `?${qs}` : ""}`));
  }
  async upload(input: KnowledgeUpload) {
    return unwrap(await api.post<Envelope<KnowledgeUploadResult>>("/admin/ai/knowledge", input));
  }
  async remove(sourceType: string, sourceId: string, reason: string) {
    await api.request<void>(`/admin/ai/knowledge/${encodeURIComponent(sourceType)}/${encodeURIComponent(sourceId)}`, "DELETE", { body: { reason } });
  }
}

export const adminAiKnowledgeService: AdminAiKnowledgeService = new HttpAdminAiKnowledgeService();
