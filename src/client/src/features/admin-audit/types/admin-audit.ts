import type { components } from "@/types/openapi.gen";

export type AuditEntryDTO = components["schemas"]["AuditLogEntry"];

/** One audit entry as the screen shows it (UC-29, UC-30, NFR-SEC-06). */
export interface AuditEntry {
  id: string;
  occurredAt: Date;
  actorId: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
  beforeValues: Record<string, unknown> | null;
  afterValues: Record<string, unknown> | null;
}

export interface AuditPage {
  items: AuditEntry[];
  page: number;
  totalItems: number;
  totalPages: number;
}

export interface AuditFilters {
  action: string;
  entityType: string;
  /** YYYY-MM-DD, inclusive. */
  from: string;
  to: string;
  page: number;
}

export const EMPTY_AUDIT_FILTERS: AuditFilters = { action: "", entityType: "", from: "", to: "", page: 1 };
