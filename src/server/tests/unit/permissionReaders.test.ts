// Every place that reads what an account may do reads the account's own set, inside the allowed set of its role, never the
// role default (spec 008 FR-006, FR-017).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.JWT_SECRET = 'permission-readers-test-secret';
const jwt = (await import('jsonwebtoken')).default;
const { IdentityRepository } = await import('../../src/repositories/IdentityRepository.ts');
const { SessionRepository } = await import('../../src/repositories/SessionRepository.ts');
const { createSessionRoute } = await import('../../src/routes/SessionRoute.ts');

function recordingPool(rows: any[] = []) {
	const sqls: string[] = [];
	return { sqls, pool: { query: async (sql: string) => { sqls.push(sql); return { rows }; } } as any };
}

function readsTheAccountSet(sql: string) {
	assert.match(sql, /"UserPermission"/);
	assert.match(sql, /"RoleAllowedPermission"/);
	assert.doesNotMatch(sql, /"RolePermission"/);
}

test('the permission check of the AI, hub and registration routes reads the account set', async () => {
	const { pool, sqls } = recordingPool();
	assert.equal(await new IdentityRepository(pool).hasPermission('u1', 'ai.chat'), false);
	readsTheAccountSet(sqls[0]);
});

test('the versioned session context reads the account set', async () => {
	const { pool, sqls } = recordingPool([{ is_active: true, must_change_password: false, roles: ['student'], permissions: [] }]);
	assert.deepEqual((await new SessionRepository(pool).getContext('u1'))!.permissions, []);
	readsTheAccountSet(sqls[0]);
});

test('the older /api/auth/me reads the account set', async () => {
	const { pool, sqls } = recordingPool([{ user_id: 'u1', email: 'a@b.c', full_name: 'A', roles: ['student'], permissions: ['ai.chat'] }]);
	const server = express().use('/api/auth', createSessionRoute(pool)).listen(0);
	try {
		const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/auth/me`, {
			headers: { Authorization: `Bearer ${jwt.sign({ sub: 'u1' }, 'permission-readers-test-secret')}` }
		});
		assert.equal(res.status, 200);
		assert.deepEqual((await res.json() as any).permissions, ['ai.chat']);
		readsTheAccountSet(sqls[0]);
	} finally {
		server.close();
	}
});
