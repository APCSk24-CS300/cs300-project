// Domain types of the admin reference data (specs/011-admin-reference-data, contract 1.14.0). Dates are Vietnam calendar days
// (YYYY-MM-DD); every named item carries nameVi, nameEn and the `name` the server resolved for the request locale.

export interface Audited {
  version: number;
  updatedAt: string;
}
export interface Named {
  nameVi: string;
  nameEn: string;
  name: string;
}

export type ProgramGroup = "dai_tra" | "de_an" | "other";
export interface Program extends Audited, Named {
  programId: string;
  code: string;
  programGroup: ProgramGroup;
  isActive: boolean;
}
export interface AcademicYear extends Audited {
  academicYearId: string;
  code: string;
  startDate: string;
  endDate: string;
}

export type TermCode = "HK1" | "HK2" | "HK3" | "HE";
export type TermType = "regular" | "summer";
export interface Term extends Audited, Named {
  termId: string;
  calendarId: string;
  code: TermCode;
  order: number;
  type: TermType;
  aliases: string[];
  startDate: string;
  endDate: string | null;
  endDateConfirmed: boolean;
  conductEvaluated: boolean;
}
export type WarningCode = "TERM_GAP" | "NO_REGULAR_TERM" | "END_DATE_UNCONFIRMED" | "END_DATE_MISSING";
export interface CalendarWarning {
  code: WarningCode;
  termCode: TermCode | null;
  from: string | null;
  to: string | null;
  message: string;
}
export interface TermCalendar extends Audited, Named {
  calendarId: string;
  academicYearId: string;
  academicYearCode: string;
  code: string;
  sourceNote: string | null;
  isActive: boolean;
  terms: Term[];
  warnings: CalendarWarning[];
}
export interface ProgramCalendar extends Audited {
  programCalendarId: string;
  programId: string;
  programCode: string;
  academicYearId: string;
  facultyId: string | null;
  facultyName: string | null;
  calendarId: string;
  calendarCode: string;
  calendarActive: boolean;
}
export interface ProgramCalendarOverview {
  items: ProgramCalendar[];
  unmappedPrograms: LookupProgram[];
}
export interface LookupProgram {
  programId: string;
  code: string;
  nameVi: string;
  nameEn: string;
  name: string;
  programGroup: ProgramGroup;
}

export interface Campus extends Audited, Named {
  campusId: string;
  code: string;
  address: string | null;
  mapUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  aliases: string[];
  isActive: boolean;
}
export interface Building extends Audited, Named {
  buildingId: string;
  campusId: string;
  code: string;
  isActive: boolean;
}
export type RoomType = "hall" | "classroom" | "lab" | "office" | "outdoor" | "other";
export const ROOM_TYPES: readonly RoomType[] = ["hall", "classroom", "lab", "office", "outdoor", "other"];
export interface Room extends Audited, Named {
  roomId: string;
  buildingId: string;
  campusId: string;
  code: string;
  /** UI-019: optional, as the administrator wrote it; never derived from the code. */
  floor: string | null;
  type: RoomType;
  capacity: number | null;
  accessible: boolean;
  isActive: boolean;
}

export const ORGANIZATION_TYPES = ["club", "faculty", "department", "student_affairs_office", "office", "union", "association", "center", "external"] as const;
export type OrganizationType = (typeof ORGANIZATION_TYPES)[number];
/** The types a new organization may have; the legacy ones stay valid on existing rows. */
export const NEW_ORGANIZATION_TYPES: readonly OrganizationType[] = ["faculty", "office", "union", "association", "club", "center", "external"];
export interface ReferenceOrganization extends Audited {
  id: string;
  name: string;
  type: OrganizationType;
  isActive: boolean;
  parentOrganizationId: string | null;
  code: string | null;
  nameVi: string | null;
  nameEn: string | null;
  facultyId: string | null;
}
export interface Removal {
  outcome: "deleted" | "deactivated";
  references: number;
}

/** A campus with its buildings and rooms, for pickers (GET /lookups/locations). */
export interface LookupRoom {
  roomId: string;
  code: string;
  name: string;
  /** Optional (UI-019); rooms without one sit directly under their building in the picker. */
  floor?: string | null;
  type: RoomType;
  capacity: number | null;
  accessible: boolean;
}
export interface LookupBuilding {
  buildingId: string;
  code: string;
  name: string;
  rooms: LookupRoom[];
}
export interface LookupCampus {
  campusId: string;
  code: string;
  name: string;
  address: string | null;
  mapUrl: string | null;
  buildings: LookupBuilding[];
}
export interface ResolvedTerm {
  termId: string;
  code: TermCode;
  type: TermType;
  name: string;
  calendarCode: string;
  academicYearCode: string;
  startDate: string;
  endDate: string | null;
  endDateConfirmed: boolean;
}
/** The structured place of a session (contract SessionRoom): `mapUrl` is the campus link behind "Open in Maps". */
export interface SessionRoom {
  roomId: string;
  code: string;
  name: string;
  buildingId: string;
  buildingCode: string;
  buildingName: string;
  campusId: string;
  campusCode: string;
  campusName: string;
  mapUrl: string | null;
  isActive: boolean;
}
export type ScoringTermReason = "NO_PROGRAM" | "NO_CALENDAR" | "OUTSIDE_TERMS" | "END_DATE_UNKNOWN";
export interface MyTerms {
  calendarCode: string | null;
  terms: ResolvedTerm[];
  reason: "NO_PROGRAM" | "NO_CALENDAR" | null;
}

// Forms (what an administrator edits). Empty strings become null in the service.
export interface ProgramForm { code: string; nameVi: string; nameEn: string; programGroup: ProgramGroup; isActive: boolean }
export interface YearForm { code: string; startDate: string; endDate: string }
export interface TermForm {
  code: TermCode;
  order: number;
  type: TermType;
  nameVi: string;
  nameEn: string;
  aliases: string[];
  startDate: string;
  endDate: string | null;
  endDateConfirmed: boolean;
  conductEvaluated: boolean;
}
export interface CalendarForm {
  academicYearId: string;
  code: string;
  nameVi: string;
  nameEn: string;
  sourceNote: string;
  isActive: boolean;
  terms: TermForm[];
}
export interface MappingForm { programId: string; academicYearId: string; facultyId: string | null; calendarId: string }
export interface CampusForm {
  code: string;
  nameVi: string;
  nameEn: string;
  address: string;
  mapUrl: string;
  latitude: string;
  longitude: string;
  aliases: string;
  isActive: boolean;
}
export interface BuildingForm { campusId: string; code: string; nameVi: string; nameEn: string; isActive: boolean }
export interface RoomForm {
  buildingId: string;
  code: string;
  nameVi: string;
  nameEn: string;
  floor: string;
  type: RoomType;
  capacity: string;
  accessible: boolean;
  isActive: boolean;
}
export interface OrganizationForm {
  code: string;
  nameVi: string;
  nameEn: string;
  type: OrganizationType;
  parentOrganizationId: string | null;
  facultyId: string | null;
  isActive: boolean;
}
