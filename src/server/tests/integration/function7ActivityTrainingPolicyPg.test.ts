import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import pg from 'pg';
import { databaseUrl, disposableFunction7Database } from '../helpers/function7Postgres.ts';
import { seedConfirmationFixture } from '../helpers/function7C2bFixture.ts';
import { function7Http } from '../helpers/function7Http.ts';
import { pdfSquashed } from '../helpers/pdfText.ts';
import { ParticipationVerificationService, readOfficialParticipationReview } from '../../src/services/ParticipationVerificationService.ts';
import { ActivityPolicyPublisher } from '../../src/services/ActivityPolicyPublisher.ts';
import { readActivityEligibility, type ActivityEligibilitySource } from '../../src/services/ActivityEligibilityEvidence.ts';
import { savedParticipationEvidence } from '../../src/repositories/ParticipationReviewRepository.ts';
import { evaluateSavedParticipation } from '../../src/services/ParticipationProposal.ts';
import { OwnedTrainingPolicyScoreService } from '../../src/services/OwnedTrainingPolicyScore.ts';
import { readApprovedActivityBaseConfiguration, recordActivityBaseRuleLink } from '../../src/repositories/ActivityTrainingPolicyRepository.ts';
import { claimActivityAward } from '../../src/repositories/ActivityAwardRepository.ts';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { controlledTrainingEvidenceFaculty } from '../../src/services/TrainingEvidenceFaculty.ts';
import { TrainingEvidenceReviewService } from '../../src/services/TrainingEvidenceReview.ts';
import { lockTrainingPolicyOccurrences } from '../../src/services/TrainingEvidenceOccurrence.ts';
import { policyOccurrenceKey } from '../../src/services/TrainingPolicyOccurrence.ts';
import { policyKey, interpretationRevision, distinctEntitlementRevision } from '../../src/services/TrainingPolicyInterpretation.ts';

const read = (path: string) => readFileSync(new URL('../../../'+path,import.meta.url),'utf8');
const migration = '022_function7_activity_policy_binding';
const proposal = '/manager/attendance-result/activities/F7-ACT/proposal';
const versions = '/manager/attendance-result/activities/F7-ACT/versions';
const exportPath = '/manager/attendance-result/activities/F7-ACT/export?language=en';
const rule = '1.3.2.participation';
const actor = 'f7-manager';

for (const mode of ['required_numeric_base','participation_only','outcome_deferred'] as const) {
	test(`H1 ${mode} (H01–H03, H11, H13, H15–H16, U10)`, { skip: !databaseUrl }, async t => {
		const root = new URL(databaseUrl!);
		assert(['127.0.0.1','localhost','[::1]'].includes(root.hostname));
		root.pathname = '/postgres';
		const admin = new pg.Client({ connectionString:root.href });
		await admin.connect();
		const name = 'function7_test_h1_' + randomUUID().replaceAll('-','');
		await admin.query('CREATE DATABASE '+name);
		root.pathname = '/' + name;
		let db: Awaited<ReturnType<typeof disposableFunction7Database>> | undefined;
		let http: Awaited<ReturnType<typeof function7Http>> | undefined;
		t.after(async () => {
			try {
				await http?.close();
				await db?.close();
				await admin.query('DROP DATABASE '+name);
			} finally { await admin.end(); }
		});
		db = await disposableFunction7Database(root.href,true,true,true);
		const { pool } = db;
		await seedConfirmationFixture(pool);
		await pool.query(`UPDATE "Registration" SET registered_at=now()-interval '10 days',confirmed_at=now()-interval '9 days'
			WHERE activity_id='F7-ACT' AND status='confirmed'`);
		for (const name of ['019_function7_training_policy','020_function7_semester_training_policy','021_function7_training_evidence']) {
			await pool.query(read('db/migrations/'+name+'.sql'));
		}
		const numeric = mode === 'required_numeric_base';
		await pool.query(`
			UPDATE "Semester" SET ends_at='2026-11-30' WHERE semester_id=1;
			UPDATE "Semester" SET starts_at='2026-12-01' WHERE semester_id=2;
			INSERT INTO "SemesterTrainingPolicy" VALUES
				(1,'${policyKey}','${interpretationRevision}','f7-manager','historical','historical','2026-04-01','2026-05-01'),
				(2,'${policyKey}','${distinctEntitlementRevision}','f7-manager','later','later','2026-04-01','2026-05-01');
			INSERT INTO "TrainingAssessmentContext" (student_user_id,semester_id,discipline,disability,suspended,expelled,evidence_ref,verified_by_user_id)
				VALUES ('f7-s1',1,'none',false,false,false,'fixture','f7-manager'),('f7-s2',1,'none',false,false,false,'fixture','f7-manager');
			INSERT INTO "UserPermission" (user_id,permission_id,granted_by_user_id)
			SELECT u.user_id,p.permission_id,'f7-manager' FROM "User" u CROSS JOIN "Permission" p
			WHERE u.user_id IN ('f7-s1','f7-s2') AND p.code='score.read_own' ON CONFLICT DO NOTHING;
			UPDATE "ActivityScore" SET base_points=5 WHERE activity_id='F7-ACT';
		`);
		const sql = read('db/migrations/'+migration+'.sql');
		const hosted = read('supabase/pending/20261207094000_db_'+migration+'.sql');
		assert.equal(hosted,sql);
		await pool.query(numeric ? sql : hosted);
		await pool.query(read('db/migrations/028_phase_b_business_decisions.sql'));
		await pool.query('UPDATE "ActivitySchedule" SET is_mandatory=false');
		await pool.query(`INSERT INTO "Permission" (permission_id,code,description)
			SELECT max(permission_id)+1,'activity.manage','Fixture Activity management' FROM "Permission" ON CONFLICT (code) DO NOTHING;
			INSERT INTO "RoleAllowedPermission" (role_id,permission_code)
			SELECT role_id,'activity.manage' FROM "Role" WHERE code='manager' ON CONFLICT DO NOTHING;
			INSERT INTO "UserPermission" (user_id,permission_id)
			SELECT 'f7-manager',permission_id FROM "Permission" WHERE code='activity.manage' ON CONFLICT DO NOTHING`);

		let eligibilityRevision = 'certified fixture';
		const source: ActivityEligibilitySource = async () => ({
			revision:eligibilityRevision, cancellationCutoffVerified:true,
		});
		http = await function7Http(pool,undefined,undefined,new ParticipationVerificationService(pool,'approved_binding',source));
		const call = http.call;
		const save = async (session: number, ids: string[], operation: 'create'|'replace') => {
			const path = '/manager/attendance-result/activities/F7-ACT/sessions/'+session+'/previews';
			const preview = await call('POST',path,201,{ data:{ operation,registrationIds:ids } });
			await call('POST','/manager/attendance-result/previews/'+preview.body.data.previewId+'/confirm',200,{
				etag:preview.etag,data:{ confirmed:true,acknowledgeDestructive:true,reason:'Isolated H1 evidence' },
			});
		};
		const confirm = (etag: string | undefined, status = 200) => call('POST',versions,status,{ etag,data:{confirmed:true} });
		const review = () => call('GET',proposal,200);
		const eligibility = (authority: ActivityEligibilitySource) => withTransaction(pool,async db =>
			readActivityEligibility(db,await savedParticipationEvidence(db,'F7-ACT'),authority));
		await save(1,['1'],'create');
		assert.equal(await eligibility(source),null);
		await save(2,[],'create');
		const known = await eligibility(source);
		assert.ok(known?.required.every(row => row.met));
		assert.equal(await eligibility(async () => null),null);
		if (numeric) {
			const cutoff = await pool.connect();
			try {
				await cutoff.query('BEGIN');
				await cutoff.query('UPDATE "ActivitySchedule" SET is_mandatory=true WHERE schedule_id=2');
				const evidence = await savedParticipationEvidence(cutoff,'F7-ACT');
				assert.ok((await readActivityEligibility(cutoff,evidence,source))?.required.some(row => !row.met));
				const counted = evaluateSavedParticipation(evidence).evaluated.find(row => row.student.studentNumber === 'f7-s1');
				assert.deepEqual([counted?.attendedCount,counted?.eligible],[1,false]);
				await cutoff.query(`INSERT INTO "Registration" (activity_id,user_id,attempt_number,status,registered_at,decided_at,decided_by_user_id)
					SELECT 'F7-ACT','f7-s1',2,'cancelled',min(starts_at)-interval '1 day',
						min(starts_at)-interval '1 microsecond','f7-manager'
					FROM "ActivitySchedule" WHERE activity_id='F7-ACT'`);
				assert.ok(await readActivityEligibility(cutoff,await savedParticipationEvidence(cutoff,'F7-ACT'),source));
				await cutoff.query(`UPDATE "Registration" SET decided_at=decided_at+interval '1 microsecond'
					WHERE activity_id='F7-ACT' AND user_id='f7-s1' AND attempt_number=2`);
				assert.equal(await readActivityEligibility(cutoff,await savedParticipationEvidence(cutoff,'F7-ACT'),source),null);
			} finally { await cutoff.query('ROLLBACK'); cutoff.release(); }
		}
		const pending = await review();
		assert.equal(pending.body.data.scoringMode,undefined);
		assert.equal(pending.body.data.canConfirm,false);
		assert.equal((await confirm(pending.etag,409)).body.code,'SCORING_CONFIGURATION_REQUIRED');

		const bind = (revision: string) => pool.query(`INSERT INTO "ActivityTrainingPolicy" VALUES
			('F7-ACT',1,$1,$2,$3,$4,$5,$5,'f7-manager','fixture-activity','fixture-publication','2026-06-01','2026-07-01')`,
		[policyKey,revision,mode,numeric ? rule : null,numeric ? '1' : null]);
		await assert.rejects(bind(distinctEntitlementRevision),/designated published semester policy/);
		const input = { actor, activityId:'F7-ACT', semesterId:'1', policyKey, interpretationRevision,
			publicationRef:'fixture-publication', reason:'Isolated organizer selection',
			...(mode === 'required_numeric_base' ? { mode, ruleKey:rule, criterionId:'1', policyVersionId:'1' } : { mode }) };
		const publisher = new ActivityPolicyPublisher(pool);
		await assert.rejects(publisher.publish({ ...input,actor:'f7-s1' }), { status:403 });
		await assert.rejects(publisher.publish({ ...input,interpretationRevision:distinctEntitlementRevision }), { status:409 });
		if (numeric) {
			await pool.query(`UPDATE "ActivityScore" SET base_points=6 WHERE activity_id='F7-ACT'`);
			await assert.rejects(publisher.publish(input), { code:'EVIDENCE_CONFLICT' });
			await pool.query(`UPDATE "ActivityScore" SET base_points=5 WHERE activity_id='F7-ACT'`);
		}
		const publications = await Promise.allSettled([publisher.publish(input),publisher.publish(input)]);
		assert.equal(publications.filter(item => item.status === 'fulfilled').length,2);
		assert.deepEqual(publications[0],publications[1]);
		await assert.rejects(publisher.publish({ ...input,publicationRef:'other-publication' }),{ code:'INVALID_STATE' });
		const published = publications.find(item => item.status === 'fulfilled');
		assert.equal(published?.value.approved_by_user_id,actor);
		assert.equal(published?.value.approval_ref,'organizer-selection:fixture-publication');
		await withTransaction(pool,async db => {
			const missingCutoff = await readOfficialParticipationReview(db,'F7-ACT','approved_binding',true);
			assert.ok(missingCutoff.blockers.includes('REGISTRATION_EVIDENCE_UNAVAILABLE'));
			assert.equal(missingCutoff.plan,null);
		});
		if (numeric) {
			await pool.query(`UPDATE "ActivityScore" SET base_points=6 WHERE activity_id='F7-ACT'`);
			const incompatible = await review();
			assert.equal((await confirm(incompatible.etag,409)).body.code,'SCORING_CONFIGURATION_REQUIRED');
			await pool.query(`UPDATE "ActivityScore" SET base_points=5 WHERE activity_id='F7-ACT'`);
		}
		await pool.query(numeric ? hosted : sql);
		assert.equal((await pool.query('SELECT count(*)::int AS n FROM schema_migrations WHERE name=$1',[migration])).rows[0].n,1);
		assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "ActivityTrainingPolicy"`)).rows[0].n,1);
		await assert.rejects(pool.query(`UPDATE "ActivityTrainingPolicy" SET approval_ref='modified'`),/immutable/);
		const restricted = await pool.connect();
		try {
			await restricted.query('CREATE ROLE h1_restricted_'+name+' NOLOGIN');
			await restricted.query('SET ROLE h1_restricted_'+name);
			await assert.rejects(restricted.query('SELECT * FROM "ActivityTrainingPolicy"'),/permission denied/);
			await assert.rejects(restricted.query('SELECT * FROM "TrainingScoreRuleLink"'),/permission denied/);
		} finally {
			await restricted.query('RESET ROLE');
			await restricted.query('DROP ROLE h1_restricted_'+name);
			restricted.release();
		}
		const configuration = await pool.connect();
		try {
			const binding = await readApprovedActivityBaseConfiguration(configuration,{ activityId:'F7-ACT',scoringSemesterId:'1' });
			assert.equal(binding?.mode,mode);
			assert.equal(binding?.binding.interpretationRevision,interpretationRevision);
			assert.equal(await readApprovedActivityBaseConfiguration(configuration,{ activityId:'F7-ACT',scoringSemesterId:'2' }),null);
		} finally { configuration.release(); }

		const initial = await review();
		assert.equal(initial.body.data.canConfirm,true);
		assert.equal(initial.body.data.scoringMode,mode);
		eligibilityRevision = 'new certification';
		await confirm(initial.etag,412);
		eligibilityRevision = 'certified fixture';
		await call('GET',proposal,404,{ actor:'f7-other' });
		const state = async () => (await pool.query(`SELECT
			ARRAY(SELECT to_jsonb(p) FROM "Participation" p ORDER BY participation_id) AS participation,
			ARRAY(SELECT to_jsonb(c) FROM "ActivityScoreAwardClaim" c ORDER BY student_id) AS claims,
			ARRAY(SELECT to_jsonb(s) FROM "TrainingScore" s ORDER BY score_id) AS scores,
			ARRAY(SELECT to_jsonb(m) FROM "TrainingScoreRuleLink" m ORDER BY score_id) AS links,
			ARRAY(SELECT to_jsonb(v) FROM "ParticipationListVersion" v ORDER BY version) AS versions,
			ARRAY(SELECT to_jsonb(r) FROM "ParticipationConfirmationReplay" r ORDER BY activity_id,version) AS replays,
			ARRAY(SELECT to_jsonb(a) FROM "AuditLog" a ORDER BY audit_id) AS audit`)).rows[0];
		if (numeric) {
			const before = await state();
			await pool.query(`CREATE FUNCTION reject_base_link_fixture() RETURNS trigger LANGUAGE plpgsql AS
				$$BEGIN RAISE EXCEPTION 'forced mapping failure'; END$$;
				CREATE TRIGGER reject_base_link_fixture BEFORE INSERT ON "TrainingScoreRuleLink"
					FOR EACH ROW EXECUTE FUNCTION reject_base_link_fixture();`);
			await assert.rejects(new ParticipationVerificationService(pool,'approved_binding',source).confirm(actor,'F7-ACT',initial.etag,true),/forced mapping failure/);
			assert.deepEqual(await state(),before);
			await pool.query('DROP TRIGGER reject_base_link_fixture ON "TrainingScoreRuleLink"');
		}
		const first = await confirm(initial.etag);
		assert.equal(first.body.data.summary.version,1);
		const stored = await state();
		assert.equal(stored.participation.length,1);
		assert.equal(stored.claims.length,Number(numeric));
		assert.equal(stored.links.length,Number(numeric));
		assert.equal(stored.scores.length,Number(numeric));
		assert.equal(stored.versions[0].scoring_semester_id,1);
		assert.equal(stored.versions[0].snapshot.evidence.policy.activityBinding.mode,mode);
		assert.deepEqual((await confirm(initial.etag)).body,first.body);
		assert.deepEqual(await state(),stored);
		await pool.query(sql);
		assert.deepEqual(await state(),stored);
		const unchanged = await confirm((await review()).etag);
		assert.equal(unchanged.body.data.summary.version,1);
		assert.equal(unchanged.body.data.addedParticipants,0);
		assert.equal(unchanged.body.data.awardedCredits,0);
		const pdf = pdfSquashed((await http.pdf(exportPath)).bytes);
		assert.match(pdf,/OfficialParticipationList/);

		const owned = new OwnedTrainingPolicyScoreService(pool,async () => ({ effects:[],orientation:'not_applicable' }));
		const readOwned = () => owned.read('f7-s1','1');
		if (numeric) {
			assert.equal(stored.scores[0].points_awarded,5);
			assert.equal(stored.links[0].rule_key,rule);
			assert.equal(stored.links[0].interpretation_revision,interpretationRevision);
			assert.equal(stored.claims[0].score_id,stored.scores[0].score_id);
			await assert.rejects(pool.query(`DELETE FROM "TrainingScoreRuleLink"`),/immutable/);
			const result = await readOwned();
			assert.equal(result.summary.total,5);
			assert.equal(result.items.filter(item => item.source==='base_award').length,1);
		}
		await save(1,[],'replace');
		assert.equal((await review()).body.data.activity.resultState,'pending_reconfirmation');
		assert.equal(pdfSquashed((await http.pdf(exportPath)).bytes),pdf);
		assert.deepEqual((await state()).versions,stored.versions);
		if (numeric) assert.equal((await readOwned()).summary.total,5);
		assert.equal((await confirm((await review()).etag)).body.data.summary.version,2);
		assert.ok((await state()).participation[0].invalidated_at);
		if (numeric) assert.equal((await readOwned()).items.length,0);
		await save(1,['1'],'replace');
		assert.equal((await confirm((await review()).etag)).body.data.summary.version,3);
		const final = await state();
		assert.equal(final.participation[0].participation_id,stored.participation[0].participation_id);
		assert.equal(final.participation[0].invalidated_at,null);
		assert.deepEqual(final.scores,stored.scores);
		assert.deepEqual(final.links,stored.links);
		assert.deepEqual(final.versions[0],stored.versions[0]);
		if (!numeric) return;
		assert.equal((await readOwned()).summary.total,5);
		const reviews = new TrainingEvidenceReviewService(pool,{
			faculty:controlledTrainingEvidenceFaculty(() => ({ assigned:true,revision:'h1',currentSemesterId:'1',
				historicalFaculty:new Map() })),
			insertRuleEvidence:async (db,input) => {
				const { rows:[row] } = await db.query(`INSERT INTO "TrainingPolicyEvidence"
					(student_user_id,semester_id,policy_key,rule_key,occurrence_key,evidence_ref,reviewed_points,status,verified_by_user_id,verified_at)
					VALUES ($1,$2,$3,$4,$5,$6,$7,'verified',$8,now()) RETURNING evidence_id::text AS id`,
				[input.studentId,input.scope.semesterId,input.policyKey,input.ruleKey,input.occurrenceKey,input.submissionRef,input.points,input.actor]);
				return row.id;
			},
		});
		const scope = { kind:'faculty' as const,facultyId:'F7',semesterId:'1' };
		const draft = (studentNumber: string) => reviews.create(actor,scope,[{
			studentNumber,groupKey:'1.3.2.contestant',occurrenceRef:'F7-ACT',action:'record',value:{ kind:'rule',ruleKey:rule },
		}]);
		assert.notEqual((await draft('f7-s1')).items[0].disposition,'ready');
		const other = 'f7-s2';
		const ready = await draft(other);
		await reviews.confirm(actor,ready.previewId,ready.revision,randomUUID(),['1'],true);
		// Explicit owner fixture records a legacy claim with the same proof. An immutable mapping aliases that proof.
		await withTransaction(pool,async connection => {
			const { rows:[proof] } = await connection.query(`SELECT evidence_id FROM "TrainingPolicyEvidence" WHERE student_user_id=$1`,[other]);
			const config = await readApprovedActivityBaseConfiguration(connection,{activityId:'F7-ACT',scoringSemesterId:'1'});
			assert.equal(config?.mode,'required_numeric_base');
			const stored = await claimActivityAward(connection,{ activityId:'F7-ACT',studentId:other },config!.legacy!,{origin:'participation'},async client => {
				const { rows:[score] } = await client.query(`WITH p AS (
					INSERT INTO "Participation" (registration_id,verified_by_user_id) VALUES (2,'f7-manager') RETURNING participation_id
				) INSERT INTO "TrainingScore" (participation_id,policy_version_id,criterion_id,semester_id,
					base_points,weighted_points,points_awarded,awarded_by_user_id)
				SELECT participation_id,1,1,1,5,5,5,'f7-manager' FROM p RETURNING score_id::text AS id`);
				return score.id;
			});
			assert.equal(stored.kind,'claimed');
			await connection.query(`INSERT INTO "TrainingScoreRuleLink" VALUES ($1,'F7-ACT',1,$2,$3,$4,$5)`,
				[stored.scoreId,policyKey,interpretationRevision,rule,proof.evidence_id]);
		});
		const aliased = await owned.read(other,'1');
		assert.equal(aliased.summary.total,5);
		assert.deepEqual(aliased.items.map(item => item.source),['base_award']);
		await pool.query(`UPDATE "Participation" SET invalidated_at=now() WHERE registration_id=2`);
		assert.equal((await owned.read(other,'1')).items.length,0);
		const scoreId = stored.scores[0].score_id;
		await pool.query(`WITH ledger AS (
			INSERT INTO "ScoreChange" (score_id,old_points,new_points,changed_by_user_id,reason)
			VALUES ($1,5,6,'f7-manager','Isolated approved adjustment') RETURNING change_id,score_id
		) INSERT INTO "ScoreAdjustment" (score_id,change_id,delta,approved_by_user_id,reason)
		SELECT score_id,change_id,1,'f7-manager','Isolated approved adjustment' FROM ledger`,[scoreId]);
		const conflict = await readOwned();
		assert.equal(conflict.summary.status,'integrity_exception');
		assert.equal(conflict.summary.total,null);
		await pool.query(`UPDATE "TrainingScore" SET points_awarded=6 WHERE score_id=$1`,[scoreId]);
		const adjusted = await readOwned();
		assert.equal(adjusted.summary.total,6);
		assert.equal(adjusted.items[0].rawPoints,'5.00');
		assert.equal(adjusted.items[0].adjustmentPoints,'1');

		await t.test('024 admits only the matching approved Appeal and reads one independent base award', async () => {
			const studentId = 'f7-s3';
			await pool.query(`UPDATE "Registration" SET status='confirmed',confirmed_at=now() WHERE registration_id=3;
				INSERT INTO "UserPermission" (user_id,permission_id,granted_by_user_id)
					SELECT 'f7-s3',permission_id,'f7-manager' FROM "Permission" WHERE code='score.read_own' ON CONFLICT DO NOTHING;
				INSERT INTO "TrainingAssessmentContext" (student_user_id,semester_id,discipline,disability,suspended,expelled,evidence_ref,verified_by_user_id)
					VALUES ('f7-s3',1,'none',false,false,false,'fixture','f7-manager');`);
			const write = (owner: string, options: { rejectBeforeLink?: boolean; afterLink?: () => void } = {}) => withTransaction(pool, async db => {
				const activityId = 'F7-ACT';
				await db.query('SELECT FROM "Activity" WHERE activity_id=$1 FOR UPDATE',[activityId]);
				await lockTrainingPolicyOccurrences(db,[policyOccurrenceKey(studentId,activityId)]);
				const config = await readApprovedActivityBaseConfiguration(db,{ activityId,scoringSemesterId:'1' },true);
				assert(config?.mode === 'required_numeric_base');
				const { rows:[appeal] } = await db.query(`INSERT INTO "Appeal" (submitted_by_user_id,activity_id,type,issue_type,description,status,
					reviewed_by_user_id,response,reviewed_at) VALUES ($1,$2,'score_correction','missing_score','Fixture',
					'approved','f7-manager','Approved',now()) RETURNING appeal_id::text AS id`,[owner,activityId]);
				const claim = await claimActivityAward(db,{ studentId,activityId },config.legacy,
					{ origin:'internal_appeal',appealId:appeal.id },async client => {
						const { rows:[score] } = await client.query(`WITH p AS (
							INSERT INTO "Participation" (registration_id,verified_by_user_id) VALUES (3,'f7-manager') RETURNING participation_id
						) INSERT INTO "TrainingScore" (participation_id,policy_version_id,criterion_id,semester_id,
							base_points,weighted_points,points_awarded,awarded_by_user_id)
						SELECT participation_id,1,1,1,5,5,5,'f7-manager' FROM p RETURNING score_id::text AS id`);
						return score.id;
					});
				assert(claim.kind === 'claimed');
				if (options.rejectBeforeLink) {
					await db.query(`UPDATE "Appeal" SET status='rejected' WHERE appeal_id=$1`,[appeal.id]);
				}
				await recordActivityBaseRuleLink(db,claim.scoreId,config);
				options.afterLink?.();
			});
			const before = await state();
			await assert.rejects(write(studentId),/compatible participation claim/);
			const compatibility = read('db/migrations/024_function7_internal_appeal_rule_link.sql');
			await pool.query(compatibility);
			await pool.query(compatibility);
			assert.deepEqual(await state(),before);
			await assert.rejects(write('f7-s2'),/approved internal missing-score appeal/);
			await assert.rejects(write(studentId,{ rejectBeforeLink:true }),/approved internal missing-score appeal/);
			await assert.rejects(write(studentId,{ afterLink:() => { throw new Error('fixture failed after link'); } }),/fixture failed after link/);
			assert.deepEqual(await state(),before);
			assert.equal((await pool.query('SELECT FROM "Appeal"')).rowCount,0);
			await write(studentId);
			assert.notEqual((await draft(studentId)).items[0].disposition,'ready');
			const result = await owned.read(studentId,'1');
			assert.equal(result.summary.total,5);
			assert.deepEqual(result.items.map(item => item.source),['approved_appeal']);
			await pool.query(`UPDATE "Participation" SET invalidated_at=now() WHERE registration_id=3`);
			assert.equal((await owned.read(studentId,'1')).summary.total,5);
		});

		await t.test('approved source reader shares the owned read snapshot', async () => {
			const reader = new OwnedTrainingPolicyScoreService(pool,async (db,studentId,semesterId) => {
				assert.deepEqual([studentId,semesterId],['f7-s1','1']);
				const points = async () => (await db.query('SELECT points_awarded FROM "TrainingScore" WHERE score_id=$1',[scoreId])).rows[0].points_awarded;
				assert.equal(await points(),'6.00');
				await pool.query('UPDATE "TrainingScore" SET points_awarded=7 WHERE score_id=$1',[scoreId]);
				assert.equal(await points(),'6.00');
				return { effects:[],orientation:'not_applicable' };
			});
			try {
				assert.equal((await reader.read('f7-s1','1')).summary.total,6);
			} finally {
				await pool.query('UPDATE "TrainingScore" SET points_awarded=6 WHERE score_id=$1',[scoreId]);
			}
		});
	});
}
