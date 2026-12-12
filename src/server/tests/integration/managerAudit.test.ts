import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// No secrets in the audit trail (spec 007, T068): every manager write leaves who, what and when, with only the changed fields, and nothing
// that looks like a token, a password or personal data beyond ids.
process.env.JWT_SECRET = 'manager-audit-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { createApp } = await import('../../src/app.ts');
const { ManagerWorld } = await import('../helpers/managerWorld.ts');

let world: InstanceType<typeof ManagerWorld>;
let server: Server, base: string;
let bearer: string;
const realError = console.error;

before(() => {
	console.error = () => {};
	world = ManagerWorld.default();
	const app = createApp({ llmClient: { generate: async () => ({ text: '' }) } as any, adminAccessStore: world.accessStore(), managerActivityStore: world, managerLookupStore: world, activityPublicStore: world, quiet: true } as any);
	server = app.listen(0);
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
	bearer = `Bearer ${jwt.sign({ sub: 'M1' }, 'manager-audit-test-secret')}`;
});
after(() => { console.error = realError; server.close(); });

const send = (method: string, path: string, body?: unknown, ifMatch?: string) => fetch(base + path, {
	method, headers: { Authorization: bearer, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(ifMatch ? { 'If-Match': ifMatch } : {}) }, body: body === undefined ? undefined : JSON.stringify(body)
});

const FORBIDDEN_KEY = /pass|secret|token|authorization|cookie|e-?mail|phone|address|birth|hash/i;
function walk(value: unknown, visit: (key: string, v: unknown) => void) {
	if (value && typeof value === 'object') for (const [k, v] of Object.entries(value as Record<string, unknown>)) { visit(k, v); walk(v, visit); }
}

test('every manager write is audited with who, what and when, and the entries carry only changed fields and no secrets', async () => {
	const created = await (await send('POST', '/manager/activities', { title: 'Audit me', organizationId: '1', description: 'Secret-looking text: password=hunter2' })).json() as any;
	const id = created.data.activityId as string;
	const etag = `"${created.data.version}"`;
	const patched = await send('PATCH', `/manager/activities/${id}`, { title: 'Audit me too', description: 'Secret-looking text: password=hunter2' }, etag);
	assert.equal(patched.status, 200);
	assert.equal((await send('POST', '/manager/activities/ACT-1/announcements', { title: 'Hello', message: 'Body' })).status, 201);
	assert.equal((await send('POST', '/manager/activities/ACT-1/transitions', { to: 'cancelled' }, '"1"')).status, 200);

	const mine = world.audit.filter(a => a.actorUserId === 'M1');
	assert.ok(mine.length >= 4, `expected at least 4 entries, got ${mine.length}`);
	for (const entry of mine) {
		assert.ok(entry.entityType && entry.entityId && entry.action, 'what');
		assert.ok(!Number.isNaN(Date.parse(entry.at)), 'when');
		const blob = JSON.stringify([entry.before ?? null, entry.after ?? null, entry.reason]);
		assert.ok(!blob.includes(bearer.slice(7)), 'the access token is never stored');
		assert.ok(!/eyJ[A-Za-z0-9_-]{10,}\./.test(blob), 'nothing that looks like a JWT');
		for (const side of [entry.before, entry.after]) walk(side, (k) => assert.ok(!FORBIDDEN_KEY.test(k), `${entry.action}: field "${k}" must not be audited`));
	}

	// only the changed fields: the description was sent but did not change, so it is in neither side of the edit entry
	const edit = mine.find(a => a.entityId === id && a.action.includes('update'))
		?? mine.find(a => a.entityId === id && a.before && a.after);
	assert.ok(edit, 'the edit is audited');
	// besides the changed field, the after values say where the change came from (D-099)
	assert.deepEqual(Object.keys(edit!.after as object).filter(k => !/Organization(Id|Name)$/.test(k)).sort(), ['title']);
	assert.deepEqual(Object.keys(edit!.before as object).sort(), ['title']);
});
