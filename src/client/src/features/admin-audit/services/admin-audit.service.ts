import { api, unwrap } from "@/libs/api-client";
import type { components } from "@/types/openapi.gen";
import type { AuditEntry, AuditEntryDTO, AuditFilters, AuditPage } from "@/features/admin-audit/types/admin-audit";

type Pagination = components["schemas"]["Pagination"];
interface AuditListResponseDTO {
  success: boolean;
  data: { items: AuditEntryDTO[]; pagination: Pagination };
}

export const AUDIT_PAGE_SIZE = 10;

export function toAuditEntry(dto: AuditEntryDTO): AuditEntry {
  return {
    id: dto.id ?? "",
    occurredAt: new Date(dto.occurredAt ?? 0),
    actorId: dto.actor?.id ?? "",
    actorName: dto.actor?.fullName ?? dto.actor?.id ?? "",
    action: dto.action ?? "",
    entityType: dto.entityType ?? "",
    entityId: dto.entityId ?? "",
    reason: dto.reason ?? "",
    beforeValues: dto.beforeValues ?? null,
    afterValues: dto.afterValues ?? null,
  };
}

/** UC-29 and UC-30: the read-only audit trail, newest first. */
export interface AdminAuditService {
  listAuditLogs(filters: AuditFilters): Promise<AuditPage>;
}

class HttpAdminAuditService implements AdminAuditService {
  async listAuditLogs(filters: AuditFilters) {
    const params = new URLSearchParams({ page: String(filters.page), limit: String(AUDIT_PAGE_SIZE) });
    if (filters.action.trim()) params.set("action", filters.action.trim());
    if (filters.entityType.trim()) params.set("entityType", filters.entityType.trim());
    if (filters.from) params.set("from", filters.from);
    if (filters.to) params.set("to", filters.to);
    const data = unwrap(await api.get<AuditListResponseDTO>(`/admin/audit-logs?${params.toString()}`));
    return {
      items: (data.items ?? []).map(toAuditEntry),
      page: data.pagination.page,
      totalItems: data.pagination.totalItems,
      totalPages: Math.max(1, data.pagination.totalPages),
    };
  }
}

export const adminAuditService: AdminAuditService = new HttpAdminAuditService();
