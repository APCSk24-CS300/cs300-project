import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ManagerActivityRepository } from '../../src/repositories/ManagerActivityRepository.ts';

// The scope query of the organization tree (spec 007, D-055). The behaviour is exercised against a real database in the real-mode run (T093);
// here a recording pool checks what is asked: only active memberships with a scope level, the office shortcut, the recursion that stops on a
// cycle, and the descendants of faculty memberships only.
const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

function pool(members: { organization_id: string, scope_level: string }[], tree: string[] = []) {
	const calls: { sql: string, params: unknown[] }[] = [];
	const query = async (text: string, params: unknown[] = []) => {
		const sql = squash(text);
		calls.push({ sql, params });
		if (/FROM "OrganizationMember"/.test(sql)) return { rows: members, rowCount: members.length };
		if (/WITH RECURSIVE tree/.test(sql)) return { rows: tree.map(id => ({ id })), rowCount: tree.length };
		if (/SELECT organization_id::text AS id FROM "Organization" ORDER BY/.test(sql)) return { rows: ['1', '2', '3', '10'].map(id => ({ id })), rowCount: 4 };
		return { rows: [], rowCount: 0 };
	};
	return { calls, pool: { query } as never };
}

test('no membership with a scope level: empty scope, one query, no recursion', async () => {
	const p = pool([]);
	assert.deepEqual(await new ManagerActivityRepository(p.pool).scopeFor('M3'), { organizationIds: [], office: false });
	assert.equal(p.calls.length, 1);
	assert.match(p.calls[0]!.sql, /scope_level IS NOT NULL/);
	assert.match(p.calls[0]!.sql, /starts_at <= CURRENT_TIMESTAMP AND \(ends_at IS NULL OR ends_at > CURRENT_TIMESTAMP\)/, 'ended and future memberships grant nothing');
	assert.deepEqual(p.calls[0]!.params, ['M3']);
});

test('an office membership covers every organization, without walking the tree', async () => {
	const p = pool([{ organization_id: '10', scope_level: 'office' }, { organization_id: '3', scope_level: 'club' }]);
	const scope = await new ManagerActivityRepository(p.pool).scopeFor('MO');
	assert.deepEqual(scope, { organizationIds: ['1', '2', '3', '10'], office: true });
	assert.ok(!p.calls.some(c => /RECURSIVE/.test(c.sql)));
});

test('faculty memberships walk down the tree, club memberships stay put; roots and walking roots are passed as parameters', async () => {
	const p = pool([{ organization_id: '1', scope_level: 'faculty' }, { organization_id: '2', scope_level: 'club' }], ['1', '2', '3']);
	const scope = await new ManagerActivityRepository(p.pool).scopeFor('M1');
	assert.deepEqual(scope, { organizationIds: ['1', '2', '3'], office: false });
	const recursive = p.calls.find(c => /WITH RECURSIVE tree/.test(c.sql))!;
	assert.deepEqual(recursive.params, [[1, 2], [1]], 'every membership is a root, only the faculty root descends');
	assert.match(recursive.sql, /UNION SELECT/, 'UNION (not UNION ALL), so a cycle in the parent links ends the recursion');
	assert.doesNotMatch(recursive.sql, /UNION ALL/);
	assert.match(recursive.sql, /WHERE t\.root = ANY\(\$2::bigint\[\]\)/);
});

test('the descendants of a report organization are limited to the allowed ids', async () => {
	const p = pool([], []);
	await new ManagerActivityRepository(p.pool).descendantsIn('1', ['1', '3']);
	const c = p.calls[0]!;
	assert.match(c.sql, /WITH RECURSIVE t\(id\)/);
	assert.deepEqual(c.params, [1, [1, 3]]);
	assert.deepEqual(await new ManagerActivityRepository(pool([]).pool).descendantsIn("1; DROP TABLE x", ['1']), [], 'a non-numeric id never reaches the database');
});
