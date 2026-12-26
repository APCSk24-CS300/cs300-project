import assert from 'node:assert/strict';
import { test } from 'node:test';
import { databaseUrl, disposableFunction7Database } from '../helpers/function7Postgres.ts';
import { function7Http } from '../helpers/function7Http.ts';
import { historyFixtureCompletion, seedFunction7History } from '../helpers/function7HistoryFixtures.ts';

const history = '/participation/me';
const semesters = '/training-scores/me/semesters';
const student = { actor: 'f7-s1' };

test('UC-23 scopes every read, filters activity semesters, and pages by completion then registration ID', { skip: !databaseUrl }, async () => {
	const db = await disposableFunction7Database(databaseUrl!);
	const http = await function7Http(db.pool);
	try {
		const ids = await seedFunction7History(db.pool);
		await http.call('GET', history, 401, { actor: null });
		await http.call('GET', history, 403);
		await http.call('GET', semesters, 403);
		await http.call('GET', `${history}/${ids['F7-FOREIGN']}`, 404, student);
		await http.call('GET', `${history}/${ids['F7-ONGOING']}`, 404, student);
		await http.call('GET', `${history}?studentId=f7-s2`, 400, student);
		await http.call('GET', `${history}?semesterId=2147483648`, 400, student);
		const foreignOwner = await http.call('GET', `${history}/${ids['F7-FOREIGN']}`, 200, { actor: 'f7-s2' });
		assert.equal(foreignOwner.body.data.outcome, 'verified');
		const bySemester = await http.call('GET', `${history}?semesterId=2&activityId=F7-PENDING`, 200, student);
		assert.equal(bySemester.headers.get('Cache-Control'), 'no-store');
		assert.deepEqual(bySemester.body.data.items.map((item: { activity: unknown }) => item.activity), [{
			activityId: 'F7-PENDING', title: 'PENDING', completedAt: historyFixtureCompletion.toISOString(), scoringSemesterId: '2',
		}]);
		await db.pool.query(`UPDATE "Activity" SET title='Sinh hoạt học thuật' WHERE activity_id='F7-PENDING'`);
		const keyword = await http.call('GET', `${history}?q=sinh%20hoat&semesterIds=1,2`, 200, student);
		assert.equal(keyword.body.data.items.length, 1);
		assert.equal(keyword.body.data.items[0].activity.activityId, 'F7-PENDING');
		assert.ok(keyword.body.data.items[0].scheduleTimes.length > 0);
		await http.call('GET', `${history}?q=FOREIGN`, 200, student).then(result => assert.equal(result.body.data.items.length,0));
		await http.call('GET', `${history}?semesterId=1&semesterIds=2`,400,student);
		const first = (await http.call('GET', `${history}?limit=2`, 200, student)).body.data;
		const second = (await http.call('GET', `${history}?limit=2&page=2`, 200, student)).body.data;
		assert.deepEqual(first.items.map((row: { registrationId: string }) => row.registrationId), [ids['F7-VERIFIED'], ids['F7-UNSUPPORTED']]);
		assert.deepEqual(second.items.map((row: { registrationId: string }) => row.registrationId), [ids['F7-PENDING'], ids['F7-MISSING']]);
		assert.equal(second.pagination.totalItems, 7);
		const empty = (await http.call('GET', `${history}?page=99`, 200, student)).body.data;
		assert.deepEqual(empty.items, []);
		assert.equal(empty.pagination.totalItems, 7);

		const terms = await http.call('GET', `${semesters}?academicYear=2026-2027`, 200, student);
		assert.deepEqual(terms.body.data.items.map((term: { semesterId: string }) => term.semesterId), ['2','1']);
		assert.deepEqual((await http.call('GET', `${semesters}?academicYear=2025-2026`, 200, student)).body.data.items, []);
		await db.pool.query(`DELETE FROM "UserPermission" WHERE user_id='f7-s1' AND permission_id IN
			(SELECT permission_id FROM "Permission" WHERE code='participation.read_own')`);
		await http.call('GET', semesters, 200, student);
		await http.call('GET', history, 403, student);
		await http.call('GET', history, 200, { actor: 'f7-s2' });
		await db.pool.query(`DELETE FROM "UserPermission" WHERE user_id='f7-s1' AND permission_id IN
			(SELECT permission_id FROM "Permission" WHERE code='score.read_own')`);
		await http.call('GET', semesters, 403, student);
		await http.call('GET', semesters, 200, { actor: 'f7-s2' });
	} finally {
		await http.close();
		await db.close();
	}
});

test('UC-23 resolves lifecycle and records only reliable missing participation once', { skip: !databaseUrl }, async () => {
	const db = await disposableFunction7Database(databaseUrl!);
	let now = new Date(historyFixtureCompletion.getTime() + 120 * 3600000);
	const http = await function7Http(db.pool, () => now);
	try {
		const ids = await seedFunction7History(db.pool);
		const detail = async (name: string) => (await http.call('GET', `${history}/${ids[`F7-${name}`]}`, 200, student)).body.data;
		assert.equal((await detail('PENDING')).outcome, 'pending_verification');
		assert.equal((await detail('PENDING')).integrityIssue, null);
		now = new Date(now.getTime() + 1);
		assert.equal((await detail('PENDING')).outcome, 'overdue');
		assert.equal((await detail('VERIFIED')).outcome, 'verified');
		assert.equal((await detail('VERIFIED')).corrected, false);
		const corrected = await detail('CORRECTED');
		assert.equal(corrected.outcome, 'not_eligible');
		assert.equal(corrected.corrected, true);
		assert.equal(corrected.verifiedAt, null);
		assert.equal(corrected.attendance.countedSessions, 0);
		assert.equal((await detail('LEGACY')).dependencyCode, 'COMPLETION_ANCHOR_UNAVAILABLE');
		const unsupported = await detail('UNSUPPORTED');
		assert.equal(unsupported.outcome, null);
		assert.equal(unsupported.integrityIssue, null);
		assert.equal(unsupported.attendance.countedSessions, null);
		assert.equal(unsupported.dependencyCode, 'ATTENDANCE_EVIDENCE_UNAVAILABLE');

		const snapshot = async () => (await db.pool.query(`SELECT
			(SELECT jsonb_agg(a ORDER BY a.schedule_id, a.registration_id) FROM "Attendance" a) AS attendance,
			(SELECT jsonb_agg(p ORDER BY p.participation_id) FROM "Participation" p) AS participation,
			(SELECT count(*) FROM "TrainingScore") AS scores`)).rows[0];
		const before = await snapshot();
		assert.equal((await db.pool.query(`SELECT 1 FROM "AuditLog" WHERE entity_type='IntegrityFinding'`)).rowCount, 0);
		const [missing, duplicate] = await Promise.all([detail('MISSING'), detail('MISSING')]);
		assert.deepEqual(missing, duplicate);
		assert.equal(missing.outcome, null);
		assert.equal(missing.verifiedAt, null);
		assert.equal(missing.integrityIssue, 'MISSING_VERIFIED_PARTICIPATION');
		const findings = (await db.pool.query(`SELECT entity_id, after_values FROM "AuditLog" WHERE entity_type='IntegrityFinding'`)).rows;
		assert.equal(findings.length, 1);
		assert.match(findings[0].entity_id, /^[A-Za-z0-9_-]{43}$/);
		assert.equal(findings[0].after_values.kind, 'MISSING_VERIFIED_PARTICIPATION');
		assert.equal(findings[0].after_values.evidenceRefs.length, 1);
		assert.ok(!JSON.stringify(missing).includes(findings[0].entity_id));
		assert.deepEqual(await snapshot(), before);
	} finally {
		await http.close();
		await db.close();
	}
});
