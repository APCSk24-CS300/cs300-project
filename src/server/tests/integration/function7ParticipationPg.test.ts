import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { Pool } from 'pg';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { ParticipationVerificationService } from '../../src/services/ParticipationVerificationService.ts';
import { function7Http } from '../helpers/function7Http.ts';
import { applyConfirmationReplayMigration, databaseUrl, disposableFunction7Database } from '../helpers/function7Postgres.ts';
import { fixtureAppealAward, historicalPolicy, laterPolicy, seedConfirmationFixture } from '../helpers/function7C2bFixture.ts';

const path = '/manager/attendance-result/activities/F7-ACT';
const student = (id: number) => ({ actor: `f7-s${id}` });
type Http = Awaited<ReturnType<typeof function7Http>>;

async function setup(t: { after: (fn: () => Promise<unknown>) => void }, late = false) {
	const db = await disposableFunction7Database(databaseUrl!);
	t.after(() => db.close());
	await seedConfirmationFixture(db.pool, late);
	let policy = [historicalPolicy, laterPolicy];
	const verification = new ParticipationVerificationService(db.pool, async () => policy);
	const http = await function7Http(db.pool, undefined, undefined, verification);
	t.after(() => http.close());
	const propose = (page = 1) => http.call('GET', `${path}/proposal?page=${page}&limit=1`, 200);
	const confirm = (etag?: string, status = 200, actor = 'f7-manager', data: unknown = { confirmed: true }) =>
		http.call('POST', `${path}/versions`, status, { etag, actor, data });
	return { db, http, propose, confirm, setPolicy: (bindings: typeof policy) => { policy = bindings; } };
}

async function save(http: Http, session: number, ids: string[], operation = 'create') {
	const draft = await http.call('POST', `${path}/sessions/${session}/previews`, 201, { data: { operation, registrationIds: ids } });
	return http.call('POST', `/manager/attendance-result/previews/${draft.body.data.previewId}/confirm`, 200,
		{ etag: draft.etag, data: { confirmed: true, acknowledgeDestructive: true, reason: 'Isolated acceptance' } });
}

async function databaseState(pool: Pool) {
	return (await pool.query(`SELECT
		ARRAY(SELECT to_jsonb(t) FROM "ParticipationListVersion" t ORDER BY version) versions,
		ARRAY(SELECT to_jsonb(t) FROM "Participation" t ORDER BY participation_id) participation,
		ARRAY(SELECT to_jsonb(t) FROM "TrainingScore" t ORDER BY score_id) scores,
		ARRAY(SELECT to_jsonb(t) FROM "ActivityScoreAwardClaim" t ORDER BY student_id) claims,
		ARRAY(SELECT to_jsonb(t) FROM "ParticipationConfirmationReplay" t ORDER BY review_token) receipts,
		ARRAY(SELECT to_jsonb(t) FROM "AuditLog" t ORDER BY audit_id) audit,
		ARRAY(SELECT to_jsonb(t) FROM "AttendanceList" t ORDER BY schedule_id) lists,
		ARRAY(SELECT to_jsonb(t) FROM "AttendanceListMember" t ORDER BY schedule_id,registration_id) members,
		ARRAY(SELECT to_jsonb(t) FROM "ScoreChange" t ORDER BY change_id) changes,
		ARRAY(SELECT to_jsonb(t) FROM "ScoreAdjustment" t ORDER BY adjustment_id) adjustments`)).rows[0];
}

async function adjust(pool: Pool, registrationId: string, consistent = true) {
	await pool.query(`WITH score AS (
		SELECT t.score_id FROM "TrainingScore" t JOIN "Participation" p USING (participation_id) WHERE p.registration_id=$1
	), changed AS (
		INSERT INTO "ScoreChange" (score_id,old_points,new_points,changed_by_user_id,reason)
		SELECT score_id,12.75,13.75,'f7-manager','Isolated approved adjustment' FROM score RETURNING score_id,change_id
	) INSERT INTO "ScoreAdjustment" (score_id,change_id,delta,approved_by_user_id,reason)
		SELECT score_id,change_id,1,'f7-manager','Isolated approval' FROM changed`, [registrationId]);
	if (consistent) await pool.query(`UPDATE "TrainingScore" t SET points_awarded=13.75 FROM "Participation" p
		WHERE t.participation_id=p.participation_id AND p.registration_id=$1`, [registrationId]);
}

test('publishes immutable versions, replays exact reviews and reconciles credits and official readers', { skip: !databaseUrl }, async t => {
	const { db, http, propose, confirm } = await setup(t, true);
	const originalAppeal = await fixtureAppealAward(db.pool, '2');
	assert.equal(originalAppeal.kind, 'claimed');
	await adjust(db.pool, '2');
	await db.pool.query(`WITH approved AS (
		INSERT INTO "Appeal" (submitted_by_user_id,type,description,status,reviewed_by_user_id,response,reviewed_at)
		VALUES ('f7-s1','recognition','External fixture','approved','f7-manager','Approved',now()) RETURNING appeal_id
	), recognized AS (
		INSERT INTO "Recognition" (appeal_id,student_user_id,title,occurred_at,semester_id,criterion_id,policy_version_id,verified_by_user_id)
		SELECT appeal_id,'f7-s1','External fixture',now(),2,1,2,'f7-manager' FROM approved RETURNING recognition_id
	) INSERT INTO "TrainingScore" (recognition_id,policy_version_id,criterion_id,semester_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
		SELECT recognition_id,2,1,2,7,7,7,'f7-manager' FROM recognized`);
	await save(http, 1, ['1', '2']);
	const missingList = await propose();
	assert.ok(missingList.body.data.blockers.includes('INCOMPLETE_ATTENDANCE'));
	assert.equal((await confirm(missingList.etag, 409)).body.code, 'ATTENDANCE_EVIDENCE_UNAVAILABLE');
	await save(http, 2, []);
	const offPage = await propose();
	await save(http, 1, ['1', '3'], 'replace');
	const swapped = await propose();
	assert.equal(swapped.body.data.participantCount, offPage.body.data.participantCount);
	assert.deepEqual(swapped.body.data.items, offPage.body.data.items);
	assert.notEqual(swapped.etag, offPage.etag);
	assert.equal((await confirm(offPage.etag, 412)).body.code, 'PRECONDITION_FAILED');
	await save(http, 1, ['1', '2'], 'replace');
	const first = await propose();
	assert.equal(first.body.data.canConfirm, true);
	assert.equal(first.etag, (await propose(2)).etag);
	assert.equal((await confirm(undefined, 428)).body.code, 'PRECONDITION_REQUIRED');
	await confirm(first.etag, 422, 'f7-manager', { confirmed: false });
	await confirm(first.etag, 400, 'f7-manager', { confirmed: true, points: 90 });
	const [initial, duplicate] = await Promise.all([confirm(first.etag), confirm(first.etag)]);
	const v1 = initial.body.data;
	assert.deepEqual(duplicate.body.data, v1);
	assert.equal(v1.summary.version, 1);
	assert.equal(v1.summary.initialLate, true);
	assert.equal(v1.awardedCredits, 1);
	assert.equal(v1.retainedIndependentCredits, 1);
	await confirm(first.etag, 404, 'f7-other');
	await confirm(first.etag, 403, 'f7-s1');
	await db.pool.query(`INSERT INTO "ActivityManage" (activity_id,user_id) VALUES ('F7-ACT','f7-other')`);
	await confirm(first.etag, 412, 'f7-other');
	const committed = await databaseState(db.pool);
	assert.equal(committed.versions.length, 1);
	assert.equal(committed.claims.length, 2);
	assert.equal(committed.scores.length, 3);
	const internal = committed.scores.filter((row: { participation_id: number | null }) => row.participation_id !== null);
	assert.ok(internal.every((row: { policy_version_id: number; semester_id: number }) => row.policy_version_id === 1 && row.semester_id === 1));
	assert.equal(internal.find((row: { score_id: number }) => row.score_id !== Number(originalAppeal.scoreId)).points_awarded, 12.75);
	const historical = await http.call('GET', path + '/versions/1', 200);
	const noOp = await propose();
	assert.equal(noOp.body.data.activity.resultState, 'verified');
	assert.equal((await http.call('GET', path, 200)).body.data.activity.resultState, 'verified');
	const unchanged = (await confirm(noOp.etag)).body.data;
	assert.equal(unchanged.summary.version, 1);
	assert.equal(unchanged.awardedCredits, 0);
	assert.equal(unchanged.unchangedParticipants, 2);
	const afterNoOp = await databaseState(db.pool);
	assert.deepEqual({ ...afterNoOp, receipts: committed.receipts }, committed);
	const officialStudent = (await http.call('GET', '/participation/me/1', 200, student(1))).body.data;
	await db.pool.query(`UPDATE "Registration" SET status='cancelled' WHERE registration_id=1`);
	assert.equal((await propose()).body.data.activity.resultState, 'pending_reconfirmation');
	assert.deepEqual((await http.call('GET', '/participation/me/1', 200, student(1))).body.data, officialStudent);
	await db.pool.query(`UPDATE "Registration" SET status='confirmed' WHERE registration_id=1`);
	await save(http, 1, ['2', '3'], 'replace');
	assert.equal((await propose()).body.data.activity.resultState, 'pending_reconfirmation');
	assert.deepEqual((await http.call('GET', '/participation/me/1', 200, student(1))).body.data, officialStudent);
	assert.deepEqual((await databaseState(db.pool)).scores, committed.scores);
	const second = await propose();
	const [olderReceipt, publication] = await Promise.all([confirm(first.etag), confirm(second.etag)]);
	assert.deepEqual(olderReceipt.body.data, v1);
	const v2 = publication.body.data;
	assert.equal(v2.summary.version, 2);
	assert.equal(v2.previousVersion, 1);
	assert.equal(v2.summary.initialLate, null);
	assert.deepEqual([v2.addedParticipants, v2.removedParticipants, v2.unchangedParticipants, v2.excludedDependentCredits], [1, 1, 1, 1]);
	assert.deepEqual((await confirm(noOp.etag)).body.data, unchanged);
	const removed = (await http.call('GET', '/participation/me/1', 200, student(1))).body.data;
	assert.equal(removed.outcome, 'not_eligible');
	assert.equal(removed.corrected, true);
	await save(http, 1, ['1', '3'], 'replace');
	const requalify = await propose();
	const [requalifiedReceipt, competingAppeal] = await Promise.all([confirm(requalify.etag), fixtureAppealAward(db.pool, '1')]);
	const v3 = requalifiedReceipt.body.data;
	assert.equal(competingAppeal.kind, 'claimed');
	assert.equal(competingAppeal.origin, 'participation');
	assert.equal(v3.reactivatedCredits, 1);
	assert.equal(v3.retainedIndependentCredits, 1);
	const requalified = await databaseState(db.pool);
	assert.deepEqual(requalified.claims.find((row: { student_id: string }) => row.student_id === 'f7-s1'),
		committed.claims.find((row: { student_id: string }) => row.student_id === 'f7-s1'));
	assert.equal(requalified.participation.find((r: { registration_id: number }) => r.registration_id === 1).invalidated_at, null);
	assert.ok(requalified.participation.find((r: { registration_id: number }) => r.registration_id === 2).invalidated_at);
	assert.deepEqual(requalified.scores.find((r: { score_id: number }) => r.score_id === Number(originalAppeal.scoreId)),
		committed.scores.find((r: { score_id: number }) => r.score_id === Number(originalAppeal.scoreId)));
	assert.deepEqual(requalified.adjustments, committed.adjustments);
	assert.deepEqual(requalified.scores.find((row: { recognition_id: number | null }) => row.recognition_id !== null),
		committed.scores.find((row: { recognition_id: number | null }) => row.recognition_id !== null));
	await save(http, 2, ['1'], 'replace');
	const v4 = (await confirm((await propose()).etag)).body.data;
	assert.equal(v4.summary.version, 4);
	assert.equal(v4.unchangedParticipants, 2);
	assert.equal(v4.awardedCredits, 0);
	await adjust(db.pool, '1', false);
	const inconsistent = await propose();
	assert.ok(inconsistent.body.data.blockers.includes('DATA_INTEGRITY_VIOLATION'));
	await confirm(inconsistent.etag, 409);
	await db.pool.query(`UPDATE "TrainingScore" SET points_awarded=13.75 WHERE score_id=$1`, [competingAppeal.scoreId]);
	await save(http, 1, ['3'], 'replace');
	await save(http, 2, [], 'replace');
	const adjustmentHold = await propose();
	assert.ok(adjustmentHold.body.data.blockers.includes('DATA_INTEGRITY_VIOLATION'));
	const beforeHold = await databaseState(db.pool);
	await confirm(adjustmentHold.etag, 409);
	assert.deepEqual(await databaseState(db.pool), beforeHold);
	const saved = await http.call('GET', path + '/sessions/2', 200);
	await http.call('POST', path + '/sessions/2/delete-list', 200,
		{ etag: saved.etag, data: { confirmed: true, reason: 'Isolated deletion' } });
	const deleted = await propose();
	assert.equal(deleted.body.data.activity.latestVersion, 4);
	assert.equal(deleted.body.data.activity.resultState, 'pending_reconfirmation');
	await confirm(deleted.etag, 409);
	assert.deepEqual((await http.call('GET', path + '/versions/1', 200)).body.data, historical.body.data);
	const events = (await http.call('GET', path + '/history?limit=100', 200)).body.data.items;
	assert.equal(events.filter((event: { change: { version?: number } }) => event.change.version).length, 4);
	assert.equal(events.find((event: { auditId: string }) => event.auditId === v4.auditId).occurredAt, v4.summary.confirmedAt);
	await assert.rejects(db.pool.query(`UPDATE "ParticipationListVersion" SET activity_title='Modified'`), { code: '23514' });
	await assert.rejects(db.pool.query(`DELETE FROM "ParticipationConfirmationReplay"`), { code: '23514' });
	await applyConfirmationReplayMigration(db.pool);
	assert.equal((await db.pool.query(`SELECT 1 FROM schema_migrations WHERE name='015_function7_participation_replays'`)).rowCount, 1);
});

test('empty version is valid, but missing evidence and an unmounted production composition fail closed', { skip: !databaseUrl }, async t => {
	const { db, http, propose, confirm, setPolicy } = await setup(t);
	await save(http, 1, []);
	await save(http, 2, []);
	const ready = await propose();
	setPolicy([laterPolicy]);
	const noPolicy = await propose();
	assert.equal(noPolicy.body.data.canConfirm, false);
	await confirm(ready.etag, 412);
	assert.equal((await confirm(noPolicy.etag, 409)).body.code, 'SCORING_CONFIGURATION_REQUIRED');
	setPolicy([historicalPolicy]);
	await db.pool.query(`DELETE FROM "RegistrationSession" WHERE registration_id=3`);
	const noLink = await propose();
	assert.ok(noLink.body.data.blockers.includes('REGISTRATION_EVIDENCE_UNAVAILABLE'));
	await confirm(noLink.etag, 409);
	await db.pool.query(`INSERT INTO "RegistrationSession" VALUES (3,'F7-ACT',1);
		INSERT INTO "Participation" (registration_id,verified_by_user_id) VALUES (1,'f7-manager')`);
	const legacy = await propose();
	assert.ok(legacy.body.data.blockers.includes('DATA_INTEGRITY_VIOLATION'));
	const before = await databaseState(db.pool);
	await confirm(legacy.etag, 409);
	assert.deepEqual(await databaseState(db.pool), before);
	// This isolated cleanup removes the deliberately injected legacy test row.
	await db.pool.query(`DELETE FROM "Participation" WHERE registration_id=1`);
	const regular = await function7Http(db.pool);
	t.after(() => regular.close());
	const blocked = await regular.call('GET', path + '/proposal', 200);
	assert.equal(blocked.body.data.canConfirm, false);
	await regular.call('POST', path + '/versions', 405, { etag: blocked.etag, data: { confirmed: true } });
	const empty = (await confirm((await propose()).etag)).body.data;
	assert.equal(empty.summary.participantCount, 0);
	assert.equal(empty.summary.initialLate, false);
	assert.deepEqual((await http.call('GET', path + '/versions/1', 200)).body.data.items, []);
	assert.deepEqual((await databaseState(db.pool)).scores, []);
});

test('faults after participation, score, audit, version and receipt writes roll back all official changes', { skip: !databaseUrl }, async t => {
	const { db, http, propose, confirm } = await setup(t);
	await save(http, 1, ['1']);
	await save(http, 2, []);
	const input = await propose();
	const baseline = await databaseState(db.pool);
	await db.pool.query(`CREATE FUNCTION c2b_fault() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'deterministic transaction fault'; END; $$`);
	for (const table of ['Participation', 'TrainingScore', 'AuditLog', 'ParticipationListVersion', 'ParticipationConfirmationReplay']) {
		await db.pool.query(`CREATE TRIGGER c2b_fault AFTER INSERT ON "${table}" FOR EACH ROW EXECUTE FUNCTION c2b_fault()`);
		await confirm(input.etag, 503);
		assert.deepEqual(await databaseState(db.pool), baseline, table);
		await db.pool.query(`DROP TRIGGER c2b_fault ON "${table}"`);
	}
	await db.pool.query(`CREATE FUNCTION c2b_visibility() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN PERFORM pg_advisory_xact_lock(21515); RETURN NEW; END; $$;
		CREATE TRIGGER c2b_visibility AFTER INSERT ON "ParticipationListVersion" FOR EACH ROW EXECUTE FUNCTION c2b_visibility()`);
	const publication = await withTransaction(db.pool, async observer => {
		await observer.query('SELECT pg_advisory_xact_lock(21515)');
		const pending = confirm(input.etag);
		await waitForDatabaseBlock(db.pool, 1, '%INSERT INTO "ParticipationListVersion"%');
		assert.deepEqual(await databaseState(db.pool), baseline);
		return { pending };
	});
	await publication.pending;
	await db.pool.query(`DROP TRIGGER c2b_visibility ON "ParticipationListVersion"`);
	await save(http, 1, ['2'], 'replace');
	const pending = await databaseState(db.pool);
	const recheck = await propose();
	await db.pool.query(`CREATE TRIGGER c2b_fault AFTER INSERT ON "ParticipationConfirmationReplay" FOR EACH ROW EXECUTE FUNCTION c2b_fault()`);
	await confirm(recheck.etag, 503);
	assert.deepEqual(await databaseState(db.pool), pending);
	await db.pool.query(`DROP TRIGGER c2b_fault ON "ParticipationConfirmationReplay"`);
	assert.equal((await confirm(recheck.etag)).body.data.summary.version, 2);
});

async function waitForDatabaseBlock(pool: Pool, number = 1, query = '%SELECT organization_id::text%') {
	for (let attempt = 0; attempt < 100; attempt++) {
		const result = await pool.query<{ blocked: boolean }>(`SELECT (SELECT count(*) FROM pg_stat_activity
			WHERE datname=current_database() AND cardinality(pg_blocking_pids(pid)) > 0
			AND query LIKE $2) >= $1 AS blocked`, [number, query]);
		if (result.rows[0].blocked) return;
		await setTimeout(10);
	}
	assert.fail('Confirmation did not wait on the database lock');
}

test('waiting confirmation revalidates committed attendance, policy and competing Appeal award evidence', { skip: !databaseUrl }, async t => {
	const { db, http, propose, confirm } = await setup(t);
	await save(http, 1, ['1']);
	await save(http, 2, []);
	let reviewed = await propose();
	const draft = await http.call('POST', path + '/sessions/1/previews', 201, { data: { operation: 'replace', registrationIds: ['1', '2'] } });
	const outcomes = await withTransaction(db.pool, async client => {
		await client.query(`SELECT FROM "Activity" WHERE activity_id='F7-ACT' FOR UPDATE`);
		const attendance = http.call('POST', `/manager/attendance-result/previews/${draft.body.data.previewId}/confirm`, 200,
			{ etag: draft.etag, data: { confirmed: true, acknowledgeDestructive: true, reason: 'Isolated race' } });
		await waitForDatabaseBlock(db.pool);
		const pending = confirm(reviewed.etag, 412);
		await waitForDatabaseBlock(db.pool, 2);
		return { pending, attendance };
	});
	await Promise.all([outcomes.pending, outcomes.attendance]);
	assert.equal((await databaseState(db.pool)).versions.length, 0);
	reviewed = await propose();
	const staged = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	const appeal = fixtureAppealAward(db.pool, '1', async () => { staged.resolve(); await release.promise; });
	await staged.promise;
	const stale = confirm(reviewed.etag, 412);
	try { await waitForDatabaseBlock(db.pool); }
	finally { release.resolve(); }
	const [winningAppeal] = await Promise.all([appeal, stale]);
	assert.equal(winningAppeal.kind, 'claimed');
	const result = (await confirm((await propose()).etag)).body.data;
	assert.equal(result.awardedCredits, 1);
	assert.equal(result.retainedIndependentCredits, 1);
	assert.equal((await databaseState(db.pool)).claims.length, 2);
	const beforePolicy = await propose();
	const policyRace = await withTransaction(db.pool, async client => {
		await client.query(`UPDATE "ScoringPolicyVersion" SET version=version+1 WHERE policy_version_id=1`);
		const pending = confirm(beforePolicy.etag, 412);
		await waitForDatabaseBlock(db.pool, 1, '%FOR SHARE OF s, v%');
		return { pending };
	});
	await policyRace.pending;
	await adjust(db.pool, '1');
	const beforeAdjustment = await propose();
	assert.equal(beforeAdjustment.body.data.canConfirm, true);
	const adjustmentRace = await withTransaction(db.pool, async client => {
		await client.query(`UPDATE "ScoreAdjustment" SET delta=2`);
		const pending = confirm(beforeAdjustment.etag, 412);
		await waitForDatabaseBlock(db.pool, 1, '%FOR SHARE OF sa%');
		return { pending };
	});
	await adjustmentRace.pending;
	const blocked = await propose();
	assert.ok(blocked.body.data.blockers.includes('DATA_INTEGRITY_VIOLATION'));
	await confirm(blocked.etag, 409);
});
