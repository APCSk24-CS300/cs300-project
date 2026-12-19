import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeAudit, withTransaction } from '../../src/repositories/AdminAudit.ts';

function fakePool(failOn?: RegExp) {
	const calls: { sql: string, params?: unknown[] }[] = [];
	let released = 0;
	const client = {
		query: async (sql: string, params?: unknown[]) => {
			calls.push({ sql, params });
			if (failOn && failOn.test(sql)) throw new Error('boom');
			return { rows: [] };
		},
		release: () => { released++; }
	};
	return { pool: { connect: async () => client } as any, calls, released: () => released };
}

test('commits and releases when the work succeeds', async () => {
	const { pool, calls, released } = fakePool();
	const result = await withTransaction(pool, async (c) => { await c.query('SELECT 1'); return 42; });
	assert.equal(result, 42);
	assert.deepEqual(calls.map(c => c.sql), ['BEGIN', 'SELECT 1', 'COMMIT']);
	assert.equal(released(), 1);
});

test('rolls back, does not commit, rethrows the original error and releases when the work throws', async () => {
	const { pool, calls, released } = fakePool();
	await assert.rejects(withTransaction(pool, async () => { throw new Error('work failed'); }), /work failed/);
	assert.deepEqual(calls.map(c => c.sql), ['BEGIN', 'ROLLBACK']);
	assert.equal(released(), 1);
});

test('a failed statement after the first one rolls back and the audit row is not committed', async () => {
	const { pool, calls } = fakePool(/UPDATE "Role"/);
	await assert.rejects(withTransaction(pool, async (c) => {
		await writeAudit(c, { actorUserId: 'A', entityType: 'Role', entityId: '2', action: 'role.permissions.replace' });
		await c.query('UPDATE "Role" SET version = version + 1');
	}), /boom/);
	const sqls = calls.map(c => c.sql);
	assert.ok(!sqls.includes('COMMIT'));
	assert.equal(sqls[sqls.length - 1], 'ROLLBACK');
});

test('writeAudit uses the same client, binds every value, and defaults the reason to the action', async () => {
	const { pool, calls } = fakePool();
	await withTransaction(pool, (c) => writeAudit(c, {
		actorUserId: 'SEED-ADMIN', entityType: 'User', entityId: 'u1', action: 'user.role.update',
		before: { role: 'student' }, after: { role: 'manager' }
	}));
	const insert = calls.find(c => c.sql.includes('INSERT INTO "AuditLog"'))!;
	assert.deepEqual(insert.params, ['SEED-ADMIN', 'User', 'u1', 'user.role.update', 'user.role.update', '{"role":"student"}', '{"role":"manager"}']);
	assert.ok(!insert.sql.includes('SEED-ADMIN'));
});

test('writeAudit keeps a given reason and stores null for missing before or after', async () => {
	const { pool, calls } = fakePool();
	await withTransaction(pool, (c) => writeAudit(c, { actorUserId: 'A', entityType: 'User', entityId: 'u2', action: 'user.create', reason: '  New hire  ', after: { id: 'u2' } }));
	const insert = calls.find(c => c.sql.includes('INSERT INTO "AuditLog"'))!;
	assert.equal(insert.params![4], 'New hire');
	assert.equal(insert.params![5], null);
});
