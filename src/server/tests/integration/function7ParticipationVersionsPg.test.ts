import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withTransaction, writeAudit } from '../../src/repositories/AdminAudit.ts';
import { attendanceSessionCards } from '../../src/repositories/AttendanceListRepository.ts';
import { readParticipationListVersion, type VersionSnapshot } from '../../src/repositories/ParticipationListVersionRepository.ts';
import { savedParticipationEvidence } from '../../src/repositories/ParticipationReviewRepository.ts';
import { evaluateSavedParticipation, participationEvidenceKey } from '../../src/services/ParticipationProposal.ts';
import { fingerprint } from '../../src/services/Function7PreviewService.ts';
import { applyParticipationVersionMigration, databaseUrl, disposableFunction7Database } from '../helpers/function7Postgres.ts';
import { function7Http } from '../helpers/function7Http.ts';

const base = '/manager/attendance-result/activities/F7-ACT';
const completedAt = '2026-11-01T12:00:00Z';
const confirmedAt = '2026-11-06T12:00:00Z';

test('replayed version migration preserves legacy rows and immutable history independently of live attendance', { skip: !databaseUrl }, async t => {
	const db = await disposableFunction7Database(databaseUrl!, true, false);
	t.after(() => db.close());
	await db.pool.query(`
		UPDATE "Activity" SET status='completed', scoring_semester_id=1 WHERE activity_id='F7-ACT';
		INSERT INTO "Attendance" (activity_id,schedule_id,registration_id,status,recorded_by_user_id)
			VALUES ('F7-ACT',1,1,'attended','f7-manager');
		INSERT INTO "Participation" (registration_id,verified_by_user_id) VALUES (1,'f7-manager');
		INSERT INTO "ScoreCriterion" (code,name) VALUES ('F7-C1','Historical fixture');
		INSERT INTO "ScoringPolicyVersion" (criterion_id,semester_id,activation_at,weight,min_points,max_points,semester_cap)
			VALUES (1,1,'2026-09-01',1,0,20,100);
		INSERT INTO "ActivityScore" VALUES ('F7-ACT',1,3);
		INSERT INTO "TrainingScore" (participation_id,criterion_id,semester_id,policy_version_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
			VALUES (1,1,1,1,3,3,3,'f7-manager');
		INSERT INTO "AttendanceList" (schedule_id,activity_id,is_saved,revision) VALUES (1,'F7-ACT',true,1),(2,'F7-ACT',true,1);
		INSERT INTO "AttendanceListMember" (schedule_id,activity_id,registration_id,student_id) VALUES (1,'F7-ACT',1,'f7-s1');
	`);
	const legacy = async () => (await db.pool.query(`SELECT (SELECT jsonb_agg(a) FROM "Attendance" a) AS attendance,
		(SELECT jsonb_agg(p) FROM "Participation" p) AS participation, (SELECT jsonb_agg(s) FROM "TrainingScore" s) AS credit`)).rows[0];
	const baseline = await legacy();
	await applyParticipationVersionMigration(db.pool);
	await applyParticipationVersionMigration(db.pool);
	assert.deepEqual(await legacy(), baseline);
	assert.equal((await db.pool.query(`SELECT count(*)::int AS n FROM schema_migrations WHERE name='013_function7_participation_versions'`)).rows[0].n, 1);
	await withTransaction(db.pool, client => writeAudit(client, { actorUserId: 'f7-manager', entityType: 'Activity', entityId: 'F7-ACT',
		action: 'activity.transition', before: { status: 'ongoing' }, after: { status: 'completed', completedAt } }));

	const http = await function7Http(db.pool, () => new Date('2026-11-10T00:00:00Z'));
	t.after(() => http.close());
	const propose = () => http.call('GET', base + '/proposal', 200);
	const student = async (id: number) => (await http.call('GET', `/participation/me/${id}`, 200, { actor: `f7-s${id}` })).body.data;
	const snapshot = () => withTransaction(db.pool, async client => {
		const evidence = await savedParticipationEvidence(client, 'F7-ACT');
		const evaluation = evaluateSavedParticipation(evidence);
		assert.equal(evaluation.hasProposal, true);
		const cards = await attendanceSessionCards(client, 'F7-ACT');
		return { schemaVersion: 1, evidence, sessions: cards.map(card => ({ sessionId: card.sessionId,
			startsAt: card.startsAt.toISOString(), endsAt: card.endsAt.toISOString(), location: card.location,
			registeredCount: card.registeredCount!, attendedCount: card.attendedCount! })),
		participants: evaluation.evaluated.filter(row => row.eligible).map(({ eligible: _eligible, ...row }) => row) } satisfies VersionSnapshot;
	});
	// The SQL insertion is a test fixture. There is no application insert or confirmation path in C1.
	const insert = (version: number, data: VersionSnapshot, token = fingerprint(['test', version]), auditActivity = 'F7-ACT') =>
		withTransaction(db.pool, async client => {
			const audit = await writeAudit(client, { actorUserId: 'f7-manager', entityType: 'ParticipationListVersion',
				entityId: auditActivity, action: 'participation.list.confirm', after: { version } }, true);
			await client.query(`INSERT INTO "ParticipationListVersion" (activity_id,version,confirmed_at,confirmed_by_user_id,
				confirmed_by_name,initial_late,evidence_key,review_token,audit_id,activity_title,completed_at,
				scoring_semester_id,minimum_attended_sessions,snapshot)
				VALUES ('F7-ACT',$1,$2,'f7-manager','Scoped manager',$3,$4,$5,$6,'Attendance fixture',$7,1,1,$8)`,
			[version, confirmedAt, version === 1 ? false : null, participationEvidenceKey(data.evidence), token, audit, completedAt, data]);
		});

	const beforeVersion = await propose();
	assert.equal(beforeVersion.body.data.activity.initialOverdue, true);
	assert.equal(beforeVersion.body.data.activity.resultState, 'pending_verification');
	assert.equal((await student(1)).outcome, 'verified');
	const provisional = await student(2);
	assert.equal(provisional.outcome, 'overdue');
	assert.equal(provisional.attendance.countedSessions, null);
	assert.deepEqual((await http.call('GET', base + '/versions', 200)).body.data.items, []);
	const first = await snapshot();
	await assert.rejects(insert(2, first), { code: '23503' });
	await assert.rejects(insert(1, first, fingerprint('bad audit'), 'OTHER'), { code: '23514' });
	await assert.rejects(insert(1, { ...first, participants: [...first.participants, ...first.participants] }), { code: '23514' });
	await assert.rejects(insert(1, { ...first, participants: [] }), { code: '23514' });
	const firstToken = beforeVersion.etag!.slice(1, -1);
	await insert(1, first, firstToken);
	await assert.rejects(insert(1, first), { code: '23505' });
	await assert.rejects(insert(2, first, firstToken), { code: '23505' });
	await assert.rejects(db.pool.query(`UPDATE "ParticipationListVersion" SET confirmed_by_name='Changed'`), { code: '23514' });
	await assert.rejects(db.pool.query(`DELETE FROM "ParticipationListVersion"`), { code: '23514' });
	await assert.rejects(db.pool.query(`TRUNCATE "ParticipationListVersion"`), { code: '23514' });
	const afterVersion = await propose();
	assert.notEqual(afterVersion.etag, beforeVersion.etag);
	assert.equal(afterVersion.body.data.activity.latestVersion, 1);
	assert.equal(afterVersion.body.data.activity.resultState, 'verified');
	assert.equal(afterVersion.body.data.activity.initialOverdue, false);
	assert.equal(afterVersion.body.data.unchangedCount, 1);
	const officialStudent = await student(1);
	assert.equal(officialStudent.outcome, 'verified');
	assert.equal(officialStudent.attendance.countedSessions, 1);
	assert.equal((await student(2)).outcome, 'not_eligible');
	await http.call('GET', base + '/versions', 404, { actor: 'f7-other' });
	await http.call('GET', base + '/versions/2', 404);
	const original = (await http.call('GET', base + '/versions/1', 200)).body.data;
	assert.deepEqual(original.items, first.participants);
	assert.equal((await http.call('GET', '/manager/attendance-result/activities?resultState=verified', 200)).body.data.items[0].activityId, 'F7-ACT');

	const current = await http.call('GET', base + '/sessions/1', 200);
	await http.call('POST', base + '/sessions/1/delete-list', 200,
		{ etag: current.etag, data: { confirmed: true, reason: 'Isolated version test' } });
	const missing = await propose();
	assert.equal(missing.body.data.hasProposal, false);
	assert.equal(missing.body.data.activity.resultState, 'pending_reconfirmation');
	assert.equal(missing.body.data.activity.initialOverdue, false);
	assert.equal(missing.body.data.activity.initialDeadlineAt, '2026-11-06T12:00:00.000Z');
	assert.deepEqual(await student(1), officialStudent);
	assert.deepEqual((await http.call('GET', base + '/versions/1', 200)).body.data, original);
	const edit = await http.call('POST', base + '/sessions/1/previews', 201, { data: { operation: 'create', registrationIds: [] } });
	assert.deepEqual(await student(1), officialStudent);
	await http.call('POST', '/manager/attendance-result/previews/' + edit.body.data.previewId + '/confirm', 200,
		{ etag: edit.etag, data: { confirmed: true } });
	const empty = await snapshot();
	assert.deepEqual(empty.participants, []);
	const removal = await propose();
	assert.equal(removal.body.data.removedCount, 1);
	assert.equal(removal.body.data.participantCount, 0);
	await insert(2, empty, removal.etag!.slice(1, -1));
	const latestStudent = await student(1);
	assert.equal(latestStudent.outcome, 'not_eligible');
	assert.equal(latestStudent.attendance.countedSessions, 0);
	await applyParticipationVersionMigration(db.pool);
	const latest = await withTransaction(db.pool, client => readParticipationListVersion(client, 'F7-ACT'));
	assert.equal(latest?.version, 2);
	assert.equal(latest.participantCount, 0);
	assert.deepEqual(latest.snapshot.participants, []);
	assert.deepEqual((await http.call('GET', base + '/versions', 200)).body.data.items.map((row: { version: number }) => row.version), [2, 1]);
	assert.deepEqual((await http.call('GET', base + '/versions/1', 200)).body.data, original);
	assert.deepEqual((await http.call('GET', base + '/versions/2', 200)).body.data.items, []);
	const officialRows = async () => (await db.pool.query(`SELECT
		ARRAY(SELECT to_jsonb(v) FROM "ParticipationListVersion" v ORDER BY version) AS versions,
		ARRAY(SELECT to_jsonb(a) FROM "AuditLog" a ORDER BY audit_id) AS audit`)).rows[0];
	const beforeReads = await officialRows();
	const versionPage = async (page: number) => (await http.call('GET', `${base}/versions?page=${page}&limit=1`, 200)).body.data;
	const newest = await versionPage(1);
	const historical = await versionPage(2);
	assert.deepEqual(newest.pagination, { page: 1, limit: 1, totalItems: 2, totalPages: 2 });
	assert.equal(newest.items[0].version, 2);
	assert.deepEqual(historical.items, [original.summary]);
	assert.equal(original.summary.confirmedByName, 'Scoped manager');
	assert.equal(original.summary.confirmedAt, new Date(confirmedAt).toISOString());
	const pastPage = (await http.call('GET', base + '/versions/1?page=2&limit=1', 200)).body.data;
	assert.deepEqual(pastPage.items, []);
	assert.equal(pastPage.summary.participantCount, 1);
	assert.equal(pastPage.pagination.totalItems, 1);
	await http.call('GET', base + '/versions/1', 404, { actor: 'f7-other' });
	await http.call('GET', base + '/versions/1', 403, { actor: 'f7-s1' });
	await http.call('POST', base + '/versions', 405, { data: { confirmed: true } });
	assert.deepEqual(await officialRows(), beforeReads);
	assert.notEqual((await propose()).etag, removal.etag);
	assert.deepEqual(await legacy(), baseline);

	await db.pool.query(`INSERT INTO "AttendanceListMember" (schedule_id,activity_id,registration_id,student_id)
		VALUES (1,'F7-ACT',2,'f7-s2')`);
	await insert(3, await snapshot());
	const missingRecord = await student(2);
	assert.equal(missingRecord.outcome, null);
	assert.equal(missingRecord.verifiedAt, null);
	assert.equal(missingRecord.integrityIssue, 'MISSING_VERIFIED_PARTICIPATION');
	assert.equal(missingRecord.attendance.countedSessions, 1);
	assert.deepEqual(await student(2), missingRecord);
	assert.equal((await db.pool.query(`SELECT FROM "AuditLog" WHERE entity_type='IntegrityFinding'`)).rowCount, 1);
	assert.deepEqual(await legacy(), baseline);
});
