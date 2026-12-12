// SQL-level checks of the permission writes with a scripted fake `query`: the lock comes first, a rule broken after the
// write rolls everything back, a failing audit write rolls back, and each change writes exactly one audit row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccountPermissionRepository } from '../../src/repositories/AccountPermissionRepository.ts';
import { AdminRoleRepository } from '../../src/repositories/AdminRoleRepository.ts';
import { AdminUserRepository } from '../../src/repositories/AdminUserRepository.ts';

type Reply = { rows: any[] } | Error;

/** Answers each query by the first matching rule; a function rule can answer differently each time. */
function scriptedPool(rules: [RegExp, Reply | (() => Reply)][]) {
	const calls: { sql: string, params?: unknown[] }[] = [];
	const query = async (sql: string, params?: unknown[]) => {
		const flat = sql.replace(/\s+/g, ' ').trim();
		calls.push({ sql: flat, params });
		for (const [re, reply] of rules) {
			if (re.test(flat)) {
				const r = typeof reply === 'function' ? reply() : reply;
				if (r instanceof Error) throw r;
				return r;
			}
		}
		return { rows: [] };
	};
	const pool = { connect: async () => ({ query, release: () => {} }), query } as any;
	return { pool, calls, sqls: () => calls.map(c => c.sql) };
}

const FULL = ['administrators.manage', 'users.manage', 'roles.manage', 'criteria.manage', 'reports.view', 'audit.read'];
const admins = (...codes: string[][]) => ({ rows: codes.map((c, i) => ({ id: `a${i + 1}`, active: true, codes: c })) });

/** An administrator list that answers the locked read with <code>before</code> and the later read with <code>after</code>. */
function adminRules(before: { rows: any[] }, after: { rows: any[] }): [RegExp, Reply | (() => Reply)][] {
	return [
		[/ORDER BY u\.user_id FOR UPDATE OF u$/, before],
		[/WHERE r\.code = 'administrator' ORDER BY u\.user_id$/, after]
	];
}

const target = (role: string, version = 1) => ({ rows: [{ role, version }] });
const permission = (id: string, code: string) => ({ id, code, description: null });
const common = (role: string): [RegExp, Reply][] => [
	[/SELECT current_user = 'app_runtime'/, { rows: [{ restricted: false }] }],
	[/SELECT r\.code AS role, u\.version/, target(role)],
	[/JOIN "RoleAllowedPermission" a ON a\.role_id = r\.role_id/, { rows: [permission('900', 'ai.chat'), permission('922', 'audit.read')] }],
	[/FROM "Permission" WHERE permission_id = ANY/, { rows: [permission('900', 'ai.chat')] }]
];

test('restricted Manager replacement uses the scoped audited database routine', async () => {
	const { pool, calls } = scriptedPool([
		[/SELECT current_user = 'app_runtime'/, { rows: [{ restricted: true }] }],
		...adminRules(admins(FULL), admins(FULL)), ...common('manager')
	]);
	assert.equal((await new AccountPermissionRepository(pool).replace('m1', ['900'], 1, ctx)).kind, 'ok');
	const write = calls.find(call => call.sql.includes('phase_c_replace_manager_permissions'));
	assert.deepEqual(write?.params, ['a1', 'm1', ['900'], 1, 'r']);
	assert.ok(!calls.some(call => call.sql.startsWith('DELETE FROM "UserPermission"')));
});

const ctx = { actorUserId: 'a1', reason: 'r' };
const count = (sqls: string[], needle: string) => sqls.filter(s => s.includes(needle)).length;

test('replace: the lock comes before any read, one audit row, committed', async () => {
	const { pool, sqls } = scriptedPool([...adminRules(admins(FULL), admins(FULL)), ...common('manager')]);
	const result = await new AccountPermissionRepository(pool).replace('m1', ['900'], 1, ctx);
	assert.equal(result.kind, 'ok');
	const all = sqls();
	assert.equal(all[0], 'BEGIN');
	assert.match(all[1], /pg_advisory_xact_lock/);
	assert.equal(count(all, 'INSERT INTO "AuditLog"'), 1);
	assert.ok(all.findIndex(s => s.startsWith('DELETE FROM "UserPermission"')) < all.findIndex(s => s.startsWith('INSERT INTO "UserPermission"')));
	assert.equal(all.at(-1), 'COMMIT');
});

test('replace: taking the last holder of a guarded code rolls the whole change back', async () => {
	const { pool, sqls } = scriptedPool([...adminRules(admins(FULL, FULL), admins(FULL.filter(c => c !== 'audit.read'), FULL.filter(c => c !== 'audit.read'))), ...common('administrator')]);
	const result = await new AccountPermissionRepository(pool).replace('a2', ['900'], 1, ctx);
	assert.deepEqual(result, { kind: 'last_permission_holder', codes: ['audit.read'] });
	assert.ok(sqls().includes('ROLLBACK'));
	assert.ok(!sqls().includes('COMMIT'));
	assert.equal(count(sqls(), 'INSERT INTO "AuditLog"'), 0);
});

test('replace: a failing audit write rolls back and surfaces the error', async () => {
	const { pool, sqls } = scriptedPool([[/INSERT INTO "AuditLog"/, new Error('disk full')], ...adminRules(admins(FULL), admins(FULL)), ...common('manager')]);
	await assert.rejects(new AccountPermissionRepository(pool).replace('m1', ['900'], 1, ctx), /disk full/);
	assert.ok(sqls().includes('ROLLBACK'));
	assert.ok(!sqls().includes('COMMIT'));
});

test('replace: self, governance, version and ceiling are refused before any write', async () => {
	const cases: [string, string, string, number, string[]][] = [
		['a1', 'administrator', 'self_protection', 1, ['900']],
		['a2', 'administrator', 'administrators_manage_required', 1, ['900']],
		['m1', 'manager', 'precondition_failed', 7, ['900']],
		['s1', 'student', 'not_allowed_for_role', 1, ['902']]
	];
	for (const [user, role, kind, version, ids] of cases) {
		const governor = kind === 'administrators_manage_required' ? FULL.filter(c => c !== 'administrators.manage') : FULL;
		const { pool, sqls } = scriptedPool([
			...adminRules(admins(governor), admins(governor)),
			[/FROM "Permission" WHERE permission_id = ANY/, { rows: [permission(ids[0], ids[0] === '902' ? 'ai.usage.read' : 'ai.chat')] }],
			...common(role)
		]);
		const result = await new AccountPermissionRepository(pool).replace(user, ids, version, ctx);
		assert.equal(result.kind, kind);
		assert.ok(!sqls().some(s => s.startsWith('DELETE') || s.startsWith('INSERT')), kind);
	}
});

const userRow = (over: Record<string, unknown> = {}) => ({
	user_id: 'a2', email: 'a2@example.com', full_name: 'A Two', phone_number: null, is_active: true, created_at: new Date(), version: 1,
	role: 'administrator', faculty_id: null, faculty_code: null, faculty_name: null, ...over
});

test('changeRole and changeStatus: demoting or disabling the last holder of a guarded code rolls back', async () => {
	const without = FULL.filter(c => c !== 'reports.view');
	for (const run of [
		(repo: AdminUserRepository) => repo.changeRole('a2', 'manager', null, ctx),
		(repo: AdminUserRepository) => repo.changeStatus('a2', false, null, ctx)
	]) {
		const { pool, sqls } = scriptedPool([...adminRules(admins(without, FULL), admins(without)), [/WHERE u\.user_id = \$1 FOR UPDATE/, { rows: [userRow()] }]]);
		assert.deepEqual(await run(new AdminUserRepository(pool)), { kind: 'last_permission_holder', codes: ['reports.view'] });
		assert.ok(sqls().includes('ROLLBACK'));
		assert.equal(count(sqls(), 'INSERT INTO "AuditLog"'), 0);
	}
});

test('apply default: one audit row per changed account, rolled back as a whole when a guarded code is lost', async () => {
	const role = { id: '3', code: 'administrator', name: 'Administrator', description: null, version: 1 };
	const rules = (after: { rows: any[] }): [RegExp, Reply | (() => Reply)][] => [
		...adminRules(admins(FULL, FULL, FULL), after),
		[/FROM "Role" WHERE role_id = \$1 FOR UPDATE/, { rows: [role] }],
		[/JOIN "RoleAllowedPermission" a ON/, { rows: [permission('920', 'users.manage'), permission('929', 'administrators.manage')] }],
		[/JOIN "RolePermission" rp ON rp\.role_id = r\.role_id/, { rows: [permission('920', 'users.manage')] }],
		[/WHERE ur\.role_id = \$1 AND u\.user_id <> \$2/, { rows: [
			{ user_id: 'a2', full_name: 'B', email: 'b@x', is_active: true, codes: ['administrators.manage'] },
			{ user_id: 'a3', full_name: 'C', email: 'c@x', is_active: true, codes: [] }
		] }]
	];
	const ok = scriptedPool(rules(admins(FULL, FULL, FULL)));
	assert.deepEqual(await new AdminRoleRepository(ok.pool).applyDefault('3', ['a2', 'a3'], 1, ctx), { kind: 'ok', updated: 2 });
	assert.equal(count(ok.sqls(), 'INSERT INTO "AuditLog"'), 2);

	const changedList = scriptedPool(rules(admins(FULL)));
	assert.equal((await new AdminRoleRepository(changedList.pool).applyDefault('3', ['a2'], 1, ctx)).kind, 'precondition_failed');
	assert.equal(count(changedList.sqls(), 'INSERT INTO "AuditLog"'), 0);

	const lost = scriptedPool(rules(admins([], [], [])));
	assert.equal((await new AdminRoleRepository(lost.pool).applyDefault('3', ['a2', 'a3'], 1, ctx)).kind, 'last_permission_holder');
	assert.ok(lost.sqls().includes('ROLLBACK'));
	assert.ok(!lost.sqls().includes('COMMIT'));
});
