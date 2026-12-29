import type { FieldError } from '../helper/adminResponses.ts';
import { pageParams } from '../helper/adminResponses.ts';
import type { AdminLookupStore, AdminOrganization, AdminSemester, OrganizationQuery, OrganizationType } from '../types/AdminLookup.ts';

const TYPES: readonly OrganizationType[] = ['club', 'faculty', 'department', 'student_affairs_office', 'office', 'union', 'association', 'center', 'external'];

export type OrganizationQueryOutcome = { kind: 'ok', query: OrganizationQuery } | { kind: 'invalid', errors: FieldError[] };

/** Lookups for the select inputs of the administration screens: validates the query, then reads. */
export class AdminLookupService {
	private readonly store: AdminLookupStore;

	constructor(store: AdminLookupStore) {
		this.store = store;
	}

	/**
	 * Reads <code>search</code>, <code>type</code>, <code>isActive</code>, <code>page</code> and <code>limit</code>.
	 * @example <caption>Usage</caption>
	 * service.parseOrganizationQuery({ search: 'club', type: 'club', page: '2' });
	 */
	parseOrganizationQuery(query: Record<string, unknown>): OrganizationQueryOutcome {
		const errors: FieldError[] = [];
		const paging = pageParams(query);
		if ('errors' in paging) errors.push(...paging.errors);
		const result: Partial<OrganizationQuery> = {};
		const search = query.search;
		if (search !== undefined && search !== '') {
			if (typeof search !== 'string') errors.push({ field: 'search', code: 'INVALID_TYPE', message: 'Use a single value' });
			else if (search.trim().length > 100) errors.push({ field: 'search', code: 'TOO_LONG', message: 'Use at most 100 characters' });
			else if (search.trim()) result.search = search.trim();
		}
		const type = query.type;
		if (type !== undefined && type !== '') {
			if (typeof type !== 'string' || !TYPES.includes(type as OrganizationType)) errors.push({ field: 'type', code: 'INVALID_VALUE', message: `Use one of ${TYPES.join(', ')}` });
			else result.type = type as OrganizationType;
		}
		const active = query.isActive;
		if (active !== undefined && active !== '') {
			if (active !== 'true' && active !== 'false') errors.push({ field: 'isActive', code: 'INVALID_TYPE', message: 'Use true or false' });
			else result.isActive = active === 'true';
		}
		if (errors.length > 0 || 'errors' in paging) return { kind: 'invalid', errors };
		return { kind: 'ok', query: { ...result, page: paging.page, limit: paging.limit } };
	}

	semesters(): Promise<AdminSemester[]> { return this.store.listSemesters(); }

	organizations(query: OrganizationQuery): Promise<{ items: AdminOrganization[], totalItems: number }> { return this.store.listOrganizations(query); }
}
