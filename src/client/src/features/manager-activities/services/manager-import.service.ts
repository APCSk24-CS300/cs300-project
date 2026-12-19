import { api, unwrap, type ApiResponse } from "@/libs/api-client";
import type { ManagerImportSession } from "@/features/manager-activities/types/manager-activities";

interface Envelope<T> {
  success: boolean;
  data: T;
}

const path = (id: string) => `/manager/imports/${encodeURIComponent(id)}`;

/**
 * The manager's activity import (UC-18 A11): validate, review, confirm or cancel. Nothing is created before `confirm`, and a session is
 * only visible to the manager who made it. The administration import is a different service and is not used here (D-015).
 */
export const managerImportService = {
  async validate(file: File): Promise<ManagerImportSession> {
    const form = new FormData();
    form.append("resource", "activities");
    form.append("file", file, file.name);
    return unwrap(await api.post<Envelope<ManagerImportSession>>("/manager/imports", form));
  },

  async get(id: string): Promise<ManagerImportSession> {
    return unwrap(await api.get<Envelope<ManagerImportSession>>(path(id)));
  },

  async confirm(id: string): Promise<ManagerImportSession> {
    return unwrap(await api.post<Envelope<ManagerImportSession>>(`${path(id)}/confirm`));
  },

  async cancel(id: string): Promise<void> {
    await api.delete(path(id));
  },

  /** The CSV column template as a file, for `saveDownloadedFile`. */
  template(): Promise<ApiResponse<Blob>> {
    return api.request<Blob>("/manager/imports/templates/activities?format=csv", "GET", { responseType: "blob" });
  },
};
