import { api, unwrap } from "@/libs/api-client";
import type { components } from "@/types/openapi.gen";
import type { ImportResource, ImportSession } from "@/features/admin-users/types/admin-imports";

type SessionDTO = components["schemas"]["ImportSession"];
interface SessionResponseDTO {
  success: boolean;
  data: SessionDTO;
}

const RESOURCES: readonly string[] = ["users", "user-role", "activity-categories", "score-criteria"];

export function toImportSession(dto: SessionDTO): ImportSession {
  const result = dto.result;
  const credentials = (result as { credentials?: { rowNumber: number; userId: string; email: string; temporaryPassword: string }[] } | null | undefined)?.credentials;
  return {
    id: dto.id ?? "",
    resource: (RESOURCES.includes(dto.resource ?? "") ? dto.resource : "users") as ImportResource,
    status: dto.status ?? "validated",
    fileName: dto.fileName ?? "",
    totalRows: dto.totalRows ?? 0,
    validRows: dto.validRows ?? 0,
    invalidRows: dto.invalidRows ?? 0,
    rows: (dto.rows ?? []).map((row) => ({
      rowNumber: row.rowNumber ?? 0,
      status: row.status === "valid" ? "valid" : "invalid",
      action: row.action ?? null,
      errors: (row.errors ?? []).map((e) => ({ field: e.field ?? "", code: e.code ?? "", message: e.message ?? "" })),
      proposedValues: (row.proposedValues ?? {}) as Record<string, unknown>,
    })),
    result: result
      ? { created: result.created ?? 0, updated: result.updated ?? 0, skipped: result.skipped ?? 0, credentials: credentials ?? [] }
      : null,
    impact: { affectedSemesters: dto.impact?.affectedSemesters ?? [], affectedRecords: dto.impact?.affectedRecords ?? 0 },
    createdAt: new Date(dto.createdAt ?? 0),
    expiresAt: new Date(dto.expiresAt ?? 0),
  };
}

/** UC-29: validate, review, confirm or cancel an import. Nothing is saved before `confirmImport`. */
export interface AdminImportsService {
  validateImport(resource: ImportResource, file: File): Promise<ImportSession>;
  confirmImport(id: string): Promise<ImportSession>;
  /** Discards the session; nothing was saved. */
  cancelImport(id: string): Promise<void>;
}

const importPath = (id: string) => `/admin/imports/${encodeURIComponent(id)}`;

class HttpAdminImportsService implements AdminImportsService {
  async validateImport(resource: ImportResource, file: File) {
    const form = new FormData();
    form.append("resource", resource);
    form.append("file", file, file.name);
    return toImportSession(unwrap(await api.post<SessionResponseDTO>("/admin/imports", form)));
  }

  async confirmImport(id: string) {
    return toImportSession(unwrap(await api.post<SessionResponseDTO>(`${importPath(id)}/confirm`)));
  }

  async cancelImport(id: string) {
    await api.delete(importPath(id));
  }
}

export const adminImportsService: AdminImportsService = new HttpAdminImportsService();
