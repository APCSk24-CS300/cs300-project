import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import type { Pool } from 'pg';
import { AdminConfigRepository } from '../../src/repositories/AdminConfigRepository.ts';
import { AdminReportRepository } from '../../src/repositories/AdminReportRepository.ts';
import { AiToolViewsRepository } from '../../src/repositories/AiToolViewsRepository.ts';
import { ManagerReportRepository } from '../../src/repositories/ManagerReportRepository.ts';
import { ParticipationVerificationService } from '../../src/services/ParticipationVerificationService.ts';
import { calculateStudentTrainingScores, type ScoreEvidence } from '../../src/services/StudentTrainingScoreService.ts';
import { fixtureAppealAward, historicalPolicy, seedConfirmationFixture } from '../helpers/function7C2bFixture.ts';
import { function7Http } from '../helpers/function7Http.ts';
import { databaseUrl, disposableFunction7PublicDatabase } from '../helpers/function7Postgres.ts';

const activity = '/manager/attendance-result/activities/F7-ACT';
const localMigration = '../../../db/migrations/017_function7_official_ai_readers.sql';
const supabaseMigration = '../../../supabase/pending/20261207090000_db_017_function7_official_ai_readers.sql';
const managerScope = { scope: 'activity', activityId: 'F7-ACT', from: '2020-01-01', to: '2099-12-31' } as const;
const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8');
const scoreCriteria = [{ criterionId: '1', code: 'C2B', label: 'C2b fixture',
	policy: { versionId: '1', fixedPoints: historicalPolicy.fixedPoints, maximum: historicalPolicy.criterionMax } }];

async function installExistingAiViews(pool: Pool, path: string) {
	const source = await read(path);
	for (const name of ['ai_my_registration_v', 'ai_my_score_v']) {
		const ddl = source.match(new RegExp(`CREATE OR REPLACE VIEW (?:public\\.)?${name}\\b[^;]+;`))?.[0];
		assert.ok(ddl, `Missing AI view ${name}`);
		await pool.query(ddl.replaceAll('public.', ''));
	}
}

async function seedRecognition(pool: Pool) {
	await pool.query(`WITH request AS (
		INSERT INTO "Appeal" (submitted_by_user_id,type,description,status,reviewed_by_user_id,response,reviewed_at)
		VALUES ('f7-s1','recognition','External fixture','approved','f7-manager','Approved',now()) RETURNING appeal_id
	), recognition AS (
		INSERT INTO "Recognition" (appeal_id,student_user_id,title,occurred_at,semester_id,criterion_id,policy_version_id,verified_by_user_id)
		SELECT appeal_id,'f7-s1','External fixture',now(),1,1,1,'f7-manager' FROM request RETURNING recognition_id
	) INSERT INTO "TrainingScore" (recognition_id,criterion_id,semester_id,policy_version_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
	SELECT recognition_id,1,1,1,6,6,6,'f7-manager' FROM recognition`);
}

async function seedAppealAdjustment(pool: Pool, scoreId: string) {
	await pool.query(`WITH change AS (
		INSERT INTO "ScoreChange" (score_id,old_points,new_points,changed_by_user_id,reason)
		VALUES ($1,12.75,14,'f7-manager','Approved fixture adjustment') RETURNING change_id,score_id
	), adjustment AS (
		INSERT INTO "ScoreAdjustment" (score_id,change_id,delta,approved_by_user_id,reason)
		SELECT score_id,change_id,1.25,'f7-manager','Approved fixture adjustment' FROM change
	) UPDATE "TrainingScore" SET points_awarded=14 WHERE score_id=$1`, [scoreId]);
}

// A controlled adapter for the known fixture evidence. T055 owns the production reader.
async function scoreFor(pool: Pool, student: string) {
	const { rows } = await pool.query<Omit<ScoreEvidence, 'source'> & {
		activityId: string | null; scoringSemesterId: string | null; invalidated: boolean;
		origin: string | null; recognitionId: string | null; targetSemesterId: string | null; approvedRecognition: boolean; base: string;
	}>(`SELECT t.score_id::text AS "contributionId", t.criterion_id::text AS "criterionId", t.semester_id::text AS "semesterId",
		t.policy_version_id::text AS "policyVersionId", t.awarded_at::text AS "occurredAt", t.points_awarded::text AS amount, t.base_points::text AS base,
		a.activity_id AS "activityId", a.scoring_semester_id::text AS "scoringSemesterId", p.invalidated_at IS NOT NULL AS invalidated, c.origin,
		rec.recognition_id::text AS "recognitionId", rec.semester_id::text AS "targetSemesterId", ap.status='approved' AS "approvedRecognition",
		ARRAY(SELECT jsonb_build_object('adjustmentId',d.adjustment_id::text,'appliedAt',d.approved_at,'signedChange',d.delta::text)
			FROM "ScoreAdjustment" d WHERE d.score_id=t.score_id) AS "appliedAdjustments"
		FROM "TrainingScore" t LEFT JOIN "Participation" p USING (participation_id)
		LEFT JOIN "Registration" r USING (registration_id) LEFT JOIN "Activity" a USING (activity_id)
		LEFT JOIN "ActivityScoreAwardClaim" c USING (score_id) LEFT JOIN "Recognition" rec USING (recognition_id)
		LEFT JOIN "Appeal" ap ON ap.appeal_id=rec.appeal_id WHERE coalesce(r.user_id,rec.student_user_id)=$1`, [student]);
	return calculateStudentTrainingScores(student, '1', scoreCriteria, rows.map(row => ({ ...row, source: row.recognitionId ? {
		type: 'recognition', recognitionId: row.recognitionId, targetSemesterId: row.targetSemesterId,
		approval: row.approvedRecognition ? 'approved' : 'unresolved', approvedBase: row.base,
	} : { type: 'activity_participation', activityId: row.activityId, scoringSemesterId: row.scoringSemesterId,
		participation: row.invalidated ? 'invalidated' : 'verified', independent: row.origin === 'internal_appeal' ? 'approved' :
			row.origin === 'participation' ? 'none' : 'unresolved' } })));
}

test('E1 readers see committed versions, retain independent credit, and survive rollback after publication writes', { skip: !databaseUrl }, async t => {
	const db = await disposableFunction7PublicDatabase(databaseUrl!);
	t.after(() => db.close());
	await seedConfirmationFixture(db.pool);
	// The authoritative reader expects the catalogue and binding schema even for
	// historical awards without an approved semester policy. Leave bindings empty.
	for (const name of ['019_function7_training_policy', '020_function7_semester_training_policy']) {
		await db.pool.query(await read(`../../../db/migrations/${name}.sql`));
	}
	assert.equal((await db.pool.query('SELECT FROM "SemesterTrainingPolicy"')).rowCount, 0);
	await seedRecognition(db.pool);
	await installExistingAiViews(db.pool, '../../../db/ai_schema.sql');
	await db.pool.query(`GRANT SELECT ON ai_my_registration_v, ai_my_score_v TO PUBLIC`);
	const aiMetadata = async () => (await db.pool.query(`SELECT relname, relacl::text, relowner FROM pg_class
		WHERE relnamespace=current_schema()::regnamespace AND relname IN ('ai_my_registration_v','ai_my_score_v') ORDER BY relname`)).rows;
	const metadata = await aiMetadata();
	await db.pool.query(await read('../../../db/migrations/009_ai_registration_activity_id.sql'));
	const numbered = await read(localMigration);
	const staged = await read(supabaseMigration);
	assert.equal(numbered, staged);
	await db.pool.query(numbered);
	assert.deepEqual(await aiMetadata(), metadata);
	// Upstream 009 may have run after E2 already recorded 017. Exercise the repair with the hosted view definition.
	const upstream = await read('../../../supabase/migrations/20261206020000_ai_registration_activity_id.sql');
	await db.pool.query(upstream.replaceAll('public.', ''));
	const fixForward = await read('../../../db/migrations/018_function7_ai_registration_upgrade.sql');
	assert.equal(fixForward, await read('../../../supabase/pending/20261207091000_db_018_function7_ai_registration_upgrade.sql'));
	await db.pool.query(fixForward);
	await db.pool.query(fixForward);
	assert.equal((await db.pool.query(`SELECT FROM schema_migrations WHERE name='018_function7_ai_registration_upgrade'`)).rowCount, 1);
	await db.pool.query(staged);
	assert.deepEqual((await db.pool.query(`SELECT activity_id FROM ai_my_registration_v WHERE user_id='f7-s1'`)).rows,
		[{ activity_id: 'F7-ACT' }]);
	assert.deepEqual(await aiMetadata(), metadata);
	assert.equal((await db.pool.query(`SELECT FROM schema_migrations WHERE name='017_function7_official_ai_readers'`)).rowCount, 1);

	const policy = async () => [historicalPolicy];
	const http = await function7Http(db.pool, undefined, policy, new ParticipationVerificationService(db.pool, policy));
	t.after(() => http.close());
	const manager = new ManagerReportRepository(db.pool);
	const admin = new AdminReportRepository(db.pool);
	const ai = new AiToolViewsRepository(db.pool);
	const history = async (n: number) => (await http.call('GET', `/participation/me/${n}`, 200, { actor: `f7-s${n}` })).body.data;
	const proposal = () => http.call('GET', activity + '/proposal', 200);
	const send = (etag: string | undefined, status = 200) => http.call('POST', activity + '/versions', status, { etag, data: { confirmed: true } });
	const confirm = async () => (await send((await proposal()).etag)).body.data;
	async function save(session: number, ids: string[], operation = 'create') {
		const draft = await http.call('POST', `${activity}/sessions/${session}/previews`, 201, { data: { operation, registrationIds: ids } });
		return http.call('POST', `/manager/attendance-result/previews/${draft.body.data.previewId}/confirm`, 200, {
			etag: draft.etag, data: { confirmed: true, acknowledgeDestructive: true, reason: 'Isolated E1 fixture' },
		});
	}
	const aiScores = async () => (await db.pool.query(`SELECT user_id,points_awarded FROM ai_my_score_v ORDER BY user_id`)).rows;
	const official = async () => (await db.pool.query(`SELECT
		ARRAY(SELECT to_jsonb(v) FROM "ParticipationListVersion" v ORDER BY version) AS versions,
		ARRAY(SELECT to_jsonb(p) FROM "Participation" p ORDER BY participation_id) AS participation,
		ARRAY(SELECT to_jsonb(t) FROM "TrainingScore" t ORDER BY score_id) AS scores,
		ARRAY(SELECT to_jsonb(r) FROM "ParticipationConfirmationReplay" r ORDER BY version,review_token) AS replays,
		ARRAY(SELECT to_jsonb(a) FROM "AuditLog" a WHERE action='participation.list.confirm' ORDER BY audit_id) AS audits`)).rows[0];
	const readers = async () => ({ history: await history(1), manager: await manager.registrations(managerScope),
		managerCredit: await manager.trainingScores(managerScope), admin: await admin.activities({ semesterId: '1' }),
		adminCredit: await admin.trainingScores({ semesterId: '1' }), ai: await ai.myRegistrations('f7-s1', null, 10), aiScores: await aiScores(),
		personal: await scoreFor(db.pool, 'f7-s1') });

	await save(1, ['1', '2']);
	await save(2, []);
	assert.equal((await proposal()).body.data.participantCount, 2);
	const before = await readers();
	assert.equal(before.history.outcome, 'pending_verification');
	assert.equal(before.history.officialVersion, null);
	assert.deepEqual(before.history.attendance, { countedSessions: null, minimumAttendedSessions: 1 });
	assert.equal(before.manager.participation.verified, 0);
	assert.equal(before.admin.totals.verifiedParticipations, 0);
	assert.equal(before.ai[0].sessions_attended, 0);
	assert.deepEqual(before.aiScores, []);
	assert.equal(before.personal.total, '6.00');
	const independent = await fixtureAppealAward(db.pool, '2');
	assert.equal(independent.kind, 'claimed');
	if (independent.kind !== 'claimed') throw new Error('Expected an isolated Appeal claim');
	await seedAppealAdjustment(db.pool, independent.scoreId);
	assert.equal((await confirm()).summary.version, 1);
	const first = await readers();
	const storedFirst = await official();
	const dependent = storedFirst.scores.find((row: { participation_id: number | null; score_id: number }) =>
		row.participation_id !== null && String(row.score_id) !== independent.scoreId);
	assert.equal(first.history.outcome, 'verified');
	assert.equal(first.history.officialVersion.version, 1);
	assert.equal(first.history.officialVersion.state, 'current');
	assert.equal(first.history.attendance.countedSessions, 1);
	assert.equal(first.manager.participation.verified, 2);
	assert.equal(first.admin.totals.verifiedParticipations, 2);
	assert.equal(first.managerCredit.coverage.unavailable,3);
	assert.equal(first.adminCredit.averageScore,null);
	assert.equal((await admin.trainingScores({ semesterId: '1', organizationId: '1' })).averageScore,null);
	assert.equal(first.ai[0].sessions_attended, 1);
	assert.equal(first.personal.total, '10.00');
	assert.equal(first.personal.criteria[0].contributions.find(row => row.sourceType === 'activity_participation')?.amount, '12.75');
	assert.deepEqual(first.aiScores.map(row => row.points_awarded), ['12.75', '14.00']);

	await save(1, [], 'replace');
	assert.equal((await proposal()).body.data.activity.resultState, 'pending_reconfirmation');
	const pending = { ...first, history: { ...first.history,
		officialVersion: { ...first.history.officialVersion, state: 'pending_reconfirmation' } } };
	assert.deepEqual(await readers(), pending);
	const s2 = await http.call('GET', activity + '/sessions/2', 200);
	await http.call('POST', activity + '/sessions/2/delete-list', 200, { etag: s2.etag, data: { confirmed: true, reason: 'E1 fixture' } });
	assert.equal((await proposal()).body.data.hasProposal, false);
	assert.deepEqual(await readers(), pending);
	assert.deepEqual(await official(), storedFirst);
	await save(2, []);
	await db.pool.query(`UPDATE "Registration" SET status='cancelled', confirmed_at=NULL WHERE registration_id=3;
		INSERT INTO "User" (user_id,email,password_hash,full_name) VALUES ('f7-s4','f7-s4@example.invalid','test-hash','Late student');
		INSERT INTO "UserRole" (user_id,role_id,granted_by_user_id) VALUES ('f7-s4',42,'f7-manager');
		INSERT INTO "Student" (user_id,faculty_id,enrollment_year) VALUES ('f7-s4','F7',2024);
		INSERT INTO "Registration" (activity_id,user_id,attempt_number,status,confirmed_at) VALUES ('F7-ACT','f7-s4',1,'confirmed',now());
		INSERT INTO "RegistrationSession" VALUES (4,'F7-ACT',1);
		INSERT INTO "AuditLog" (actor_user_id,entity_type,entity_id,action,reason,before_values,after_values)
		VALUES ('f7-manager','Registration','1','attendance.correct','Retained legacy audit','{"status":"attended"}',
			'{"activityId":"F7-ACT","registrationId":"1","status":"absent"}');`);
	assert.equal((await history(1)).corrected, false);
	assert.equal((await history(3)).outcome, 'not_eligible');
	assert.equal((await history(4)).dependencyCode, 'ATTENDANCE_EVIDENCE_UNAVAILABLE');
	assert.equal((await history(4)).attendance.countedSessions, null);
	await http.call('GET', '/participation/me/4', 404, { actor: 'f7-s1' });

	await db.pool.query(`CREATE FUNCTION fail_e1_publication() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
		PERFORM pg_advisory_xact_lock(730017); RAISE EXCEPTION 'E1 fixture rollback'; END $$;
		CREATE TRIGGER fail_e1_publication BEFORE INSERT ON "ParticipationConfirmationReplay"
		FOR EACH ROW EXECUTE FUNCTION fail_e1_publication()`);
	const beforeFailure = { readers: await readers(), official: await official() };
	const blocker = await db.pool.connect();
	await blocker.query('SELECT pg_advisory_lock(730017)');
	const failed = send((await proposal()).etag, 503);
	try {
		let waiting = false;
		for (let i = 0; i < 100 && !waiting; i++) {
			waiting = Boolean((await db.pool.query(`SELECT FROM pg_locks WHERE locktype='advisory' AND objid=730017 AND NOT granted`)).rowCount);
			if (!waiting) await delay(20);
		}
		assert.ok(waiting, 'writer reached the replay insert after updating credit and storing the new version');
		assert.deepEqual(await readers(), beforeFailure.readers);
		assert.deepEqual(await official(), beforeFailure.official);
	} finally {
		await blocker.query('SELECT pg_advisory_unlock(730017)');
		blocker.release();
		assert.equal((await failed).body.code, 'SERVICE_UNAVAILABLE');
	}
	assert.deepEqual(await official(), beforeFailure.official);
	await db.pool.query('DROP TRIGGER fail_e1_publication ON "ParticipationConfirmationReplay"');

	const empty = await confirm();
	assert.equal(empty.summary.participantCount, 0);
	assert.equal(empty.excludedDependentCredits, 1);
	assert.equal(empty.retainedIndependentCredits, 1);
	const second = await readers();
	assert.equal(second.history.outcome, 'not_eligible');
	assert.equal(second.history.officialVersion.version, 2);
	assert.equal(second.history.officialVersion.state, 'current');
	assert.equal(second.history.corrected, true);
	assert.equal(second.history.attendance.countedSessions, 0);
	assert.equal((await history(4)).outcome, 'not_eligible');
	assert.equal(second.manager.participation.verified, 0);
	assert.equal(second.admin.totals.verifiedParticipations, 0);
	assert.equal(second.managerCredit.verifiedAwards,0);
	assert.equal(second.adminCredit.averageScore,null);
	assert.deepEqual(second.aiScores, [{ user_id: 'f7-s2', points_awarded: '14.00' }]);
	assert.equal(second.ai[0].sessions_attended, 0);
	assert.equal(second.personal.total, '6.00');
	const retained = (await scoreFor(db.pool, 'f7-s2')).criteria[0].contributions;
	assert.equal(retained[0].contributionId, independent.scoreId);
	assert.equal(retained[0].amount, '14.00');
	assert.deepEqual(retained[0].appliedAdjustments.map(row => row.signedChange), ['1.25']);
	const configuration = await new AdminConfigRepository(db.pool).listCriteria(true, '1');
	assert.equal(configuration[0].awardCount, 3);
	assert.equal(configuration[0].policyVersions[0].isUsed, true);

	await save(1, ['1'], 'replace');
	assert.equal((await confirm()).reactivatedCredits, 1);
	const restored = await official();
	assert.deepEqual(restored.versions[0], storedFirst.versions[0]);
	assert.deepEqual(restored.scores, storedFirst.scores);
	assert.equal(restored.participation.find((row: { participation_id: number }) => row.participation_id === dependent.participation_id).invalidated_at, null);
	assert.equal((await history(1)).outcome, 'verified');
	assert.equal((await history(1)).corrected, true);
	assert.deepEqual(await aiScores(), first.aiScores);
	assert.equal((await manager.trainingScores(managerScope)).verifiedAwards,0);
	assert.equal((await admin.activities({ semesterId: '1' })).totals.verifiedParticipations, 1);
});

test('E1 keeps legacy staff and AI scope while unresolved or duplicate awards block authoritative publication and totals', { skip: !databaseUrl }, async t => {
	const db = await disposableFunction7PublicDatabase(databaseUrl!);
	t.after(() => db.close());
	await seedConfirmationFixture(db.pool);
	// The authoritative reader expects the catalogue and binding schema even for
	// historical awards without an approved semester policy. Leave bindings empty.
	for (const name of ['019_function7_training_policy', '020_function7_semester_training_policy']) {
		await db.pool.query(await read(`../../../db/migrations/${name}.sql`));
	}
	assert.equal((await db.pool.query('SELECT FROM "SemesterTrainingPolicy"')).rowCount, 0);
	const migration = await read(localMigration);
	await db.pool.query(migration); // optional AI schema is absent
	await installExistingAiViews(db.pool, '../../../db/ai_schema.sql');
	await db.pool.query(migration);
	await db.pool.query(`INSERT INTO "Attendance" (activity_id,schedule_id,registration_id,status,recorded_by_user_id)
		VALUES ('F7-ACT',1,1,'attended','f7-manager');
		INSERT INTO "AttendanceList" (schedule_id,activity_id,is_saved,revision) VALUES (1,'F7-ACT',true,1),(2,'F7-ACT',true,1);
		INSERT INTO "AttendanceListMember" (schedule_id,activity_id,registration_id,student_id) VALUES (1,'F7-ACT',1,'f7-s1');
		INSERT INTO "Participation" (registration_id,verified_by_user_id,invalidated_at) VALUES (1,'f7-manager',now());
		INSERT INTO "TrainingScore" (participation_id,criterion_id,semester_id,policy_version_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
		VALUES (1,1,1,1,12.75,12.75,12.75,'f7-manager');`);
	const policy = async () => [historicalPolicy];
	const http = await function7Http(db.pool, undefined, policy, new ParticipationVerificationService(db.pool, policy));
	t.after(() => http.close());
	const manager = new ManagerReportRepository(db.pool);
	const admin = new AdminReportRepository(db.pool);
	const ai = new AiToolViewsRepository(db.pool);
	const rows = async () => (await db.pool.query(`SELECT score_id,points_awarded FROM "TrainingScore" ORDER BY score_id`)).rows;
	const tryPublish = async () => {
		const review = await http.call('GET', activity + '/proposal', 200);
		assert.equal(review.body.data.hasProposal, true);
		assert.equal(review.body.data.canConfirm, false);
		assert.ok(review.body.data.blockers.includes('DATA_INTEGRITY_VIOLATION'));
		const refused = await http.call('POST', activity + '/versions', 409, { etag: review.etag, data: { confirmed: true } });
		assert.equal(refused.body.code, 'DATA_INTEGRITY_VIOLATION');
	};
	await tryPublish();
	const unresolved = await scoreFor(db.pool, 'f7-s1');
	assert.equal(unresolved.total, null);
	assert.equal(unresolved.integrityIssues[0].code, 'INVALID_AWARD_SOURCE');
	assert.equal((await manager.registrations(managerScope)).participation.verified, 0);
	assert.equal((await manager.trainingScores(managerScope)).verifiedAwards,0);
	assert.equal((await admin.trainingScores({ semesterId: '1' })).averageScore,null);
	assert.equal((await ai.myRegistrations('f7-s1', 'confirmed', 1))[0].sessions_attended, 1);
	assert.equal((await ai.myRegistrations('f7-s2', 'confirmed', 1))[0].sessions_attended, 0);
	assert.deepEqual((await db.pool.query(`SELECT user_id,points_awarded FROM ai_my_score_v`)).rows,
		[{ user_id: 'f7-s1', points_awarded: '12.75' }]);

	await db.pool.query(`INSERT INTO "ScoreCriterion" (code,name) VALUES ('E1-LEGACY','Legacy duplicate criterion');
		INSERT INTO "ScoringPolicyVersion" (criterion_id,semester_id,activation_at,weight,min_points,max_points,semester_cap)
		VALUES (2,2,'2027-01-01T00:00Z',1,0,20,10);
		INSERT INTO "TrainingScore" (participation_id,criterion_id,semester_id,policy_version_id,base_points,weighted_points,points_awarded,awarded_by_user_id)
		VALUES (1,2,2,3,4,4,4,'f7-manager')`);
	const duplicateRows = await rows();
	await tryPublish();
	const duplicate = await scoreFor(db.pool, 'f7-s1');
	assert.equal(duplicate.total, null);
	assert.equal(duplicate.integrityIssues[0].code, 'DUPLICATE_ACTIVITY_AWARD');
	assert.deepEqual(await rows(), duplicateRows);
	assert.equal((await db.pool.query(`SELECT FROM "ParticipationListVersion"`)).rowCount, 0);
});
