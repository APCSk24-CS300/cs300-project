// SQL-level checks for AdminConfigRepository with a scripted fake `query` (like AdminRepositories.test.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdminConfigRepository } from '../../src/repositories/AdminConfigRepository.ts';

type Reply = { rows: any[] } | Error;

function scriptedPool(rules: [RegExp, Reply][]) {
	const calls: { sql: string, params?: unknown[] }[] = [];
	const client = {
		query: async (sql: string, params?: unknown[]) => {
			calls.push({ sql, params });
			for (const [re, reply] of rules) {
				if (re.test(sql)) {
					if (reply instanceof Error) throw reply;
					return reply;
				}
			}
			return { rows: [] };
		},
		release: () => {}
	};
	return { pool: { connect: async () => client, query: client.query } as any, calls, sqls: () => calls.map(c => c.sql.replace(/\s+/g, ' ').trim()) };
}

const category = (over: Record<string, unknown> = {}) => ({ id: '1', name: 'Volunteering', description: null, is_active: true, version: 1, activity_count: '0', ...over });
const versionRow = (over: Record<string, unknown> = {}) => ({
	id: '7', criterion_id: '1', semester_id: '20261', activation_at: new Date('2026-09-01T00:00:00Z'), activated_at: new Date('2026-09-01T00:00:00Z'),
	weight: 1, min_points: 0, max_points: 10, semester_cap: 30, version: 1, is_used: true, ...over
});

test('a category used by activities is never deactivated: no UPDATE, no audit, nothing deleted', async () => {
	const { pool, sqls } = scriptedPool([[/FROM "ActivityCategory" c/, { rows: [category({ activity_count: '3' })] }]]);
	const result = await new AdminConfigRepository(pool).deactivateCategory('1', null, { actorUserId: 'a' });
	assert.deepEqual(result, { kind: 'in_use', activityCount: 3 });
	const all = sqls().join('\n');
	assert.ok(!all.includes('UPDATE "ActivityCategory"') && !all.includes('INSERT INTO "AuditLog"'));
});

test('an unused category is deactivated with a version bump and an audit row in the same transaction', async () => {
	const { pool, sqls } = scriptedPool([[/FROM "ActivityCategory" c/, { rows: [category()] }]]);
	const result = await new AdminConfigRepository(pool).deactivateCategory('1', 1, { actorUserId: 'a', reason: 'Retired' });
	assert.equal(result.kind, 'ok');
	const all = sqls();
	const order = ['BEGIN', 'FOR UPDATE OF c', 'SET is_active = FALSE, version = version + 1', 'INSERT INTO "AuditLog"', 'COMMIT'];
	let from = 0;
	for (const needle of order) {
		const at = all.findIndex((s, i) => i >= from && s.includes(needle));
		assert.ok(at >= from, `${needle} should run after the previous step`);
		from = at;
	}
});

test('a stale version is reported with the current category and writes nothing', async () => {
	const { pool, sqls } = scriptedPool([[/FROM "ActivityCategory" c/, { rows: [category({ version: 4 })] }]]);
	const result = await new AdminConfigRepository(pool).updateCategory('1', { name: 'New' }, 2, { actorUserId: 'a' });
	assert.equal(result.kind, 'precondition_failed');
	assert.ok(!sqls().some(s => s.startsWith('UPDATE')));
});

test('the repository never deletes and never updates a policy version in place, except to activate it', async () => {
	const source = (await import('node:fs')).readFileSync(new URL('../../src/repositories/AdminConfigRepository.ts', import.meta.url), 'utf8');
	assert.ok(!/DELETE FROM/i.test(source), 'configuration is deactivated, never deleted (BR-ADM-08)');
	const updates = source.match(/UPDATE "ScoringPolicyVersion"[^`]*/g) ?? [];
	assert.equal(updates.length, 1);
	assert.match(updates[0], /SET activated_at = CURRENT_TIMESTAMP, version = version \+ 1/);
});

test('creating a policy version inserts a draft (no activated_at) bound with parameters, after the duplicate check', async () => {
	const { pool, calls, sqls } = scriptedPool([
		[/FROM "ScoreCriterion" WHERE criterion_id = \$1::bigint FOR UPDATE/, { rows: [{}] }],
		[/FROM "Semester"/, { rows: [{}] }],
		[/RETURNING policy_version_id/, { rows: [{ id: '9' }] }],
		[/FROM "ScoringPolicyVersion" v WHERE v.criterion_id = \$1::bigint ORDER BY/, { rows: [versionRow({ id: '9', activated_at: null, is_used: false })] }]
	]);
	const result = await new AdminConfigRepository(pool).createPolicyVersion('1', { semesterId: '20262', activationAt: new Date('2027-02-01T00:00:00Z'), weight: 1, minPoints: 0, maxPoints: 10, semesterCap: 30 }, { actorUserId: 'a' });
	assert.equal(result.kind, 'ok');
	if (result.kind === 'ok') assert.equal(result.version.status, 'draft');
	const insert = calls.find(c => c.sql.includes('INSERT INTO "ScoringPolicyVersion"'))!;
	assert.ok(!insert.sql.includes('activated_at'));
	assert.deepEqual(insert.params!.slice(0, 2), ['1', '20262']);
	const all = sqls();
	assert.ok(all.findIndex(s => s.includes('activation_at = $3')) < all.findIndex(s => s.includes('INSERT INTO "ScoringPolicyVersion"')));
});

test('a version for the same criterion, semester and time is a duplicate, and says when it is used', async () => {
	const { pool } = scriptedPool([
		[/FROM "ScoreCriterion" WHERE criterion_id = \$1::bigint FOR UPDATE/, { rows: [{}] }],
		[/FROM "Semester"/, { rows: [{}] }],
		[/activation_at = \$3/, { rows: [versionRow()] }]
	]);
	const result = await new AdminConfigRepository(pool).createPolicyVersion('1', { semesterId: '20261', activationAt: new Date('2026-09-01T00:00:00Z'), weight: 1, minPoints: 0, maxPoints: 10, semesterCap: 30 }, { actorUserId: 'a' });
	assert.deepEqual(result, { kind: 'duplicate', used: true });
});

test('activation sets activated_at only on a draft, and a version that was already activated is refused', async () => {
	const draft = scriptedPool([
		[/FOR UPDATE/, { rows: [{}] }],
		[/FROM "ScoringPolicyVersion" v WHERE v.criterion_id/, { rows: [versionRow({ activated_at: null, is_used: false })] }]
	]);
	assert.equal((await new AdminConfigRepository(draft.pool).activatePolicyVersion('1', '7', 1, { actorUserId: 'a' })).kind, 'ok');
	assert.ok(draft.sqls().some(s => s.includes('SET activated_at = CURRENT_TIMESTAMP')));
	const already = scriptedPool([
		[/FOR UPDATE/, { rows: [{}] }],
		[/FROM "ScoringPolicyVersion" v WHERE v.criterion_id/, { rows: [versionRow()] }]
	]);
	assert.equal((await new AdminConfigRepository(already.pool).activatePolicyVersion('1', '7', null, { actorUserId: 'a' })).kind, 'invalid_state');
	assert.ok(!already.sqls().some(s => s.includes('SET activated_at')));
});

test('ids that are not whole numbers never reach the database', async () => {
	const { pool, calls } = scriptedPool([]);
	const store = new AdminConfigRepository(pool);
	assert.equal(await store.getCriterion('1; DROP TABLE x'), null);
	assert.deepEqual(await store.updateCategory('abc', { name: 'x' }, null, { actorUserId: 'a' }), { kind: 'not_found' });
	assert.deepEqual(await store.activatePolicyVersion('x', 'y', null, { actorUserId: 'a' }), { kind: 'not_found' });
	assert.equal(calls.filter(c => /DROP|abc/.test(c.sql + JSON.stringify(c.params ?? []))).length, 0);
});
