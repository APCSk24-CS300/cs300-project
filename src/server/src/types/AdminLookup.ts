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

/** Contract values: the database type `faculty` is exposed as `faculty_unit`. */
export type OrganizationType = 'club' | 'faculty_unit' | 'department' | 'student_affairs_office';

export interface AdminOrganization {
	id: string,
	name: string,
	type: OrganizationType,
	isActive: boolean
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
