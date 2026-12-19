import { msg } from "@/i18n/message";
/** Organization managers (UC-29, spec 007 D-053, D-054): who manages what, and at which level. */

export type ScopeLevel = "club" | "faculty" | "office";

export const SCOPE_LEVEL_LABEL: Record<ScopeLevel, string> = {
  club: msg("adminOrganizations.scope.club"),
  faculty: msg("adminOrganizations.scope.faculty"),
  office: msg("adminOrganizations.scope.office"),
};

/** The one scope level an organization of this type takes (D-054); the server refuses any other. */
export function expectedScopeLevel(type: string): ScopeLevel {
  return type === "club" ? "club" : type === "student_affairs_office" ? "office" : "faculty";
}

export interface OrganizationMember {
  membershipId: string;
  userId: string;
  userFullName: string;
  responsibility: string;
  scopeLevel: ScopeLevel | null;
  startsAt: string;
  endsAt: string | null;
  isActive: boolean;
}

export interface MemberPage {
  items: OrganizationMember[];
  page: number;
  totalPages: number;
  totalItems: number;
}

export interface AssignDraft {
  userId: string;
  responsibility: string;
  /** A calendar date, YYYY-MM-DD, taken as the start of that day in Vietnam time. */
  startsOn: string;
  scopeLevel: ScopeLevel;
}
