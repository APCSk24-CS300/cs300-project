// The permission rules of spec 008 (invariants, ceiling, governance), as plain functions and through the services over the
// in-memory world, with three administrators.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appliedDefault, difference, lostPermissions, outsideCeiling, readOnlyReason, sameSet } from '../../src/helper/permissionRules.ts';
import { GUARDED_PERMISSIONS } from '../../src/types/PermissionModel.ts';
import { AccountPermissionService } from '../../src/services/AccountPermissionService.ts';
import { AdminUserService } from '../../src/services/AdminUserService.ts';
import { AdminRoleService } from '../../src/services/AdminRoleService.ts';
import { FakeAccountPermissionStore, FakeAdminRoleStore, FakeAdminUserStore, FakeAdminWorld } from '../helpers/adminWorld.ts';

const admin = (id: string, codes: string[], active = true) => ({ id, codes, active });
const ALL = [...GUARDED_PERMISSIONS];

/** admin and admin2 as in the default world, plus a third administrator. */
function threeAdministrators() {
	const world = FakeAdminWorld.default();
	world.addUser({
		id: 'admin3', email: 'admin3@example.com', fullName: 'User admin3', phoneNumber: null, active: true, facultyId: null,
		role: 'administrator', createdAt: '2026-09-01T00:00:00.000Z', version: 1, mustChangePassword: false, passwordHash: 'hash'
	});
	return {
		world,
		accounts: new AccountPermissionService(new FakeAccountPermissionStore(world)),
		users: new AdminUserService(new FakeAdminUserStore(world), { hash: async () => 'hashed' }),
		roles: new AdminRoleService(new FakeAdminRoleStore(world))
	};
}
const idsWithout = (world: FakeAdminWorld, user: string, ...codes: string[]) =>
	[...world.userPermissions.get(user)!].filter(id => !codes.map(c => world.idOf(c)).includes(id));
const by = (actorUserId: string) => ({ actorUserId });

test('every guarded code is reported when its last active holder loses it', () => {
	for (const code of GUARDED_PERMISSIONS) {
		const before = [admin('a', ALL), admin('b', ALL.filter(c => c !== code))];
		assert.deepEqual(lostPermissions(before, [admin('a', ALL.filter(c => c !== code)), before[1]]), [code]);
		assert.deepEqual(lostPermissions(before, [admin('a', ALL, false), before[1]]), [code], 'disabling counts');
		assert.deepEqual(lostPermissions(before, [before[1]]), [code], 'demotion counts');
	}
});

test('a code with another active holder, or with none before, is not reported', () => {
	assert.deepEqual(lostPermissions([admin('a', ALL), admin('b', ALL)], [admin('a', []), admin('b', ALL)]), []);
	assert.deepEqual(lostPermissions([admin('a', ['audit.read'], false)], [admin('a', [], false)]), []);
});

test('ceiling, sets and applying a default', () => {
	assert.deepEqual(outsideCeiling(['ai.chat', 'ai.usage.read'], ['ai.chat']), ['ai.usage.read']);
	assert.equal(sameSet(['a', 'b'], ['b', 'a']), true);
	assert.equal(sameSet(['a'], ['a', 'b']), false);
	assert.deepEqual(appliedDefault(['administrators.manage', 'x'], ['y']), ['administrators.manage', 'y']);
	assert.deepEqual(appliedDefault(['x'], ['y', 'administrators.manage']), ['y']);
	assert.deepEqual(difference(['a', 'b'], ['b', 'c']), { added: ['c'], removed: ['a'] });
});

test('why an account is read-only', () => {
	assert.equal(readOnlyReason('a', ALL, 'a', 'administrator'), 'self');
	assert.equal(readOnlyReason('a', ['users.manage'], 'b', 'manager'), 'roles_manage_required');
	assert.equal(readOnlyReason('a', ['roles.manage'], 'b', 'administrator'), 'administrators_manage_required');
	assert.equal(readOnlyReason('a', ['roles.manage'], 'b', 'manager'), null);
});

test('changing one of three administrators changes no other (SC-001)', async () => {
	const { world, accounts } = threeAdministrators();
	const others = () => JSON.stringify([world.ownCodes('admin'), world.ownCodes('admin3')]);
	const before = others();
	const result = await accounts.replace('admin2', { permissionIds: [world.idOf('audit.read')], reason: 'Audit only' }, null, by('admin'));
	assert.equal(result.kind, 'ok');
	assert.deepEqual(world.ownCodes('admin2'), ['audit.read']);
	assert.equal(others(), before);
});

test('an administrator without administrators.manage cannot touch another administrator in any way', async () => {
	const { world, accounts, users, roles } = threeAdministrators();
	world.revoke('admin2', 'administrators.manage');
	const refused = 'administrators_manage_required';
	const ids = [...world.userPermissions.get('admin3')!];
	assert.equal((await accounts.replace('admin3', { permissionIds: ids, reason: 'x' }, null, by('admin2'))).kind, refused);
	assert.equal((await users.changeRole('admin3', { role: 'manager', reason: 'x' }, null, by('admin2'))).kind, refused);
	assert.equal((await users.changeRole('student1', { role: 'administrator', reason: 'x' }, null, by('admin2'))).kind, refused);
	assert.equal((await users.changeStatus('admin3', { status: 'inactive', reason: 'x' }, null, by('admin2'))).kind, refused);
	assert.equal((await users.reissueTemporaryPassword('admin3', { reason: 'x' }, by('admin2'))).kind, refused);
	assert.equal((await users.create({ email: 'n@example.com', fullName: 'N', role: 'administrator', initialPassword: 'Temp-Pass-1' }, by('admin2'))).kind, refused);
	assert.equal((await roles.replaceRolePermissions('3', { permissionIds: [...world.rolePermissions.get('3')!], reason: 'x' }, null, by('admin2'))).kind, refused);
	assert.equal((await roles.previewDefault('3', 'admin2')).kind, refused);
	assert.equal(world.audit.length, 0, 'nothing was written');
});

test('nobody changes their own role or permissions', async () => {
	const { world, accounts, users } = threeAdministrators();
	assert.equal((await accounts.replace('admin', { permissionIds: [], reason: 'x' }, null, by('admin'))).kind, 'self_protection');
	assert.equal((await users.changeRole('admin', { role: 'manager', reason: 'x' }, null, by('admin'))).kind, 'self_protection');
	assert.equal((await users.changeRole('admin', { role: 'administrator', permissionIds: [world.idOf('audit.read')], reason: 'x' }, null, by('admin'))).kind, 'self_protection');
});

test('the last active holder of a guarded code cannot be revoked, demoted or disabled', async () => {
	for (const operation of ['revoke', 'demote', 'disable'] as const) {
		const { world, accounts, users } = threeAdministrators();
		world.revoke('admin', 'audit.read');
		world.revoke('admin3', 'audit.read');
		const result = operation === 'revoke'
			? await accounts.replace('admin2', { permissionIds: idsWithout(world, 'admin2', 'audit.read'), reason: 'x' }, null, by('admin'))
			: operation === 'demote'
				? await users.changeRole('admin2', { role: 'manager', reason: 'x' }, null, by('admin'))
				: await users.changeStatus('admin2', { status: 'inactive', reason: 'x' }, null, by('admin'));
		assert.deepEqual(result, { kind: 'last_permission_holder', codes: ['audit.read'] }, operation);
		assert.equal(world.users.get('admin2')!.role, 'administrator');
		assert.equal(world.users.get('admin2')!.active, true);
		assert.ok(world.ownCodes('admin2').includes('audit.read'));
		assert.equal(world.audit.length, 0);
	}
});

test('administrators.manage can be taken from another while a holder remains, and then they cannot take it back', async () => {
	const { world, accounts } = threeAdministrators();
	const result = await accounts.replace('admin2', { permissionIds: idsWithout(world, 'admin2', 'administrators.manage'), reason: 'No longer governs' }, null, by('admin'));
	assert.equal(result.kind, 'ok');
	assert.equal(world.audit.at(-1)!.action, 'administrator.governance.update');
	assert.equal((await accounts.replace('admin', { permissionIds: idsWithout(world, 'admin', 'administrators.manage'), reason: 'x' }, null, by('admin2'))).kind, 'administrators_manage_required');
});

test('a departure from the default needs roles.manage; the default itself does not', async () => {
	const { world, users } = threeAdministrators();
	world.revoke('admin2', 'roles.manage');
	const body = { email: 'm@example.com', fullName: 'M', role: 'manager', initialPassword: 'Temp-Pass-1' };
	assert.equal((await users.create({ ...body, permissionIds: [world.idOf('ai.chat')] }, by('admin2'))).kind, 'roles_manage_required');
	assert.equal((await users.create(body, by('admin2'))).kind, 'ok');
});

test('applying a default is all or nothing when it would take a guarded code away', async () => {
	const { world, roles } = threeAdministrators();
	// only admin2 and admin3 hold audit.read, and the new default (written directly) no longer has it
	world.revoke('admin', 'audit.read');
	world.rolePermissions.get('3')!.delete(world.idOf('audit.read'));
	const preview = await roles.previewDefault('3', 'admin');
	assert.equal(preview.kind, 'ok');
	const userIds = preview.kind === 'ok' ? preview.value.accounts.map(a => a.userId) : [];
	const result = await roles.applyDefault('3', { userIds, reason: 'x' }, null, by('admin'));
	assert.deepEqual(result, { kind: 'last_permission_holder', codes: ['audit.read'] });
	assert.ok(world.ownCodes('admin2').includes('audit.read'));
	assert.equal(world.audit.length, 0);
});
