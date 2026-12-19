/** Reference data behind the semester and organization selects of the administration screens (D-021). */
import { msg } from "@/i18n/message";
import { formatQuarterName } from "@/libs/semester";

export interface SemesterOption {
  /** The value to send as `semesterId`. */
  id: string;
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
}

export interface OrganizationOption {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
  /** The organization above this one in the tree (read only, D-083); null at the top. */
  parentOrganizationId: string | null;
}

/** Label of a semester in a select: its name, marked when it is the current one. */
export function semesterLabel(s: SemesterOption): string {
  const name = formatQuarterName(s.name);
  return s.isCurrent ? msg("lookups.semesterCurrent", { name }) : name;
}

/** Label of an organization in a select: its name, marked when it is no longer active. */
export function organizationLabel(o: OrganizationOption): string {
  return o.isActive ? o.name : msg("lookups.organizationInactive", { name: o.name });
}
