import type { ManagerCategory, ManagerFaculty, ManagerLookupStore, ManagerOrganization, ManagerScopeSummary, ManagerSemester } from '../types/ManagerActivity.ts';

/** Thin read-only service over the lookup store (UC-18, UC-20). */
export class ManagerLookupService {
	private readonly store: ManagerLookupStore;

	constructor(store: ManagerLookupStore) {
		this.store = store;
	}

	async organizations(userId: string): Promise<{ items: ManagerOrganization[], summary: ManagerScopeSummary }> {
		const items = await this.store.organizations(userId);
		return { items, summary: scopeSummary(items) };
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

const plural = (n: number): string => `${n} club${n === 1 ? '' : 's'}`;

/**
 * The scope line (D-081): "Managing: <faculty> (includes N clubs)" for a faculty membership, "Managing: <club> (1 club)" for a club
 * membership, "Managing: all organizations" for an office membership; several memberships are joined with "; ". N counts the active
 * clubs below the faculty. Pure: it only reads the list the store returned.
 * @example <caption>Usage</caption>
 * scopeSummary([{ organizationId: '1', name: 'Faculty of IT', type: 'faculty', scopeLevel: 'faculty', parentOrganizationId: null, via: 'membership' }]).label;
 * // "Managing: Faculty of IT (includes 0 clubs)"
 */
export function scopeSummary(items: ManagerOrganization[]): ManagerScopeSummary {
	// The four legacy types are always present; a type added in 1.14.0 appears once an organization has it.
	const childCounts: Partial<Record<ManagerOrganization['type'], number>> & Record<'club' | 'faculty' | 'department' | 'student_affairs_office', number> = { club: 0, faculty: 0, department: 0, student_affairs_office: 0 };
	for (const o of items) childCounts[o.type] = (childCounts[o.type] ?? 0) + 1;
	const roots = items.filter(o => o.via === 'membership' && o.scopeLevel).sort((a, b) => a.name.localeCompare(b.name));
	if (roots.length === 0) return { label: 'Managing: no organizations', childCounts };
	if (roots.some(o => o.scopeLevel === 'office')) return { label: 'Managing: all organizations', childCounts };
	const below = (rootId: string): ManagerOrganization[] => items.filter(o => o.parentOrganizationId === rootId).flatMap(o => [o, ...below(o.organizationId)]);
	const parts = roots.map(o => o.scopeLevel === 'faculty'
		? `${o.name} (includes ${plural(below(o.organizationId).filter(c => c.type === 'club').length)})`
		: `${o.name} (1 club)`);
	return { label: `Managing: ${parts.join('; ')}`, childCounts };
}
