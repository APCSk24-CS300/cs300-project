import { api, unwrap } from "@/libs/api-client";
import type { ReferenceItem, ReferenceResource } from "@/features/admin-reference/types/admin-reference";

interface Envelope<T> { success: boolean; data: T; }

const endpoints: Record<ReferenceResource, string> = {
  programs: "/admin/programs",
  "academic-years": "/admin/academic-years",
  "term-calendars": "/admin/term-calendars",
  terms: "/admin/terms",
  campuses: "/admin/campuses",
  buildings: "/admin/buildings",
  rooms: "/admin/rooms",
  organizations: "/admin/organizations",
};

export const adminReferenceService = {
  async list(resource: ReferenceResource, parentId?: string): Promise<ReferenceItem[]> {
    const query = parentId ? `?parentId=${encodeURIComponent(parentId)}` : "";
    return unwrap(await api.get<Envelope<ReferenceItem[]>>(`${endpoints[resource]}${query}`));
  },
  async create(resource: ReferenceResource, body: Record<string, unknown>): Promise<ReferenceItem> {
    return unwrap(await api.post<Envelope<ReferenceItem>>(endpoints[resource], body));
  },
};
