import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AdminImportService } from '../../src/services/AdminImportService.ts';
import { FakeAdminImportStore, FakeAdminUserStore, FakeAdminWorld } from '../helpers/adminWorld.ts';

const sample = (name: string) => readFileSync(new URL(`../../../specs/006-system-admin/samples/${name}`, import.meta.url));
const fastHasher = { hash: async (plain: string) => `$2b$04$${Buffer.from(plain).toString('base64')}` };

let world: FakeAdminWorld;
let users: FakeAdminUserStore;
let service: AdminImportService;
const actor = { actorUserId: 'admin' };

beforeEach(() => {
	world = FakeAdminWorld.default();
	users = new FakeAdminUserStore(world);
	service = new AdminImportService(users, new FakeAdminImportStore(world, users), {
		limits: { maxBytes: 2_097_152, maxRows: 5000, maxColumns: 20 }, ttlMinutes: 60, hasher: fastHasher, saltRounds: 4,
		now: () => world.now()
	});
});

test('validate stores a session and writes nothing else', async () => {
	const before = world.users.size;
	const out = await service.validate('users', 'users-mixed.csv', sample('users-mixed.csv'), actor);
	assert.equal(out.kind, 'ok');
	if (out.kind !== 'ok') return;
	assert.equal(out.session.status, 'validated');
	assert.equal(out.session.totalRows, 6);
	assert.equal(out.session.validRows, 2);
	assert.equal(out.session.invalidRows, 4);
	assert.equal(world.users.size, before);
	assert.equal(world.audit.length, 0);
});

test('unsupported files, unknown resources and missing columns are refused', async () => {
	assert.equal((await service.validate('users', 'not-a-table.pdf', sample('not-a-table.pdf'), actor)).kind, 'unsupported');
	assert.equal((await service.validate('users', 'categories.csv', sample('categories.csv'), actor)).kind, 'unsupported');
	assert.equal((await service.validate('activities', 'users-valid.csv', sample('users-valid.csv'), actor)).kind, 'invalid');
	// configuration imports need the configuration store, which this service was built without
	const noConfig = await service.validate('score-criteria', 'criteria-conflict.csv', sample('criteria-conflict.csv'), actor);
	assert.equal(noConfig.kind, 'invalid');
});

test('confirm applies only the valid rows, once, and shows each temporary password a single time', async () => {
	const out = await service.validate('users', 'users-mixed.csv', sample('users-mixed.csv'), actor);
	if (out.kind !== 'ok') throw new Error('validation failed');
	const confirmed = await service.confirm(out.session.id, actor);
	assert.equal(confirmed.kind, 'ok');
	if (confirmed.kind !== 'ok') return;
	assert.deepEqual({ ...confirmed.session.result, credentials: undefined }, { created: 2, updated: 0, skipped: 4, credentials: undefined });
	const credentials = confirmed.session.result!.credentials!;
	assert.equal(credentials.length, 2);
	assert.match(credentials[0].temporaryPassword, /^KHTN@[A-Z]+\d{4}$/);
	assert.equal(world.users.get('mixed.ok2@example.com'.split('@')[0]) === undefined, true, 'ids are generated, not the email');
	const created = [...world.users.values()].filter(u => u.email.startsWith('mixed.ok'));
	assert.equal(created.length, 2);
	assert.ok(created.every(u => u.mustChangePassword && u.passwordHash.startsWith('$2b$04$')));
	assert.ok(created.every(u => !credentials.some(c => u.passwordHash.includes(c.temporaryPassword))), 'only a hash is stored');
	assert.equal(world.audit.filter(a => a.action === 'user.create').length, 2);

	const again = await service.confirm(out.session.id, actor);
	assert.equal(again.kind, 'ok');
	if (again.kind !== 'ok') return;
	assert.equal(again.session.result!.created, 2);
	assert.equal(again.session.result!.credentials, undefined, 'the passwords are not shown again');
	assert.equal([...world.users.values()].filter(u => u.email.startsWith('mixed.ok')).length, 2, 'nothing is applied twice');
});

test('cancel changes nothing, and a cancelled or confirmed session cannot be used the other way', async () => {
	const out = await service.validate('users', 'users-valid.csv', sample('users-valid.csv'), actor);
	if (out.kind !== 'ok') throw new Error('validation failed');
	assert.deepEqual(await service.cancel(out.session.id), { kind: 'ok' });
	assert.equal(world.users.size, 5);
	assert.equal((await service.confirm(out.session.id, actor)).kind, 'expired');

	const second = await service.validate('users', 'users-valid.csv', sample('users-valid.csv'), actor);
	if (second.kind !== 'ok') throw new Error('validation failed');
	await service.confirm(second.session.id, actor);
	assert.deepEqual(await service.cancel(second.session.id), { kind: 'confirmed' });
	assert.deepEqual(await service.cancel('nope'), { kind: 'not_found' });
	assert.equal((await service.confirm('nope', actor)).kind, 'not_found');
});

test('a session that passed its expiry cannot be confirmed', async () => {
	const out = await service.validate('users', 'users-valid.csv', sample('users-valid.csv'), actor);
	if (out.kind !== 'ok') throw new Error('validation failed');
	const start = world.now();
	world.now = () => start + 61 * 60_000;
	assert.equal((await service.get(out.session.id))!.status, 'expired');
	const result = await service.confirm(out.session.id, actor);
	assert.equal(result.kind, 'expired');
	assert.equal(world.users.size, 5);
});

test('data that changed after validation is refused and nothing is applied (UC-29 A8)', async () => {
	const out = await service.validate('users', 'users-valid.csv', sample('users-valid.csv'), actor);
	if (out.kind !== 'ok') throw new Error('validation failed');
	await users.create({ id: 'x1', email: 'import.student2@example.com', fullName: 'Taken', role: 'manager', studentNumber: null, facultyId: null, phoneNumber: null, passwordHash: 'h' }, actor);
	const before = world.users.size;
	const result = await service.confirm(out.session.id, actor);
	assert.equal(result.kind, 'changed');
	assert.equal(world.users.size, before);
});

test('a failure while applying leaves no partial changes', async () => {
	const out = await service.validate('users', 'users-valid.csv', sample('users-valid.csv'), actor);
	if (out.kind !== 'ok') throw new Error('validation failed');
	const realCreate = users.create.bind(users);
	let calls = 0;
	users.create = async (input, ctx) => {
		calls += 1;
		if (calls === 2) throw new Error('db down');
		return realCreate(input, ctx);
	};
	const usersBefore = world.users.size;
	await assert.rejects(service.confirm(out.session.id, actor), /db down/);
	assert.equal(world.users.size, usersBefore);
	assert.equal(world.audit.length, 0);
	users.create = realCreate;
	const retry = await service.confirm(out.session.id, actor);
	assert.equal(retry.kind, 'ok');
	assert.equal(world.users.size, usersBefore + 3);
});

test('user-role import changes the single role of each account and skips no-ops and invalid rows', async () => {
	world.users.get('student1')!.email = 'student1@example.com';
	world.users.get('student2')!.email = 'student2@example.com';
	world.users.get('student1')!.facultyId = 'SEED-FAC-IT';
	const out = await service.validate('user-role', 'user-role.xlsx', sample('user-role.xlsx'), actor);
	if (out.kind !== 'ok') throw new Error('validation failed');
	assert.deepEqual(out.session.rows.map(r => r.status), ['valid', 'valid', 'invalid', 'invalid']);
	assert.equal(out.session.rows[0].action, 'none');
	const confirmed = await service.confirm(out.session.id, actor);
	assert.equal(confirmed.kind, 'ok');
	if (confirmed.kind !== 'ok') return;
	assert.deepEqual({ created: confirmed.session.result!.created, updated: confirmed.session.result!.updated, skipped: confirmed.session.result!.skipped }, { created: 0, updated: 1, skipped: 3 });
	assert.equal(world.users.get('student2')!.role, 'manager');
	assert.equal(world.users.get('student1')!.role, 'student');
	assert.equal(confirmed.session.result!.credentials, undefined);
});
