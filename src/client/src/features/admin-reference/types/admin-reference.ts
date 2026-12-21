export type ReferenceResource = "programs" | "academic-years" | "term-calendars" | "terms" | "campuses" | "buildings" | "rooms" | "organizations";

export interface ReferenceItem {
  id?: string;
  version?: number;
  code?: string;
  name?: string;
  nameVi?: string;
  nameEn?: string;
  type?: string;
  isActive?: boolean;
  parentOrganizationId?: string | null;
  campusId?: string;
  buildingId?: string;
  programGroup?: string;
}
