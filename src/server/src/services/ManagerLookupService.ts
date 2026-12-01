import type { ManagerCategory, ManagerFaculty, ManagerLookupStore, ManagerOrganization, ManagerSemester } from '../types/ManagerActivity.ts';

/** Thin read-only service over the lookup store (UC-18, UC-20). */
export class ManagerLookupService {
	private readonly store: ManagerLookupStore;

	constructor(store: ManagerLookupStore) {
		this.store = store;
	}

	organizations(userId: string): Promise<ManagerOrganization[]> {
		return this.store.organizations(userId);
	}

	faculties(): Promise<ManagerFaculty[]> {
		return this.store.faculties();
	}

	categories(): Promise<ManagerCategory[]> {
		return this.store.categories();
	}

	semesters(): Promise<ManagerSemester[]> {
		return this.store.semesterList();
	}
}
