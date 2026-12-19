import { api, unwrap } from "@/libs/api-client";
import type { components } from "@/types/openapi.gen";
import type { AssignDraft, MemberPage, OrganizationMember, ScopeLevel } from "@/features/admin-organizations/types/admin-organizations";

interface Envelope<T> {
  success: boolean;
  data: T;
}
type MembershipDTO = components["schemas"]["OrganizationMembership"];
type ListData = { items: MembershipDTO[]; pagination: { page: number; limit: number; totalItems: number; totalPages: number } };

export const MEMBER_PAGE_SIZE = 10;

const base = (organizationId: string) => `/admin/organizations/${encodeURIComponent(organizationId)}/members`;

function toMember(m: MembershipDTO): OrganizationMember {
  return {
    membershipId: m.membershipId ?? "",
    userId: m.userId ?? "",
    userFullName: m.userFullName ?? m.userId ?? "",
    responsibility: m.responsibility ?? "",
    scopeLevel: (m.scopeLevel ?? null) as ScopeLevel | null,
    startsAt: m.startsAt ?? "",
    endsAt: m.endsAt ?? null,
    isActive: m.isActive ?? false,
  };
}

/** Organization memberships (UC-29). One HTTP implementation, mocked by MSW; domain types only. */
export const adminOrganizationsService = {
  async list(organizationId: string, includeEnded: boolean, page: number): Promise<MemberPage> {
    const data = unwrap(await api.get<Envelope<ListData>>(`${base(organizationId)}?includeEnded=${includeEnded}&page=${page}&limit=${MEMBER_PAGE_SIZE}`));
    return { items: data.items.map(toMember), page: data.pagination.page, totalPages: data.pagination.totalPages, totalItems: data.pagination.totalItems };
  },

  async assign(organizationId: string, draft: AssignDraft): Promise<OrganizationMember> {
    const body = { userId: draft.userId, responsibility: draft.responsibility.trim(), startsAt: `${draft.startsOn}T00:00:00+07:00`, scopeLevel: draft.scopeLevel };
    return toMember(unwrap(await api.post<Envelope<MembershipDTO>>(base(organizationId), body)));
  },

  /** Ends the membership now; it stays as history and grants no scope from the manager's next request. */
  async end(organizationId: string, membershipId: string, reason: string): Promise<OrganizationMember> {
    const body = { endsAt: new Date().toISOString(), reason: reason.trim() };
    return toMember(unwrap(await api.patch<Envelope<MembershipDTO>>(`${base(organizationId)}/${encodeURIComponent(membershipId)}`, body)));
  },
};
