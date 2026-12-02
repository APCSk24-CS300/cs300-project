// In-memory lookup store with the same rules as AdminLookupRepository (newest semester first, current semester by date,
// organizations ordered by name, case-insensitive search, filters and pagination).
import type { AdminLookupStore, AdminOrganization, AdminSemester, OrganizationQuery } from '../../src/types/AdminLookup.ts';
import { semesterName } from '../../src/repositories/AdminLookupRepository.ts';

export class FakeAdminLookupStore implements AdminLookupStore {
	fail = false;
	/** Vietnam-time date used for isCurrent. */
	today = '2026-12-01';
	semesterRows = [
		{ id: '20261', code: '12026', start: '2026-09-01', end: '2027-01-31' },
		{ id: '20252', code: '22025', start: '2026-02-01', end: '2026-06-30' }
	];
	organizations: AdminOrganization[] = [
		{ id: '1', name: 'Faculty of IT', type: 'faculty', isActive: true, parentOrganizationId: '4' },
		{ id: '2', name: 'chess club', type: 'club', isActive: true, parentOrganizationId: '1' },
		{ id: '3', name: 'Old Debate Club', type: 'club', isActive: false, parentOrganizationId: '4' },
		{ id: '4', name: 'Student Affairs Office', type: 'student_affairs_office', isActive: true, parentOrganizationId: null }
	];

	private check() { if (this.fail) throw new Error('db down'); }

	async listSemesters(): Promise<AdminSemester[]> {
		this.check();
		return [...this.semesterRows].sort((a, b) => b.start.localeCompare(a.start))
			.map(r => ({ semesterId: r.id, code: r.code, name: semesterName(r.code), startDate: r.start, endDate: r.end, isCurrent: r.start <= this.today && r.end >= this.today }));
	}

	async listOrganizations(q: OrganizationQuery): Promise<{ items: AdminOrganization[], totalItems: number }> {
		this.check();
		const rows = this.organizations
			.filter(o => (!q.search || o.name.toLowerCase().includes(q.search.toLowerCase())) && (!q.type || o.type === q.type) && (q.isActive === undefined || o.isActive === q.isActive))
			.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id));
		return { items: rows.slice((q.page - 1) * q.limit, q.page * q.limit), totalItems: rows.length };
	}
}
