import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// must be set before config.ts is loaded (dynamic imports below)
process.env.JWT_SECRET = 'forced-password-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const bcrypt = (await import('bcrypt')).default;
const { createApp } = await import('../../src/app.ts');
const { PasswordCredentialRepository } = await import('../../src/repositories/PasswordCredentialRepository.ts');
const { SessionService } = await import('../../src/services/SessionService.ts');

/** A credential store with the same behaviour as the SQL of PasswordCredentialRepository, for the wiring test. */
class FakeCredentials {
	hash: string;
	mustChange = true;
	version = 1;
	constructor(hash: string) { this.hash = hash; }
	async getUserPasswordHash(id: string) { return id === 'new-account' ? this.hash : null; }
	async updateUserPasswordHash(id: string, currentHash: string, newHash: string) {
		if (id !== 'new-account' || currentHash !== this.hash) return false;
		this.hash = newHash;
		this.mustChange = false;
		this.version += 1;
		return true;
	}
}

let server: Server, base: string, creds: InstanceType<typeof FakeCredentials>;
const realError = console.error;
const auth = (sub: string) => ({ Authorization: `Bearer ${jwt.sign({ sub }, 'forced-password-test-secret')}`, 'Content-Type': 'application/json' });

before(async () => {
	console.error = () => {};
	creds = new FakeCredentials(await bcrypt.hash('Temp-Pass-1', 4));
	const app = createApp({ llmClient: { generate: async () => ({ text: '' }) } as any, passwordCredentialStore: creds as any, quiet: true });
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(() => {
	console.error = realError;
	server.close();
});

test('an account created by an administrator changes its temporary password and the flag clears', async () => {
	assert.equal(creds.mustChange, true);
	const wrong = await fetch(`${base}/profile/password`, { method: 'PATCH', headers: auth('new-account'), body: JSON.stringify({ currentPassword: 'not-the-temp', newPassword: 'My-Own-Pass-1' }) });
	assert.equal(wrong.status, 400);
	assert.equal(((await wrong.json()) as any).code, 'CURRENT_PASSWORD_INCORRECT');
	assert.equal(creds.mustChange, true, 'a wrong current password changes nothing');

	const res = await fetch(`${base}/profile/password`, { method: 'PATCH', headers: auth('new-account'), body: JSON.stringify({ currentPassword: 'Temp-Pass-1', newPassword: 'My-Own-Pass-1' }) });
	assert.equal(res.status, 200);
	assert.equal(creds.mustChange, false);
	assert.equal(creds.version, 2);
	assert.ok(await bcrypt.compare('My-Own-Pass-1', creds.hash));
	assert.ok(!(await bcrypt.compare('Temp-Pass-1', creds.hash)), 'the temporary password stops working');
});

test('the SQL store clears must_change_password in the same statement that sets the new hash', async () => {
	const calls: { sql: string, params: unknown[] }[] = [];
	const pool = { query: async (sql: string, params: unknown[]) => { calls.push({ sql, params }); return { rows: [{ user_id: 'u1' }] }; } } as any;
	const store = new PasswordCredentialRepository(pool);
	assert.equal(await store.updateUserPasswordHash('u1', 'old', 'new'), true);
	assert.match(calls[0].sql.replace(/\s+/g, ' '), /SET password_hash = \$3, must_change_password = FALSE, version = version \+ 1 WHERE user_id = \$1 AND password_hash = \$2 AND is_active IS NOT FALSE/);
	assert.deepEqual(calls[0].params, ['u1', 'old', 'new']);
	const none = new PasswordCredentialRepository({ query: async () => ({ rows: [] }) } as any);
	assert.equal(await none.updateUserPasswordHash('u1', 'old', 'new'), false);
	assert.equal(await none.getUserPasswordHash('u1'), null);
});

test('the current-user context reports mustChangePassword from the database value', async () => {
	const profile = { id: 'u1', email: 'a@b.c', fullName: 'A', phoneNumber: null, avatarUrl: null, academicInfo: null };
	const make = (mustChangePassword: boolean) => new SessionService(
		{ findAccountByEmail: async () => null, getContext: async () => ({ isActive: true, roles: ['student'], permissions: [], mustChangePassword }) },
		{ getProfileByUserId: async () => profile as any });
	const pending = await make(true).me('u1');
	assert.equal(pending.kind === 'ok' && pending.context.user.mustChangePassword, true);
	const released = await make(false).me('u1');
	assert.equal(released.kind === 'ok' && released.context.user.mustChangePassword, false);
});
