import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdminLookupRepository, likePattern, semesterName } from '../../src/repositories/AdminLookupRepository.ts';
import { AdminLookupService } from '../../src/services/AdminLookupService.ts';
import { FakeAdminLookupStore } from '../helpers/adminLookupFake.ts';

test('semester name follows the term digit and the year of the code', () => {
	assert.equal(semesterName('12026'), 'Semester 1, 2026-2027');
	assert.equal(semesterName('22025 '), 'Semester 2, 2025-2026');
	assert.equal(semesterName('X-1'), 'X-1', 'an unknown format is shown as it is');
});

test('LIKE wildcards in a search are literal', () => {
	assert.equal(likePattern('100%_a'), '%100\\%\\_a%');
	assert.equal(likePattern('a\\b'), '%a\\\\b%');
});

test('query parsing: defaults, trimming, and every invalid value is reported', () => {
	const service = new AdminLookupService(new FakeAdminLookupStore());
	assert.deepEqual(service.parseOrganizationQuery({}), { kind: 'ok', query: { page: 1, limit: 10 } });
	assert.deepEqual(service.parseOrganizationQuery({ search: ' club ', type: 'club', isActive: 'true', page: '2', limit: '5' }),
		{ kind: 'ok', query: { search: 'club', type: 'club', isActive: true, page: 2, limit: 5 } });
	const bad = service.parseOrganizationQuery({ type: 'x', isActive: 'no', page: '0', search: ['a', 'b'] });
	assert.equal(bad.kind, 'invalid');
	if (bad.kind === 'invalid') assert.deepEqual(bad.errors.map(e => e.field).sort(), ['isActive', 'page', 'search', 'type']);
});

test('the repository only reads, binds every value, maps the database type and throws on a database error', async () => {
	const calls: { sql: string, params: unknown[] }[] = [];
	const pool = {
		query: async (sql: string, params: unknown[] = []) => {
			calls.push({ sql, params: [...params] });
			if (sql.includes('COUNT(*)')) return { rows: [{ n: '1' }] };
			if (sql.includes('"Organization"')) return { rows: [{ id: '7', name: 'Faculty of IT', type: 'faculty', active: true, parent: '4', code: 'IT', name_vi: 'Khoa Công nghệ Thông tin', name_en: null, faculty_id: 'SEED-FAC-IT', version: 2, updated_at: new Date('2026-12-01T00:00:00Z') }] };
			return { rows: [{ id: 20261, code: '12026', starts: '2026-09-01', ends: '2027-01-31', current: true }] };
		}
	} as any;
	const repo = new AdminLookupRepository(pool);
	const semesters = await repo.listSemesters();
	assert.deepEqual(semesters[0], { semesterId: '20261', code: '12026', name: 'Semester 1, 2026-2027', startDate: '2026-09-01', endDate: '2027-01-31', isCurrent: true });
	const orgs = await repo.listOrganizations({ search: "x'; DROP TABLE", type: 'faculty', isActive: true, page: 3, limit: 5 });
	// name is resolved vi → en → code → the legacy name (specs/011); the bilingual fields and the faculty link are returned as stored.
	assert.deepEqual(orgs, { items: [{ id: '7', name: 'Khoa Công nghệ Thông tin', type: 'faculty', isActive: true, parentOrganizationId: '4', code: 'IT',
		nameVi: 'Khoa Công nghệ Thông tin', nameEn: null, facultyId: 'SEED-FAC-IT', version: 2, updatedAt: '2026-12-01T00:00:00.000Z' }], totalItems: 1 });
	for (const c of calls) {
		assert.match(c.sql.trim(), /^SELECT\b/i);
		assert.ok(!/\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER)\b/i.test(c.sql), c.sql);
		assert.ok(!c.sql.includes('DROP TABLE') && !c.sql.includes("'faculty'"), 'values are bound, not written into the SQL');
	}
	const page = calls.find(c => c.sql.includes('LIMIT'))!;
	assert.ok(page.params.includes('faculty'), 'the type filter is the database value');
	assert.ok(page.params.includes(5) && page.params.includes(10), 'limit 5 and offset 10');
	await assert.rejects(new AdminLookupRepository({ query: async () => { throw new Error('connection lost'); } } as any).listSemesters(), /connection lost/);
});
