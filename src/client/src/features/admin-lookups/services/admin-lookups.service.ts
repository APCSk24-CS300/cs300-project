import { api, unwrap } from "@/libs/api-client";
import type { components } from "@/types/openapi.gen";
import type { OrganizationOption, SemesterOption } from "@/features/admin-lookups/types/admin-lookups";

interface Envelope<T> {
  success: boolean;
  data: T;
}
type SemesterDTO = components["schemas"]["AdminSemester"];
type OrganizationPageDTO = NonNullable<components["schemas"]["OrganizationListResponse"]["data"]>;

/** Largest page the contract allows; organizations are read page by page until all are loaded. */
const PAGE_SIZE = 100;
/** A safety stop: 20 pages of 100 organizations is far beyond the university's list. */
const MAX_PAGES = 20;

/** Read-only lookups for the selects (D-021). A failure is thrown, so the select shows an error, never an empty list. */
export interface AdminLookupsService {
  listSemesters(): Promise<SemesterOption[]>;
  /** Every organization (active and inactive), name order. */
  listOrganizations(): Promise<OrganizationOption[]>;
}

class HttpAdminLookupsService implements AdminLookupsService {
  async listSemesters(): Promise<SemesterOption[]> {
    const rows = unwrap(await api.get<Envelope<SemesterDTO[]>>("/admin/semesters"));
    return rows.map((s) => ({ id: s.semesterId, code: s.code, name: s.name, startDate: s.startDate, endDate: s.endDate, isCurrent: s.isCurrent }));
  }

  async listOrganizations(): Promise<OrganizationOption[]> {
    const all: OrganizationOption[] = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const data = unwrap(await api.get<Envelope<OrganizationPageDTO>>(`/admin/organizations?page=${page}&limit=${PAGE_SIZE}`));
      for (const o of data.items) all.push({ id: o.id ?? "", name: o.name ?? "", type: o.type ?? "", isActive: o.isActive ?? true, parentOrganizationId: o.parentOrganizationId ?? null });
      if (page >= data.pagination.totalPages) break;
    }
    return all;
  }
}

export const adminLookupsService: AdminLookupsService = new HttpAdminLookupsService();
