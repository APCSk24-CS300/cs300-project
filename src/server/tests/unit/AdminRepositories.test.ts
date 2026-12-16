// SQL-level checks for the admin repositories with a scripted fake `query` (the style of ProfileRepository.test.ts):
// which statements run, in what order, with bound parameters, and that a failure rolls back without committing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdminUserRepository } from '../../src/repositories/AdminUserRepository.ts';
import { AdminRoleRepository } from '../../src/repositories/AdminRoleRepository.ts';

type Reply = { rows: any[] } | Error;

/** Answers each query by the first matching rule; unmatched queries return no rows. Records every statement. */
function scriptedPool(rules: [RegExp, Reply | (() => Reply)][]) {
	const calls: { sql: string, params?: unknown[] }[] = [];
	const client = {
		query: async (sql: string, params?: unknown[]) => {
			calls.push({ sql, params });
			for (const [re, reply] of rules) {
				if (re.test(sql)) {
					const r = typeof reply === 'function' ? reply() : reply;
					if (r instanceof Error) throw r;
					return r;
				}
			}
			return { rows: [] };
		},
		release: () => {}
	};
	const pool = { connect: async () => client, query: client.query } as any;
	return { pool, calls, sqls: () => calls.map(c => c.sql.replace(/\s+/g, ' ').trim()) };
}

const userRow = (over: Record<string, unknown> = {}) => ({
	user_id: 'u1', email: 'u1@example.com', full_name: 'U One', phone_number: null, is_active: true, created_at: new Date('2026-09-01T00:00:00Z'),
	version: 1, role: 'student', faculty_id: 'F1', faculty_code: 'IT', faculty_name: 'IT', permissions: ['ai.chat'], ...over
});

test('list binds every filter, escapes LIKE wildcards and orders by a whitelisted column', async () => {
	const { pool, calls } = scriptedPool([[/FROM "User" u/, { rows: [{ ...userRow(), total: '1' }] }]]);
	const result = await new AdminUserRepository(pool).list({ search: '50%_off', role: 'student', status: 'active', sortBy: 'fullName', sortOrder: 'asc' }, 2, 10);
	assert.equal(result.total, 1);
	const { sql, params } = calls[0];
	assert.match(sql, /ORDER BY lower\(u\.full_name\) ASC, u\.user_id/);
	assert.match(sql, /u\.is_active IS NOT FALSE/);
	assert.deepEqual(params, ['%50\\%\\_off%', 'student', 10, 10]);
	assert.ok(!sql.includes('50%'), 'the search term is never concatenated into the SQL');
});

test('changeRole: a stale version rolls back as a result, with no UPDATE and no audit row', async () => {
	const { pool, sqls } = scriptedPool([[/WHERE u\.user_id = \$1 FOR UPDATE/, { rows: [userRow({ version: 3 })] }]]);
	const result = await new AdminUserRepository(pool).changeRole('u1', 'manager', 2, { actorUserId: 'a1', reason: 'r' });
	assert.equal(result.kind, 'precondition_failed');
	const all = sqls().join('\n');
	assert.ok(!/UPDATE "UserRole"/.test(all) && !/INSERT INTO "AuditLog"/.test(all));
	assert.ok(all.includes('COMMIT'), 'a refused change ends the transaction without writing');
});

test('changeRole: the acting administrator cannot demote themselves and the last administrator cannot be demoted', async () => {
	const admin = userRow({ user_id: 'a1', role: 'administrator' });
	const governor = (id: string) => ({ id, active: true, codes: ['administrators.manage', 'roles.manage'] });
	const self = scriptedPool([[/ORDER BY u\.user_id FOR UPDATE OF u/, { rows: [governor('a1'), governor('a2')] }], [/WHERE u\.user_id = \$1 FOR UPDATE/, { rows: [admin] }]]);
	assert.equal((await new AdminUserRepository(self.pool).changeRole('a1', 'manager', null, { actorUserId: 'a1', reason: 'r' })).kind, 'self_protection');
	const last = scriptedPool([[/ORDER BY u\.user_id FOR UPDATE OF u/, { rows: [governor('someone-else')] }], [/WHERE u\.user_id = \$1 FOR UPDATE/, { rows: [admin] }]]);
	assert.equal((await new AdminUserRepository(last.pool).changeRole('a1', 'manager', null, { actorUserId: 'someone-else', reason: 'r' })).kind, 'last_administrator');
	assert.ok(!last.sqls().join('\n').includes('UPDATE "UserRole"'));
});

test('changeRole success: lock order, one role row updated, version bumped, audit in the same transaction', async () => {
	const { pool, sqls } = scriptedPool([[/WHERE u\.user_id = \$1/, { rows: [userRow()] }]]);
	const result = await new AdminUserRepository(pool).changeRole('u1', 'manager', 1, { actorUserId: 'a1', reason: 'Promoted' });
	assert.equal(result.kind, 'ok');
	const all = sqls();
	const order = ['BEGIN', 'FOR UPDATE OF u', 'UPDATE "UserRole" SET role_id', 'version = version + 1', 'INSERT INTO "AuditLog"', 'COMMIT'];
	let from = 0;
	for (const needle of order) {
		const at = all.findIndex((s, i) => i >= from && s.includes(needle));
		assert.ok(at >= from, `${needle} should run after the previous step`);
		from = at;
	}
});

test('a statement that fails after the first one rolls back and never commits', async () => {
	const { pool, sqls } = scriptedPool([
		[/WHERE u\.user_id = \$1/, { rows: [userRow()] }],
		[/UPDATE "UserRole"/, new Error('connection lost')]
	]);
	await assert.rejects(new AdminUserRepository(pool).changeRole('u1', 'manager', 1, { actorUserId: 'a1', reason: 'r' }), /connection lost/);
	assert.ok(sqls().includes('ROLLBACK'));
	assert.ok(!sqls().includes('COMMIT'));
	assert.ok(!sqls().some(s => s.includes('INSERT INTO "AuditLog"')));
});

test('create: a duplicate email is reported before anything is inserted; a racing unique violation is mapped too', async () => {
	const dup = scriptedPool([[/lower\(email\) = lower\(\$1\)/, { rows: [{}] }]]);
	const input = { id: '23127001', email: 'a@b.c', fullName: 'A', role: 'student' as const, studentNumber: '23127001', facultyId: 'F1', phoneNumber: null, passwordHash: '$2b$hash' };
	assert.deepEqual(await new AdminUserRepository(dup.pool).create(input, { actorUserId: 'a1' }), { kind: 'duplicate', field: 'email' });
	assert.ok(!dup.sqls().some(s => s.startsWith('INSERT INTO "User"')));
	const race = scriptedPool([
		[/SELECT 1 FROM "Faculty"/, { rows: [{}] }],
		[/INSERT INTO "User"/, Object.assign(new Error('dup'), { code: '23505', constraint: 'User_email_key' })]
	]);
	assert.deepEqual(await new AdminUserRepository(race.pool).create(input, { actorUserId: 'a1' }), { kind: 'duplicate', field: 'email' });
	assert.ok(race.sqls().includes('ROLLBACK'));
});

test('create stores the password hash and never the plain password, and marks the account for a password change', async () => {
	const { pool, calls } = scriptedPool([[/SELECT 1 FROM "Faculty"/, { rows: [{}] }], [/FROM "User" u/, { rows: [userRow({ user_id: '23127001' })] }]]);
	await new AdminUserRepository(pool).create({ id: '23127001', email: 'a@b.c', fullName: 'A', role: 'student', studentNumber: '23127001', facultyId: 'F1', phoneNumber: null, passwordHash: '$2b$10$hash' }, { actorUserId: 'a1' });
	const insert = calls.find(c => c.sql.includes('INSERT INTO "User"'))!;
	assert.match(insert.sql, /must_change_password\)\s+VALUES \(\$1, TRUE, \$2, \$3, \$4, \$5, TRUE\)/);
	assert.ok(insert.params!.includes('$2b$10$hash'));
	const audit = calls.find(c => c.sql.includes('INSERT INTO "AuditLog"'))!;
	assert.ok(!JSON.stringify(audit.params).includes('hash'));
	const student = calls.find(c => c.sql.includes('INSERT INTO "Student"'))!;
	assert.equal(student.params![2], 2023);
});

test('restricted local create uses the audited initialization routine and no direct permission writes', async () => {
	const { pool, calls, sqls } = scriptedPool([
		[/to_regprocedure\('public.local_admin_initialize_account/, { rows: [{ restricted: true }] }],
		[/SELECT 1 FROM "Faculty"/, { rows: [{}] }],
		[/FROM "User" u/, { rows: [userRow({ user_id: '23127001' })] }]
	]);
	const result = await new AdminUserRepository(pool).create({ id: '23127001', email: 'a@b.c', fullName: 'A', role: 'student', studentNumber: '23127001', facultyId: 'F1', phoneNumber: null, passwordHash: 'hash' }, { actorUserId: 'a1' });
	assert.equal(result.kind, 'ok');
	const all = sqls();
	const init = calls.find(c => c.sql.startsWith('SELECT public.local_admin_initialize_account'))!;
	assert.deepEqual(init.params, ['a1', '23127001', 'student', [], 'Account created with the reviewed permissions']);
	assert.ok(all.findIndex(s => s.startsWith('INSERT INTO "Student"')) < all.findIndex(s => s.startsWith('SELECT public.local_admin_initialize_account')));
	assert.ok(!all.some(s => /^(INSERT INTO "UserRole"|DELETE FROM "UserPermission"|INSERT INTO "UserPermission"|INSERT INTO "AuditLog")/.test(s)));
	assert.equal(all.at(-1), 'COMMIT');
});

test('role permissions: protected administrator permissions cannot be dropped, nothing is deleted', async () => {
	const { pool, sqls } = scriptedPool([
		[/ORDER BY u\.user_id FOR UPDATE OF u/, { rows: [{ id: 'a1', active: true, codes: ['administrators.manage'] }] }],
		[/JOIN "RoleAllowedPermission" a/, { rows: [{ id: '900', code: 'ai.chat', description: null }] }],
		[/FROM "Role" WHERE role_id = \$1 FOR UPDATE/, { rows: [{ id: '3', code: 'administrator', name: 'Administrator', description: null, version: 1 }] }],
		[/FROM "Permission" WHERE permission_id = ANY/, { rows: [{ id: '900', code: 'ai.chat', description: null }] }]
	]);
	const result = await new AdminRoleRepository(pool).replaceRolePermissions('3', ['900'], 1, { actorUserId: 'a1', reason: 'r' });
	assert.equal(result.kind, 'protected_permission');
	assert.deepEqual((result as any).codes.sort(), ['audit.read', 'criteria.manage', 'reports.view', 'roles.manage', 'users.manage']);
	assert.ok(!sqls().some(s => s.startsWith('DELETE FROM "RolePermission"')));
});

test('role permissions: replace deletes and inserts in one transaction with a version bump and an audit row', async () => {
	const role = { id: '2', code: 'manager', name: 'Manager', description: null, version: 1 };
	const { pool, sqls, calls } = scriptedPool([
		[/JOIN "RoleAllowedPermission" a/, { rows: [{ id: '900', code: 'ai.chat', description: null }] }],
		[/FROM "Role" WHERE role_id = \$1/, { rows: [role] }],
		[/FROM "Permission" WHERE permission_id = ANY/, { rows: [{ id: '900', code: 'ai.chat', description: null }] }]
	]);
	const result = await new AdminRoleRepository(pool).replaceRolePermissions('2', ['900'], 1, { actorUserId: 'a1', reason: 'r' });
	assert.equal(result.kind, 'ok');
	const all = sqls();
	assert.ok(all.indexOf('BEGIN') < all.findIndex(s => s.startsWith('DELETE FROM "RolePermission"')));
	assert.ok(all.findIndex(s => s.startsWith('DELETE FROM "RolePermission"')) < all.findIndex(s => s.includes('INSERT INTO "RolePermission"')));
	assert.ok(all.some(s => s.includes('UPDATE "Role" SET version = version + 1')));
	assert.ok(all.includes('COMMIT'));
	assert.deepEqual(calls.find(c => c.sql.includes('INSERT INTO "RolePermission"'))!.params, ['2', ['900']]);
});

test('role id that is not a whole number is a not-found result without touching the database', async () => {
	const { pool, calls } = scriptedPool([]);
	assert.equal(await new AdminRoleRepository(pool).getRolePermissions('1 OR 1=1'), null);
	assert.equal(calls.length, 0);
});
