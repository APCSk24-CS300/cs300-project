// Read-only lookups behind the selects of the administration screens (spec 006, D-021). Shaped like openapi.yaml.

export interface AdminSemester {
	semesterId: string,
	code: string,
	name: string,
	/** YYYY-MM-DD */
	startDate: string,
	endDate: string,
	isCurrent: boolean
}

/** Contract values, equal to the database values (contract 1.6.0, D-067; the last five added in 1.14.0, specs/011). */
export type OrganizationType = 'club' | 'faculty' | 'department' | 'student_affairs_office' | 'office' | 'union' | 'association' | 'center' | 'external';

export interface AdminOrganization {
	id: string,
	name: string,
	type: OrganizationType,
	isActive: boolean,
	/** The organization above this one in the tree (spec 007 D-083; editable since 1.14.0); null at the top. */
	parentOrganizationId: string | null,
	/** specs/011: bilingual names (the legacy `name` stays in the database; this `name` is resolved for the locale). */
	code?: string | null,
	nameVi?: string | null,
	nameEn?: string | null,
	facultyId?: string | null,
	version?: number,
	updatedAt?: string
}

export interface OrganizationQuery {
	search?: string,
	type?: OrganizationType,
	isActive?: boolean,
	page: number,
	limit: number,
	locale?: import('../helper/localizedName.ts').NameLocale
}

export interface AdminLookupStore {
	listSemesters(): Promise<AdminSemester[]>,
	listOrganizations(query: OrganizationQuery): Promise<{ items: AdminOrganization[], totalItems: number }>
}
