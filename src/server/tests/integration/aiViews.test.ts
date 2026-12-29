// specs/003 T063: the ai_gateway role and the ai_*_v views on a real database (tests/helpers/testDb.ts). The role cannot read
// password hashes, base tables or other students' rows through the lookups; every lookup is keyed by the verified user.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type pg from 'pg';
import { FIX, seedAiFixture, skipReason, testPools } from '../helpers/testDb.ts';
import { AiToolViewsRepository } from '../../src/repositories/AiToolViewsRepository.ts';

let owner: pg.Pool, gateway: pg.Pool;
before(async () => {
	if (skipReason) return;
	({ owner, gateway } = testPools());
	await seedAiFixture(owner);
});
after(async () => { await owner?.end(); await gateway?.end(); });

const denied = async (sql: string) => {
	await assert.rejects(gateway.query(sql), (e: { code?: string }) => e.code === '42501', sql);
};

test('ai_gateway cannot read password hashes or any base table with personal data', { skip: skipReason }, async () => {
	await denied('SELECT password_hash FROM "User" LIMIT 1');
	await denied('SELECT * FROM "User" LIMIT 1');
	await denied('SELECT * FROM "Registration" LIMIT 1');
	await denied('SELECT * FROM "Student" LIMIT 1');
	await denied('SELECT * FROM "RefreshToken" LIMIT 1');
	await denied('SELECT * FROM "AuditLog" LIMIT 1');
	await denied('SELECT * FROM "AiFlag" LIMIT 1');
	await denied('UPDATE "SystemSetting" SET setting_value = \'false\' WHERE setting_key = \'ai.enabled\'');
	await denied('UPDATE "AiUserQuota" SET ai_disabled = false');
	await denied('DELETE FROM "AiRequestLog"');
});

test('no view exposes a password, an email or a phone number', { skip: skipReason }, async () => {
	const { rows } = await gateway.query<{ table_name: string, column_name: string }>(
		`SELECT table_name, column_name FROM information_schema.columns
		 WHERE table_schema = 'public' AND table_name LIKE 'ai\\_%\\_v' ESCAPE '\\'`);
	assert.ok(rows.length > 10, 'the views are visible to ai_gateway');
	const bad = rows.filter(r => /password|hash|email|phone|token/i.test(r.column_name));
	assert.deepEqual(bad, []);
});

test('own registrations only: student A never sees student B\'s rows', { skip: skipReason }, async () => {
	const repo = new AiToolViewsRepository(gateway);
	const a = await repo.myRegistrations(FIX.studentA, null, 50);
	const b = await repo.myRegistrations(FIX.studentB, null, 50);
	assert.ok(b.some(r => r.activity_title === 'AI test activity of student B'));
	assert.ok(!a.some(r => r.activity_title === 'AI test activity of student B'));
	assert.ok(a.every(r => !('user_id' in r)), 'rows carry no user id (FR-013)');
});

test('activity search: no drafts, no activities of another faculty, nothing the student is already registered in', { skip: skipReason }, async () => {
	const repo = new AiToolViewsRepository(gateway);
	const search = (userId: string, facultyId: string) =>
		repo.searchActivities({ userId, facultyId, query: 'AI test', category: null, openOnly: false, limit: 50 });
	const forA = (await search(FIX.studentA, FIX.facultyA)).map(r => r.activity_id);
	assert.ok(forA.includes(FIX.open));
	assert.ok(!forA.includes(FIX.draft), 'drafts never appear');
	assert.ok(!forA.includes(FIX.facultyBOnly), 'faculty-restricted activities stay in their faculty');
	const forB = (await search(FIX.studentB, FIX.facultyB)).map(r => r.activity_id);
	assert.ok(forB.includes(FIX.facultyBOnly));
	assert.ok(!forB.includes(FIX.registeredByB), 'already registered');
});

test('the manager view holds counts only, never student names or ids', { skip: skipReason }, async () => {
	const { rows } = await gateway.query('SELECT * FROM ai_managed_activity_v WHERE manager_user_id = $1', [FIX.manager]);
	assert.ok(rows.length >= 1);
	for (const row of rows) {
		assert.deepEqual(Object.keys(row).sort(), ['activity_id', 'confirmed', 'manager_user_id', 'pending', 'status', 'title', 'waitlisted']);
	}
});

test('migration 054 views: own participations and requests only, with no free text', { skip: skipReason }, async () => {
	const repo = new AiToolViewsRepository(gateway);
	const has = (await gateway.query(`SELECT to_regclass('public.ai_my_request_v') IS NOT NULL AS ok`)).rows[0].ok;
	if (!has) return;   // database before migration 054
	assert.equal((await repo.myParticipations(FIX.studentB, 10)).length, 1);
	assert.deepEqual(await repo.myParticipations(FIX.studentA, 10), []);
	const b = await repo.myRequests(FIX.studentB, null, 10);
	assert.equal(b.length, 1);
	assert.ok(!JSON.stringify(b).includes(FIX.requestSubjectB), 'the request subject (free text) is not exposed');
	assert.deepEqual(await repo.myRequests(FIX.studentA, null, 10), []);
	const { rows } = await gateway.query<{ column_name: string }>(
		`SELECT column_name FROM information_schema.columns WHERE table_name = 'ai_my_request_v'`);
	assert.ok(!rows.some(r => /claim|subject|reason|evidence|note|comment/.test(r.column_name)), rows.map(r => r.column_name).join(','));
	await denied('SELECT * FROM "ManagedRequest" LIMIT 1');
	await denied('SELECT * FROM "Participation" LIMIT 1');
});

test('single-purpose lookups: activity by id, own status, schedule, policy section, links and categories', { skip: skipReason }, async () => {
	const repo = new AiToolViewsRepository(gateway);
	assert.equal((await repo.activityById(FIX.draft)), null, 'drafts are not found');
	assert.deepEqual((await repo.activityById(FIX.facultyBOnly))?.faculty_ids, [FIX.facultyB]);
	assert.equal(await repo.myRegistrationStatus(FIX.studentA, FIX.registeredByB), null, 'B\'s registration is not A\'s');
	assert.equal(await repo.myRegistrationStatus(FIX.studentB, FIX.registeredByB), 'confirmed');
	assert.deepEqual(await repo.mySchedule(FIX.studentA, new Date(0), new Date('2100-01-01'), 50), []);
	const sections = await repo.policySection('2');
	assert.ok(sections.length > 0 && sections.every(s => s.section_key === '2' || s.section_key.startsWith('2.')));
	assert.ok(!(await repo.policySection('1')).some(s => s.section_key.startsWith('12')));
	assert.ok((await repo.serviceLinks(null, 10)).every(l => typeof l.url === 'string'));
	assert.ok((await repo.activityCategories()).length > 0);
});

