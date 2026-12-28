// Admin reference data (specs/011-admin-reference-data, contract 1.14.0): programs, academic years, term calendars and
// terms, program ↔ calendar mappings, campuses, buildings, rooms and organizations. Shaped like openapi.yaml.
import type { FieldError } from '../helper/adminResponses.ts';
import type { NameLocale } from '../helper/localizedName.ts';
import type { CalendarTerm, CalendarWarning, ResolutionData, ScoringTermReason, TermCode, TermType } from '../services/referenceCalendar.ts';

export type { CalendarWarning, ScoringTermReason, TermCode, TermType };

interface Audited { version: number, updatedAt: string, updatedBy: string | null }
interface Named { nameVi: string, nameEn: string, name: string }

export type ProgramGroup = 'dai_tra' | 'de_an' | 'other';
export interface Program extends Audited, Named { programId: string, code: string, programGroup: ProgramGroup, isActive: boolean }
export interface AcademicYear extends Audited { academicYearId: string, code: string, startDate: string, endDate: string }
export interface Term extends Audited, Named, CalendarTerm { termId: string, calendarId: string, aliases: string[] }
export interface TermCalendar extends Audited, Named {
	calendarId: string, academicYearId: string, academicYearCode: string, code: string, sourceNote: string | null, isActive: boolean,
	terms: Term[], warnings: CalendarWarning[]
}
export interface ProgramCalendar extends Audited {
	programCalendarId: string, programId: string, programCode: string, academicYearId: string, facultyId: string | null,
	facultyName: string | null, calendarId: string, calendarCode: string, calendarActive: boolean
}
export interface LookupProgram { programId: string, code: string, nameVi: string, nameEn: string, name: string, programGroup: ProgramGroup }
export interface ProgramCalendarOverview { items: ProgramCalendar[], unmappedPrograms: LookupProgram[] }
export interface Campus extends Audited, Named {
	campusId: string, code: string, address: string | null, mapUrl: string | null, latitude: number | null, longitude: number | null,
	aliases: string[], isActive: boolean
}
export interface Building extends Audited, Named { buildingId: string, campusId: string, code: string, isActive: boolean }
export type RoomType = 'hall' | 'classroom' | 'lab' | 'office' | 'outdoor' | 'other';
export interface Room extends Audited, Named {
	roomId: string, buildingId: string, campusId: string, code: string, floor: string | null, type: RoomType, capacity: number | null, accessible: boolean, isActive: boolean
}
export const ORGANIZATION_TYPES = ['club', 'faculty', 'department', 'student_affairs_office', 'office', 'union', 'association', 'center', 'external'] as const;
export type ReferenceOrganizationType = (typeof ORGANIZATION_TYPES)[number];
export interface ReferenceOrganization {
	id: string, name: string, type: ReferenceOrganizationType, isActive: boolean, parentOrganizationId: string | null,
	code: string | null, nameVi: string | null, nameEn: string | null, facultyId: string | null, version: number, updatedAt: string
}
export interface ReferenceRemoval { outcome: 'deleted' | 'deactivated', references: number }

export interface LookupRoom { roomId: string, code: string, nameVi: string, nameEn: string, name: string, floor: string | null, type: RoomType, capacity: number | null, accessible: boolean }
export interface LookupBuilding { buildingId: string, code: string, nameVi: string, nameEn: string, name: string, rooms: LookupRoom[] }
export interface LookupCampus {
	campusId: string, code: string, nameVi: string, nameEn: string, name: string, address: string | null, mapUrl: string | null,
	latitude: number | null, longitude: number | null, buildings: LookupBuilding[]
}
export interface LookupOrganization {
	organizationId: string, code: string | null, nameVi: string, nameEn: string, name: string, type: ReferenceOrganizationType, parentOrganizationId: string | null
}
export interface ResolvedTerm {
	termId: string, code: TermCode, type: TermType, nameVi: string, nameEn: string, name: string, calendarCode: string,
	academicYearCode: string, startDate: string, endDate: string | null, endDateConfirmed: boolean
}
export interface MyTerms { calendarCode: string | null, terms: ResolvedTerm[], reason: 'NO_PROGRAM' | 'NO_CALENDAR' | null }

/** The structured place of a session (contract SessionRoom). */
export interface SessionRoom {
	roomId: string, code: string, name: string, buildingId: string, buildingCode: string, buildingName: string,
	campusId: string, campusCode: string, campusName: string, mapUrl: string | null, isActive: boolean
}

// ---------------------------------------------------------------------------------------------------------------
// Store contract. Rows come back without the resolved `name`; the service adds it for the request locale.
// ---------------------------------------------------------------------------------------------------------------
/** The simple entities, edited field by field with the same create/update/remove flow. */
export type SimpleEntity = 'program' | 'academicYear' | 'calendar' | 'campus' | 'building' | 'room' | 'organization';
export type Values = Record<string, unknown>;
export interface ChangeActor { actorUserId: string }

export type WriteOutcome<T> =
	| { kind: 'ok', row: T }
	| { kind: 'not_found' }
	| { kind: 'precondition_failed', current: T }
	| { kind: 'duplicate', field: string }
	| { kind: 'invalid', errors: FieldError[] };
export type RemoveOutcome =
	| { kind: 'ok', removal: ReferenceRemoval }
	| { kind: 'not_found' }
	| { kind: 'in_use', references: number }
	| { kind: 'precondition_failed', current: unknown };

export interface ListFilter { includeInactive?: boolean, academicYearId?: string, campusId?: string, buildingId?: string, search?: string }

export interface ReferenceDataStore {
	list(entity: SimpleEntity, filter: ListFilter): Promise<Values[]>,
	get(entity: SimpleEntity, id: string): Promise<Values | null>,
	create(entity: SimpleEntity, values: Values, actor: ChangeActor): Promise<WriteOutcome<Values>>,
	update(entity: SimpleEntity, id: string, values: Values, version: number | null, actor: ChangeActor): Promise<WriteOutcome<Values>>,
	remove(entity: SimpleEntity, id: string, version: number | null, actor: ChangeActor): Promise<RemoveOutcome>,

	/** The terms of one calendar, ordered. */
	termsOf(calendarId: string): Promise<Values[]>,
	getTerm(termId: string): Promise<Values | null>,
	/** Creates a calendar and its terms in one transaction. */
	createCalendarWithTerms(values: Values, terms: Values[], actor: ChangeActor): Promise<WriteOutcome<Values>>,
	createTerm(values: Values, actor: ChangeActor): Promise<WriteOutcome<Values>>,
	updateTerm(termId: string, values: Values, version: number | null, actor: ChangeActor): Promise<WriteOutcome<Values>>,
	deleteTerm(termId: string, version: number | null, actor: ChangeActor): Promise<WriteOutcome<Values>>,

	mappings(academicYearId: string): Promise<Values[]>,
	getMapping(id: string): Promise<Values | null>,
	createMapping(values: Values, actor: ChangeActor): Promise<WriteOutcome<Values>>,
	updateMapping(id: string, calendarId: string, version: number | null, actor: ChangeActor): Promise<WriteOutcome<Values>>,
	deleteMapping(id: string, version: number | null, actor: ChangeActor): Promise<RemoveOutcome>,

	facultyExists(facultyId: string): Promise<boolean>,
	resolutionData(): Promise<ResolutionData & { termNames: Record<string, { nameVi: string, nameEn: string, termId: string }> }>,
	studentContext(userId: string): Promise<{ programId: string | null, facultyId: string | null } | null>,
	locations(campusId?: string): Promise<{ campuses: Values[], buildings: Values[], rooms: Values[] }>
}

export type { NameLocale };
