import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bandOf, distributionOf, weekStartOf } from '../../src/helper/reportBands.ts';
import { AdminReportRepository } from '../../src/repositories/AdminReportRepository.ts';
import { AdminReportService } from '../../src/services/AdminReportService.ts';
import { FakeAdminReportStore } from '../helpers/adminReportFake.ts';

test('bands: the boundaries belong to the higher band, the first band takes zero and below, over 100 stays in the last', () => {
	const cases: [number, string][] = [[0, '0-49'], [49.99, '0-49'], [50, '50-64'], [64.99, '50-64'], [65, '65-79'], [79.5, '65-79'], [80, '80-89'], [89.99, '80-89'], [90, '90-100'], [100, '90-100'], [130, '90-100'], [-5, '0-49']];
	for (const [score, band] of cases) assert.equal(bandOf(score), band, String(score));
});

test('distribution: always five bands in order, zero when empty', () => {
	assert.deepEqual(distributionOf([]).map(b => [b.range, b.studentCount]), [['0-49', 0], ['50-64', 0], ['65-79', 0], ['80-89', 0], ['90-100', 0]]);
	assert.deepEqual(distributionOf([0, 49, 50, 95]).map(b => b.studentCount), [2, 1, 0, 0, 1]);
});

test('weeks start on Monday in Vietnam time', () => {
	assert.equal(weekStartOf(new Date('2026-09-07T10:00:00+07:00')), '2026-09-07');
	assert.equal(weekStartOf(new Date('2026-09-13T23:30:00+07:00')), '2026-09-07', 'Sunday evening is still that week');
	assert.equal(weekStartOf(new Date('2026-09-13T17:30:00Z')), '2026-09-14', '00:30 on Monday in Vietnam is already the next week');
});

test('filters: real dates only, end not before start, academic year is two consecutive years', () => {
	const service = new AdminReportService(new FakeAdminReportStore());
	const ok = service.parseFilters({ semesterId: '20261', academicYear: '2026-2027', from: '2026-09-01', to: '2026-12-31', organizationId: '3' });
	assert.deepEqual(ok, { kind: 'ok', filters: { semesterId: '20261', academicYear: { from: 2026, to: 2027 }, from: '2026-09-01', to: '2026-12-31', organizationId: '3' } });
	assert.deepEqual(service.parseFilters({}), { kind: 'ok', filters: {} });
	for (const q of [{ from: '2026-02-30' }, { to: '2026-13-01' }, { from: '2026-12-02', to: '2026-12-01' }, { academicYear: '2026-2029' }, { semesterId: '1; DROP' }, { organizationId: '-1' }, { from: ['2026-01-01', '2026-01-02'] }]) {
		assert.equal(service.parseFilters(q).kind, 'invalid', JSON.stringify(q));
	}
});

test('the report repository only reads: no statement other than SELECT or WITH, every filter is a bound parameter', async () => {
	const calls: { sql: string, params: unknown[] }[] = [];
	const query = async (sql: string, params: unknown[] = []) => {
		calls.push({ sql,params });
		return { rows:sql.includes('LEFT JOIN (SELECT semester_id') ? [] : [{ n:'0',users:'0',students:'0',managers:'0' }] };
	};
	const pool = { query,connect:async () => ({ query,release() {} }) } as any;
	const repo = new AdminReportRepository(pool);
	const filters = { semesterId: '20261', academicYear: { from: 2026, to: 2027 }, from: '2026-09-01', to: '2026-12-31', organizationId: '7' };
	await repo.overview(filters);
	await repo.activities(filters);
	await repo.registrations(filters);
	await repo.trainingScores(filters);
	assert.ok(calls.length >= 10);
	for (const c of calls) {
		assert.match(c.sql.trim(), /^(SELECT|WITH|BEGIN$|COMMIT$|SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY$)\b/i);
		assert.ok(!/\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER)\b/i.test(c.sql), c.sql);
		assert.ok(!c.sql.includes('20261') && !c.sql.includes('2026-09-01') && !c.sql.includes("'7'"), 'filter values are bound, not written into the SQL');
	}
	const registrations = calls.find(c => c.sql.includes('date_trunc'))!;
	assert.ok(registrations.params.includes('20261') && registrations.params.includes('2026-09-01'));
	assert.match(registrations.sql, /Asia\/Ho_Chi_Minh/);
	assert.ok(calls.some(c => c.sql.includes('FROM "Activity" WHERE organization_id=$1') && c.params[0] === '7'));
});

test('a database error is thrown, not turned into zeros', async () => {
	const fail = async () => { throw new Error('connection lost'); };
	const repo = new AdminReportRepository({ query:fail,connect:fail } as any);
	await assert.rejects(repo.registrations({}), /connection lost/);
	await assert.rejects(repo.trainingScores({}), /connection lost/);
	const source = readFileSync(new URL('../../src/repositories/AdminReportRepository.ts', import.meta.url), 'utf8');
	assert.ok(!/catch\s*[({]/.test(source), 'the repository never swallows an error');
});
