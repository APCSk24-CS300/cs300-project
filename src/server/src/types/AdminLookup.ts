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

/** Contract values, equal to the database values (contract 1.6.0, D-067). */
export type OrganizationType = 'club' | 'faculty' | 'department' | 'student_affairs_office';

export interface AdminOrganization {
	id: string,
	name: string,
	type: OrganizationType,
	isActive: boolean,
	/** The organization above this one in the tree (read only, spec 007 D-083); null at the top. */
	parentOrganizationId: string | null
}

export interface OrganizationQuery {
	search?: string,
	type?: OrganizationType,
	isActive?: boolean,
	page: number,
	limit: number
}

export interface AdminLookupStore {
	listSemesters(): Promise<AdminSemester[]>,
	listOrganizations(query: OrganizationQuery): Promise<{ items: AdminOrganization[], totalItems: number }>
}
