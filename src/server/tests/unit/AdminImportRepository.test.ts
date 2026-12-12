// SQL-level checks for AdminImportRepository with a scripted fake `query` (like AdminRepositories.test.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdminImportRepository } from '../../src/repositories/AdminImportRepository.ts';
import { AdminUserRepository } from '../../src/repositories/AdminUserRepository.ts';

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

const ID = '11111111-2222-3333-4444-555555555555';
const session = (over: Record<string, unknown> = {}) => ({
	import_id: ID, resource: 'users', status: 'validated', file_name: 'users.csv', total_rows: 2, valid_rows: 1, invalid_rows: 1,
	rows: [], impact: { affectedSemesters: [], affectedRecords: 1 }, result: null, created_by_user_id: 'admin',
	created_at: new Date('2026-12-01T00:00:00Z'), expires_at: new Date('2026-12-01T01:00:00Z'), ...over
});
const userRow = { user_id: 'u1', email: 'u1@example.com', full_name: 'U', phone_number: null, is_active: true, created_at: new Date(), version: 1, role: 'manager', faculty_id: null, faculty_code: null, faculty_name: null, permissions: [] };
const prepared = { kind: 'users' as const, creates: [{ rowNumber: 1, input: { id: 'u1', email: 'u1@example.com', fullName: 'U', role: 'manager' as const, studentNumber: null, facultyId: null, phoneNumber: null, passwordHash: '$2b$h' } }] };

function repo(rules: [RegExp, Reply][]) {
	const s = scriptedPool(rules);
	return { ...s, store: new AdminImportRepository(s.pool, new AdminUserRepository(s.pool)) };
}

test('create stores the rows and impact as bound JSON, never concatenated, and derives the counts', async () => {
	const { store, calls } = repo([[/RETURNING import_id/, { rows: [{ import_id: ID }] }], [/FROM "ImportSession"\s+WHERE import_id/, { rows: [session()] }]]);
	await store.create({
		resource: 'users', fileName: "o'brien.csv", createdByUserId: 'admin', expiresAt: new Date('2026-12-01T01:00:00Z'), impact: { affectedSemesters: [], affectedRecords: 1 },
		rows: [{ rowNumber: 1, status: 'valid', action: 'create', errors: [], proposedValues: {} }, { rowNumber: 2, status: 'invalid', action: null, errors: [], proposedValues: {} }]
	});
	const insert = calls.find(c => c.sql.includes('INSERT INTO "ImportSession"'))!;
	assert.deepEqual(insert.params!.slice(0, 5), ['users', "o'brien.csv", 2, 1, 1]);
	assert.ok(!insert.sql.includes("o'brien"));
});

test('an id that is not a UUID never reaches the database', async () => {
	const { store, calls } = repo([]);
	assert.equal(await store.get('1 OR 1=1'), null);
	assert.deepEqual(await store.cancel('x'), { kind: 'not_found' });
	assert.deepEqual(await store.confirm('x', prepared, { actorUserId: 'a' }), { kind: 'not_found' });
	assert.equal(calls.length, 0);
});

test('confirm: an already confirmed session returns its stored result and writes nothing', async () => {
	const { store, sqls } = repo([[/FROM "ImportSession"/, { rows: [session({ status: 'confirmed', result: { created: 1, updated: 0, skipped: 1 } })] }]]);
	const outcome = await store.confirm(ID, prepared, { actorUserId: 'admin' });
	assert.equal(outcome.kind, 'ok');
	assert.equal((outcome as any).applied, false);
	const all = sqls().join('\n');
	assert.ok(!all.includes('INSERT INTO "User"') && !all.includes('INSERT INTO "AuditLog"'));
});

test('confirm: cancelled and expired sessions are refused', async () => {
	for (const status of ['cancelled', 'expired']) {
		const { store } = repo([[/FROM "ImportSession"/, { rows: [session({ status })] }]]);
		assert.equal((await store.confirm(ID, prepared, { actorUserId: 'admin' })).kind, status);
	}
});

test('confirm: locks the session, creates each account and its audit row, stores the result, then commits', async () => {
	const { store, sqls } = repo([
		[/FROM "ImportSession"\s+WHERE import_id = \$1::uuid FOR UPDATE/, { rows: [session()] }],
		[/FROM "User" u/, { rows: [userRow] }]
	]);
	const outcome = await store.confirm(ID, prepared, { actorUserId: 'admin' });
	assert.equal(outcome.kind, 'ok');
	const all = sqls();
	const order = ['BEGIN', 'FOR UPDATE', 'INSERT INTO "User"', 'INSERT INTO "UserRole"', 'INSERT INTO "AuditLog"', "SET status = 'confirmed'", 'COMMIT'];
	let from = 0;
	for (const needle of order) {
		const at = all.findIndex((s, i) => i >= from && s.includes(needle));
		assert.ok(at >= from, `${needle} should run after the previous step`);
		from = at;
	}
	assert.ok(all.filter(s => s.includes('INSERT INTO "AuditLog"')).length >= 2, 'one entry per account plus the import summary');
});

test('confirm: a row that no longer applies rolls everything back and the session stays validated', async () => {
	const { store, sqls } = repo([
		[/FROM "ImportSession"\s+WHERE import_id = \$1::uuid FOR UPDATE/, { rows: [session()] }],
		[/lower\(email\) = lower/, { rows: [{}] }]
	]);
	const outcome = await store.confirm(ID, prepared, { actorUserId: 'admin' });
	assert.deepEqual(outcome, { kind: 'changed', rowNumbers: [1] });
	assert.ok(sqls().includes('ROLLBACK'));
	assert.ok(!sqls().includes('COMMIT'));
	assert.ok(!sqls().some(s => s.includes("SET status = 'confirmed'")));
});

test('confirm: a racing duplicate insert is a rollback, not a partial import', async () => {
	const { store, sqls } = repo([
		[/FROM "ImportSession"\s+WHERE import_id = \$1::uuid FOR UPDATE/, { rows: [session()] }],
		[/INSERT INTO "User"/, Object.assign(new Error('dup'), { code: '23505', constraint: 'User_email_key' })]
	]);
	assert.deepEqual(await store.confirm(ID, prepared, { actorUserId: 'admin' }), { kind: 'changed', rowNumbers: [] });
	assert.ok(sqls().includes('ROLLBACK'));
});

test('cancel: refuses a confirmed session and otherwise marks it cancelled in a transaction', async () => {
	const confirmed = repo([[/SELECT status FROM "ImportSession"/, { rows: [{ status: 'confirmed' }] }]]);
	assert.deepEqual(await confirmed.store.cancel(ID), { kind: 'confirmed' });
	const open = repo([[/SELECT status FROM "ImportSession"/, { rows: [{ status: 'validated' }] }]]);
	assert.deepEqual(await open.store.cancel(ID), { kind: 'ok' });
	assert.ok(open.sqls().some(s => s.includes("SET status = 'cancelled'")));
});
