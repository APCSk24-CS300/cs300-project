import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { claimActivityAward, lockActivityAward } from '../../src/repositories/ActivityAwardRepository.ts';
import { participationCreditEffect } from '../../src/services/ParticipationCredit.ts';
import type { PublishedActivityPolicy } from '../../src/services/Function7Policy.ts';
import { applyActivityAwardMigration, databaseUrl, disposableFunction7Database } from '../helpers/function7Postgres.ts';
import { function7Http } from '../helpers/function7Http.ts';

const first = { activityId: 'F7-ACT', studentId: 'f7-s1' };
const second = { ...first, studentId: 'f7-s2' };
const historical = { activityId: first.activityId, criterionId: '1', semesterId: '1', policyVersionId: '1',
	fixedPoints: '125.75', criterionMax: '40.00', approvalRef: 'fixture-historical-policy' } satisfies PublishedActivityPolicy;
const newer = { ...historical, semesterId: '2', policyVersionId: '2', fixedPoints: '3.25', approvalRef: 'fixture-newer-policy' };

async function policyRows(db: Pool) {
	await db.query(`
		INSERT INTO "Semester" VALUES (2,'Q22627','2027-01-01','2027-04-30');
		UPDATE "Activity" SET scoring_semester_id=1, second_semester_id=2 WHERE activity_id='F7-ACT';
		INSERT INTO "ScoreCriterion" (code,name) VALUES ('F7-POL','Fixture'),('F7-ALT','Other criterion');
		INSERT INTO "ScoringPolicyVersion" (criterion_id,semester_id,activation_at,activated_at,weight,min_points,max_points,semester_cap)
		VALUES (1,1,'2026-08-31T17:00Z','2026-08-01T00:00Z',2,5,20,40),
			(1,2,'2026-12-31T17:00Z','2026-10-01T00:00Z',1,1,20,40), (2,1,'2026-09-01','2026-08-01',1,0,20,40);
	`);
}

function createScore(registrationId: string, policy = historical) {
	return async (db: PoolClient) => {
		const { rows: [score] } = await db.query<{ id: string }>(`WITH participation AS (
			INSERT INTO "Participation" (registration_id, verified_by_user_id) VALUES ($1,'f7-manager') RETURNING participation_id
		) INSERT INTO "TrainingScore" (participation_id, criterion_id, semester_id, policy_version_id,
			base_points, weighted_points, points_awarded, awarded_by_user_id)
			SELECT participation_id, $2, $3, $4, $5, $5, $5, 'f7-manager' FROM participation RETURNING score_id::text AS id`,
		[registrationId, policy.criterionId, policy.semesterId, policy.policyVersionId, policy.fixedPoints]);
		return score.id;
	};
}

async function bankSnapshot(pool: Pool) {
	return (await pool.query(`SELECT
		ARRAY(SELECT to_jsonb(p) FROM "Participation" p ORDER BY participation_id) AS participation,
		ARRAY(SELECT to_jsonb(t) FROM "TrainingScore" t ORDER BY score_id) AS scores,
		ARRAY(SELECT to_jsonb(c) FROM "ScoreChange" c ORDER BY change_id) AS changes,
		ARRAY(SELECT to_jsonb(d) FROM "ScoreAdjustment" d ORDER BY adjustment_id) AS adjustments,
		ARRAY(SELECT to_jsonb(v) FROM "ParticipationListVersion" v ORDER BY activity_id, version) AS versions`)).rows[0];
}

test('014 applies and replays on populated schemas without adopting or rewriting ambiguous legacy scores', { skip: !databaseUrl }, async t => {
	const db = await disposableFunction7Database(databaseUrl!);
	t.after(() => db.close());
	await policyRows(db.pool);
	const scoreId = await withTransaction(db.pool, createScore('1'));
	await withTransaction(db.pool, createScore('2'));
	await db.pool.query(`INSERT INTO "TrainingScore" (participation_id, criterion_id, semester_id, policy_version_id,
		base_points, weighted_points, points_awarded, awarded_by_user_id) VALUES (1,2,1,3,5,5,5,'f7-manager');
		INSERT INTO "ScoreChange" (score_id,old_points,new_points,changed_by_user_id,reason) VALUES (3,5,6,'f7-manager','Legacy fixture');
		INSERT INTO "ScoreAdjustment" (score_id,change_id,delta,approved_by_user_id,reason) VALUES (3,1,1,'f7-manager','Legacy fixture');`);
	await db.pool.query(`INSERT INTO "Appeal" (submitted_by_user_id, type, description, status, reviewed_by_user_id, response, reviewed_at)
		VALUES ('f7-s2','recognition','External fixture','approved','f7-manager','Approved',now());
		INSERT INTO "RecognitionRequestDetail" (appeal_id,title,occurred_at,is_internal,category,target_semester_id)
			VALUES (1,'External fixture',now(),false,'volunteering',2);
		INSERT INTO "Recognition" (appeal_id,student_user_id,title,occurred_at,semester_id,criterion_id,policy_version_id,verified_by_user_id)
			VALUES (1,'f7-s2','External fixture',now(),2,1,2,'f7-manager');
		INSERT INTO "TrainingScore" (recognition_id,criterion_id,semester_id,policy_version_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
			VALUES (1,1,2,2,7,7,7,'f7-manager');`);
	const before = await bankSnapshot(db.pool);
	await applyActivityAwardMigration(db.pool);
	await applyActivityAwardMigration(db.pool);
	assert.deepEqual(await bankSnapshot(db.pool), before);
	assert.deepEqual((await db.pool.query(`SELECT student_id, state, score_id FROM "ActivityScoreAwardClaim"`)).rows,
		[{ student_id: first.studentId, state: 'quarantined', score_id: null }]);
	assert.equal((await db.pool.query(`SELECT 1 FROM schema_migrations WHERE name='014_function7_activity_award_claims'`)).rowCount, 1);
	const conflict = await withTransaction(db.pool, client => lockActivityAward(client, first));
	assert.deepEqual(conflict, { kind: 'quarantined', scoreIds: [scoreId, '3'] });
	const unresolved = await withTransaction(db.pool, client => claimActivityAward(client, second, historical, { origin: 'participation' },
		async () => assert.fail('An unattributed legacy score must not be adopted or replaced')));
	assert.deepEqual(unresolved, { kind: 'unattributed', scoreIds: ['2'] });
	assert.deepEqual(participationCreditEffect(unresolved, false), { kind: 'blocked', reason: 'unresolved_provenance' });
	assert.deepEqual(await bankSnapshot(db.pool), before);
	// When the same source asserts an internal activity, preserve and withhold it as conflicting evidence.
	await db.pool.query(`UPDATE "Appeal" SET activity_id='F7-ACT' WHERE appeal_id=1`);
	assert.deepEqual(await withTransaction(db.pool, client => lockActivityAward(client, second)),
		{ kind: 'quarantined', scoreIds: ['2', '4'] });
	assert.deepEqual(await bankSnapshot(db.pool), before);
});

test('participation and an internal Appeal serialize on the same identity and requalification retains the score', { skip: !databaseUrl }, async t => {
	const db = await disposableFunction7Database(databaseUrl!);
	t.after(() => db.close());
	await applyActivityAwardMigration(db.pool);
	await applyActivityAwardMigration(db.pool);
	await policyRows(db.pool);
	await db.pool.query(`INSERT INTO "Appeal" (submitted_by_user_id, activity_id, type, issue_type, description, status,
		reviewed_by_user_id, response, reviewed_at) VALUES
		('f7-s1','F7-ACT','score_correction','missing_score','Test approval','approved','f7-manager','Approved',now()),
		('f7-s2','F7-ACT','score_correction','missing_score','Test approval','approved','f7-manager','Approved',now());`);
	const autocommit = await db.pool.connect();
	try {
		await assert.rejects(claimActivityAward(autocommit, first, historical, { origin: 'participation' },
			async () => assert.fail('A claim outside a transaction must not create a score')), /active READ COMMITTED transaction/);
	} finally {
		autocommit.release();
	}
	await assert.rejects(withTransaction(db.pool, client => claimActivityAward(client, second, newer, { origin: 'participation' },
		createScore('2', newer))), { code: '23514' });
	await assert.rejects(withTransaction(db.pool, client => claimActivityAward(client, second, historical,
		{ origin: 'internal_appeal', appealId: '1' }, createScore('2'))), { code: '23514' });
	assert.deepEqual((await bankSnapshot(db.pool)).scores, []);
	const entered = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	const write = withTransaction(db.pool, client => claimActivityAward(client, first, historical, { origin: 'participation' }, async tx => {
		entered.resolve();
		await release.promise;
		return createScore('1')(tx);
	}));
	await entered.promise;
	const backend = Promise.withResolvers<number>();
	const waiting = withTransaction(db.pool, async client => {
		backend.resolve((await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0].pid);
		return claimActivityAward(client, first, historical, { origin: 'internal_appeal', appealId: '1' },
			async () => assert.fail('Concurrent writer is already credited'));
	});
	try {
		const pid = await backend.promise;
		let blocked = false;
		for (let attempt = 0; attempt < 100 && !blocked; attempt++) {
			blocked = (await db.pool.query<{ waiting: boolean }>('SELECT cardinality(pg_blocking_pids($1)) > 0 AS waiting', [pid])).rows[0].waiting;
			if (!blocked) await setTimeout(5);
		}
		assert.equal(blocked, true);
	} finally {
		release.resolve();
	}
	const [winner, replay] = await Promise.all([write, waiting]);
	assert.equal(winner.kind, 'claimed');
	assert.deepEqual(replay, winner);
	assert.deepEqual(await withTransaction(db.pool, client => lockActivityAward(client, first, newer)),
		{ kind: 'quarantined', scoreIds: [winner.scoreId] });
	assert.deepEqual(participationCreditEffect(winner, false), { kind: 'invalidate', scoreId: winner.scoreId });
	await db.pool.query(`UPDATE "Participation" SET invalidated_at=now() WHERE registration_id=1`);
	const retained = await withTransaction(db.pool, client => lockActivityAward(client, first));
	assert.deepEqual(participationCreditEffect(retained, true), { kind: 'reactivate', scoreId: winner.scoreId });
	assert.equal((await bankSnapshot(db.pool)).scores[0].points_awarded, 125.75);

	const appeal = await withTransaction(db.pool, client => claimActivityAward(client, second, historical,
		{ origin: 'internal_appeal', appealId: '2' }, createScore('2')));
	assert.equal(appeal.kind, 'claimed');
	await db.pool.query(`UPDATE "Participation" SET invalidated_at=now() WHERE registration_id=2;
		UPDATE "TrainingScore" SET points_awarded=126.75;
		INSERT INTO "ScoreChange" (score_id,old_points,new_points,changed_by_user_id,reason)
			SELECT score_id,125.75,126.75,'f7-manager','Approved fixture' FROM "TrainingScore";
		INSERT INTO "ScoreAdjustment" (score_id,change_id,delta,approved_by_user_id,reason)
			SELECT score_id,change_id,1,'f7-manager','Approved fixture' FROM "ScoreChange";`);
	const before = await bankSnapshot(db.pool);
	const independent = await withTransaction(db.pool, client => lockActivityAward(client, second));
	assert.deepEqual(participationCreditEffect(independent, false), { kind: 'retain', scoreId: appeal.scoreId });
	const adjusted = await withTransaction(db.pool, client => lockActivityAward(client, first));
	assert.deepEqual(participationCreditEffect(adjusted, true), { kind: 'blocked', reason: 'adjustment_reconciliation_required' });
	await applyActivityAwardMigration(db.pool);
	assert.deepEqual(await bankSnapshot(db.pool), before);
	await assert.rejects(db.pool.query(`DELETE FROM "ActivityScoreAwardClaim"`), { code: '23514' });
	await assert.rejects(db.pool.query(`INSERT INTO "ActivityScoreAwardClaim" (student_id, activity_id, state)
		VALUES ('f7-s1','F7-ACT','quarantined')`), { code: '23505' });
	assert.equal((await db.pool.query(`SELECT 1 FROM "ActivityScoreAwardClaim"`)).rowCount, 2);
});

test('proposal digest binds validated policy and award claims while GET keeps official rows stable', { skip: !databaseUrl }, async t => {
	const db = await disposableFunction7Database(databaseUrl!);
	t.after(() => db.close());
	await policyRows(db.pool);
	let bindings: PublishedActivityPolicy[] = [newer];
	const requestedSemesters: string[] = [];
	const http = await function7Http(db.pool, () => new Date('2027-02-01T00:00Z'), async (_db, activityId, semesterId) => {
		assert.equal(activityId, first.activityId);
		requestedSemesters.push(semesterId);
		return bindings;
	});
	t.after(() => http.close());
	await db.pool.query(`UPDATE "Activity" SET status='completed' WHERE activity_id='F7-ACT';
		INSERT INTO "AuditLog" (actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
		VALUES ('f7-manager','Activity','F7-ACT','activity.transition','Fixture completion','{"status":"ongoing"}',
			'{"status":"completed","completedAt":"2026-11-01T12:00:00Z"}');
		INSERT INTO "AttendanceList" (schedule_id,activity_id,is_saved,revision) VALUES (1,'F7-ACT',true,1),(2,'F7-ACT',true,1);
		INSERT INTO "AttendanceListMember" (schedule_id,activity_id,registration_id,student_id) VALUES (1,'F7-ACT',1,'f7-s1');`);
	const path = '/manager/attendance-result/activities/F7-ACT';
	const propose = (page = 1) => http.call('GET', `${path}/proposal?page=${page}&limit=1`, 200);
	const missing = await propose();
	assert.equal(missing.body.data.hasProposal, true);
	assert.ok(missing.body.data.blockers.includes('SCORING_CONFIGURATION_REQUIRED'));
	bindings = [historical, newer];
	const resolved = await propose();
	assert.notEqual(resolved.etag, missing.etag);
	assert.deepEqual(resolved.body.data.blockers, ['AWARD_INTEGRATION_UNAVAILABLE']);
	assert.equal(resolved.body.data.canConfirm, false);
	assert.equal((await propose(2)).etag, resolved.etag);
	bindings = [newer, historical, { ...historical, criterionId: '2', policyVersionId: '3' }];
	const ambiguous = await propose();
	assert.notEqual(ambiguous.etag, resolved.etag);
	assert.ok(ambiguous.body.data.blockers.includes('SCORING_CONFIGURATION_REQUIRED'));
	bindings.reverse();
	assert.equal((await propose()).etag, ambiguous.etag);
	bindings = [historical, { ...newer, fixedPoints: '9.25' }];
	assert.equal((await propose()).etag, resolved.etag);
	await db.pool.query(`UPDATE "ScoringPolicyVersion" SET activated_at=NULL WHERE policy_version_id=1`);
	assert.ok((await propose()).body.data.blockers.includes('SCORING_CONFIGURATION_REQUIRED'));
	await db.pool.query(`UPDATE "ScoringPolicyVersion" SET activated_at='2026-09-01T01:00Z' WHERE policy_version_id=1`);
	assert.ok((await propose()).body.data.blockers.includes('SCORING_CONFIGURATION_REQUIRED'));
	await db.pool.query(`UPDATE "ScoringPolicyVersion" SET activated_at='2026-08-01T00:00Z' WHERE policy_version_id=1`);
	await applyActivityAwardMigration(db.pool);
	assert.equal((await propose()).etag, resolved.etag);
	const claim = await withTransaction(db.pool, client => claimActivityAward(client, first, historical,
		{ origin: 'participation' }, createScore('1')));
	assert.equal(claim.kind, 'claimed');
	const official = await bankSnapshot(db.pool);
	const withClaim = await propose();
	assert.notEqual(withClaim.etag, resolved.etag);
	assert.deepEqual(withClaim.body.data.blockers, ['AWARD_INTEGRATION_UNAVAILABLE']);
	assert.equal(withClaim.body.data.canConfirm, false);
	assert.equal((await propose(2)).etag, withClaim.etag);
	await db.pool.query(`INSERT INTO "ActivityScoreAwardClaim" (student_id,activity_id,state) VALUES ('f7-s2','F7-ACT','quarantined')`);
	const quarantine = await propose();
	assert.notEqual(quarantine.etag, withClaim.etag);
	assert.equal(quarantine.body.data.hasProposal, true);
	assert.ok(quarantine.body.data.blockers.includes('DATA_INTEGRITY_VIOLATION'));
	assert.ok(requestedSemesters.every(id => id === '1'));
	await http.call('POST', path + '/versions', 405, { etag: withClaim.etag, data: { confirmed: true } });
	assert.deepEqual(await bankSnapshot(db.pool), official);
});
