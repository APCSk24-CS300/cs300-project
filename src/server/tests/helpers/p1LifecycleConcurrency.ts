import assert from 'node:assert/strict';
import { Pool, type PoolClient } from 'pg';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { ActivityScoringClosure } from '../../src/services/ActivityScoringClosure.ts';
import { normalActivityEligibility } from '../../src/services/ActivityEligibilityEvidence.ts';
import { attendanceAccess } from '../../src/services/Function7Access.ts';
import { FacultyAuthority } from '../../src/services/FacultyAuthority.ts';
import { normalRequests } from '../../src/services/NormalRequests.ts';
import { ParticipationVerificationService, readOfficialParticipationReview } from '../../src/services/ParticipationVerificationService.ts';
import { advanceTrainingScoreLifecycle } from '../../src/services/TrainingScoreLifecycle.ts';
import { reviewedEvidencePublication } from '../../src/services/TrainingAssessmentPublisher.ts';
import { TrainingEvidenceReviewService } from '../../src/services/TrainingEvidenceReview.ts';
import { PDF } from './fileBytes.ts';

function beforeCommit(pool: Pool) {
	const entered = Promise.withResolvers<void>();
	const proceed = Promise.withResolvers<boolean>();
	const rollback = new Error('Fixture requested rollback before commit');
	let finalPublication: boolean | undefined;
	let awardWritten = false;
	let officialWritten = false;
	const requestWrites = new Set<string>();
	return {
		pool: { connect:async () => {
			const client = await pool.connect();
			return {
				query:async (sql: string, values?: unknown[]) => {
					if (sql === 'COMMIT') {
						entered.resolve();
						if (!await proceed.promise) throw rollback;
					}
					const result = await client.query(sql,values);
					if (sql.startsWith('SELECT public.p1_publish_final(')) finalPublication = result.rows[0]?.published;
					if (sql.includes('INSERT INTO "TrainingEvidenceEvent"') && result.rowCount) awardWritten = true;
					if (sql.includes('INSERT INTO "ParticipationListVersion"') && result.rowCount) officialWritten = true;
					const requestWrite = /INSERT INTO "(ManagedRequest|ManagedRequestEvidence|ManagedRequestDecision)"/.exec(sql);
					if (requestWrite && result.rowCount) requestWrites.add(requestWrite[1]);
					return result;
				},
				release:client.release.bind(client),
			} as PoolClient;
		} },
		requestWrites,
		async verify<T>(work: Promise<T>, during: (finalPublication: boolean | undefined, awardWritten: boolean, officialWritten: boolean) => Promise<void>, commit: boolean) {
			try {
				await Promise.race([entered.promise,work.then(() => assert.fail('The command did not reach its commit boundary'))]);
				await during(finalPublication,awardWritten,officialWritten);
				proceed.resolve(commit);
				if (commit) return await work;
				await assert.rejects(work,rollback);
			} finally {
				proceed.resolve(false);
				await work.catch(() => undefined);
			}
		},
	};
}

function shortLock(pool: Pool) {
	return { connect:async () => {
		const db = await pool.connect();
		return {
			query:async (sql: string,values?: unknown[]) => {
				if (sql !== 'BEGIN') return db.query(sql,values);
				const result = await db.query(sql);
				await db.query("SET LOCAL lock_timeout='150ms'");
				return result;
			},
			release:db.release.bind(db),
		} as PoolClient;
	} };
}

async function heldFinalizerFirst(runtime: Pool, subject: { student: string; semester: number }, writer: () => Promise<unknown>) {
	const finalizer = beforeCommit(runtime);
	const held = await finalizer.verify(advanceTrainingScoreLifecycle(finalizer.pool,subject,true),async published => {
		assert.equal(published,undefined);
		await assert.rejects(writer,{ code:'55P03' });
	},true);
	assert.equal(held,'final_readiness_incomplete');
}

/** Run only with the named fixture already committed to the disposable database. */
export async function verifyP1LifecycleConcurrency(owner: Pool, connectionString: string, fixture: {
	student: string; semester: number; activity: string; manager: string; token: string;
	awardDraft: { previewId: string; revision: number };
	archivedSemester: string;
	requests?: { student: string; activity: string };
}) {
	const url = new URL(connectionString);
	assert.deepEqual([url.hostname,url.port,url.pathname,url.username],['127.0.0.1','15434','/myHCMUS','app_runtime']);
	const runtime = new Pool({ connectionString });
	try {
		const { student,semester,activity,manager,token } = fixture;
		assert.deepEqual((await runtime.query(`SELECT current_user AS role,session_user AS login,
			public.p1_activity_review($1) AS unsigned FROM pg_roles WHERE rolname=current_user AND NOT rolbypassrls AND NOT rolsuper`,
			[activity])).rows,[{ role:'app_runtime',login:'app_runtime',unsigned:null }]);
		await assert.rejects(runtime.query("SELECT public.p1_close_activity($1,$2,'{}',ARRAY[$3]::text[])",[activity,token,student]),{ code:'42501' });
		await assert.rejects(runtime.query("SELECT public.p1_publish_final($1,$2,'x','{}','[]','{}','x','[]')",[student,semester]),{ code:'42501' });
		const closure = new ActivityScoringClosure(runtime);
		const confirmAward = (pool: Pick<Pool,'connect'>) => new TrainingEvidenceReviewService(pool,reviewedEvidencePublication())
			.confirm(manager,fixture.awardDraft.previewId,fixture.awardDraft.revision,'p1-raced-award',['1'],false);
		const evidenceCount = async () => (await owner.query<{ count: number }>(`SELECT count(*)::int AS count
			FROM "TrainingEvidenceState" WHERE activity_id=$1 AND student_user_id=$2`,[activity,student])).rows[0].count;
		const updateAssessment = (db: Pick<PoolClient,'query'>) => db.query(`UPDATE "TrainingAssessmentContext"
			SET verified_at=verified_at+interval '1 millisecond' WHERE student_user_id=$1 AND semester_id=$2`,[student,semester]);
		const updateSchedule = (db: Pick<PoolClient,'query'>) => db.query(`UPDATE "ActivitySchedule"
			SET starts_at=starts_at-interval '1 minute' WHERE activity_id=$1`,[activity]);
		const state = async () => (await owner.query(`SELECT
			(SELECT count(*)::int FROM "TrainingScoreActivityClosure" WHERE activity_id=$3) AS closures,
			(SELECT count(*)::int FROM "TrainingScoreResult" WHERE student_user_id=$1 AND semester_id=$2 AND stage='final') AS finals,
			(SELECT count(*)::int FROM "Notification" n JOIN "NotificationDelivery" d USING (notification_id)
			  WHERE n.recipient_user_id=$1 AND n.event_key='training-score-final:'||$2::text) AS notices`,
			[student,semester,activity])).rows[0];
		async function expectBarrier(write: (db:PoolClient)=>Promise<unknown>) {
			await assert.rejects(withTransaction(owner,async db => {
				await db.query("SET LOCAL lock_timeout='100ms'");
				await write(db);
			}),{ code:'55P03' });
		}
		const version = async () => (await owner.query<{ version: number }>(
			'SELECT max(version) AS version FROM "ParticipationListVersion" WHERE activity_id=$1',[activity])).rows[0].version;
		const { rows:[member] } = await owner.query<{ schedule_id:string; registration_id:string }>(
			'DELETE FROM "AttendanceListMember" WHERE activity_id=$1 AND student_id=$2 RETURNING schedule_id,registration_id',[activity,student]);
		const current = await withTransaction(runtime,async db => {
			await attendanceAccess(db,manager,activity,false);
			return readOfficialParticipationReview(db,activity,'approved_binding',true,false,normalActivityEligibility,false,manager);
		});
		assert.equal(current.participants.length,0);
		await heldFinalizerFirst(runtime,{ student,semester },() =>
			new ParticipationVerificationService(shortLock(runtime),'approved_binding',normalActivityEligibility)
				.confirm(manager,activity,'"'+current.revision+'"',true));
		const attendanceWriter = beforeCommit(runtime);
		const verification = new ParticipationVerificationService(attendanceWriter.pool,'approved_binding',normalActivityEligibility);
		await attendanceWriter.verify(verification.confirm(manager,activity,'"'+current.revision+'"',true),
			async (_publication,_award,officialWritten) => {
				assert.equal(officialWritten,true,'The UC21 change must be written before forced rollback');
				assert.equal(await version(),1);
				assert.equal(await advanceTrainingScoreLifecycle(runtime,{ student,semester },true),'contended');
				await assert.rejects(closure.confirm(manager,activity,token,[student]),{ code:'55P03' });
			},false);
		assert.equal(await version(),1);
		await owner.query('INSERT INTO "AttendanceListMember"(activity_id,student_id,schedule_id,registration_id) VALUES ($1,$2,$3,$4)',
			[activity,student,member.schedule_id,member.registration_id]);
		const awardWriter = beforeCommit(runtime);
		await awardWriter.verify(confirmAward(awardWriter.pool),async (_publication,awardWritten) => {
			assert.equal(awardWritten,true);
			assert.equal(await evidenceCount(),0);
			assert.equal(await advanceTrainingScoreLifecycle(runtime,{ student,semester },true),'contended');
			await assert.rejects(closure.confirm(manager,activity,token,[student]),{ code:'55P03' });
		},false);
		assert.equal(await evidenceCount(),0);
		await withTransaction(owner,async db => {
			await updateAssessment(db);
			await assert.rejects(closure.confirm(manager,activity,token,[student]),{ status:409 });
			assert.equal(await advanceTrainingScoreLifecycle(runtime,{ student,semester },true),'contended');
			assert.deepEqual(await state(),{ closures:0,finals:0,notices:0 });
		});
		const closing = beforeCommit(runtime);
		let waitingAward: Promise<unknown> | undefined;
		await closing.verify(new ActivityScoringClosure(closing.pool).confirm(manager,activity,token,[student]),
			async () => {
				const reached = Promise.withResolvers<void>();
				const waitingPool = { connect:async () => {
					const db = await runtime.connect();
					return {
						query:async (sql:string,values?:unknown[]) => {
							if (sql === 'BEGIN') {
								const result = await db.query(sql);
								await db.query("SET LOCAL statement_timeout='5s'");
								return result;
							}
							if (sql.includes('FROM "Activity"') && sql.includes('FOR UPDATE')) reached.resolve();
							return db.query(sql,values);
						},
						release:db.release.bind(db),
					} as PoolClient;
				} };
				waitingAward = assert.rejects(confirmAward(waitingPool),{ code:'23514',constraint:'p1_activity_closed' });
				await Promise.race([reached.promise,waitingAward.then(() => assert.fail('UC22 finished before locking the Activity'))]);
				await expectBarrier(updateSchedule);
			},true);
		assert.ok(waitingAward);
		await waitingAward;
		assert.equal(await evidenceCount(),0);
		assert.deepEqual(await state(),{ closures:1,finals:0,notices:0 });
		await assert.rejects(updateSchedule(owner),{ code:'23514',constraint:'p1_activity_closed' });
		await assert.rejects(owner.query('DELETE FROM "AttendanceListMember" WHERE activity_id=$1 AND student_id=$2',[activity,student]),
			{ code:'23514',constraint:'p1_activity_closed' });
		assert.equal((await closure.confirm(manager,activity,token,[student])).status,'closed');

		const insertLegacyScore = (db:PoolClient) => db.query(`WITH criterion AS (
			INSERT INTO "ScoreCriterion"(code,name) VALUES ('P1-LEGACY','P1 legacy fixture') RETURNING criterion_id
		), version AS (
			INSERT INTO "ScoringPolicyVersion"(criterion_id,semester_id,activation_at,activated_at,weight,min_points,max_points,semester_cap)
			SELECT criterion_id,$2,now()-interval '2 days',now()-interval '2 days',1,0,20,20 FROM criterion
			RETURNING criterion_id,semester_id,policy_version_id
		), appeal AS (
			INSERT INTO "Appeal"(submitted_by_user_id,type,description,status,reviewed_by_user_id,response,reviewed_at)
			VALUES ($1,'recognition','P1 prior-term score','approved',$3,'Verified fixture',clock_timestamp()) RETURNING appeal_id
		), detail AS (
			INSERT INTO "RecognitionRequestDetail"(appeal_id,title,occurred_at,is_internal,category,target_semester_id)
			SELECT appeal_id,'P1 prior-term score',now(),false,'other',$2 FROM appeal RETURNING appeal_id,title,occurred_at
		), recognized AS (
			INSERT INTO "Recognition"(appeal_id,student_user_id,title,occurred_at,semester_id,criterion_id,policy_version_id,verified_by_user_id)
			SELECT appeal_id,$1,title,occurred_at,semester_id,criterion_id,policy_version_id,$3 FROM detail CROSS JOIN version
			RETURNING recognition_id,semester_id,criterion_id,policy_version_id
		)
		INSERT INTO "TrainingScore"(recognition_id,semester_id,criterion_id,policy_version_id,
			base_points,weighted_points,points_awarded,awarded_by_user_id)
		SELECT recognition_id,semester_id,criterion_id,policy_version_id,3,3,3,$3 FROM recognized`,[student,fixture.archivedSemester,manager]);
		const abortLegacy = new Error('Roll back the unprojected legacy score');
		await assert.rejects(withTransaction(owner,async db => {
			assert.equal((await insertLegacyScore(db)).rowCount,1);
			assert.equal(await advanceTrainingScoreLifecycle(runtime,{ student,semester },true),'contended');
			throw abortLegacy;
		}),abortLegacy);

		await withTransaction(owner,async db => {
			await updateAssessment(db);
			assert.equal(await advanceTrainingScoreLifecycle(runtime,{ student,semester },true),'contended');
			assert.deepEqual(await state(),{ closures:1,finals:0,notices:0 });
		});
		const rollingBack = beforeCommit(runtime);
		await rollingBack.verify(advanceTrainingScoreLifecycle(rollingBack.pool,{ student,semester },true),
			async published => {
				assert.equal(published,true,'The final row and notice must be written before forced rollback');
				assert.deepEqual(await state(),{ closures:1,finals:0,notices:0 });
				await expectBarrier(updateAssessment);
			},false);
		assert.deepEqual(await state(),{ closures:1,finals:0,notices:0 });
		const finalizing = beforeCommit(runtime);
		const result = await finalizing.verify(advanceTrainingScoreLifecycle(finalizing.pool,{ student,semester },true),
			async published => {
				assert.equal(published,true,'Reaching COMMIT does not establish final publication');
				await expectBarrier(updateAssessment);
				await expectBarrier(insertLegacyScore);
			},true);
		assert.equal(result,'final_published');
		const committedState = await state();
		assert.deepEqual(committedState,{ closures:1,finals:1,notices:1 },
			'Finalizer must persist final and notice before post-final mutation checks');
		assert.equal((await owner.query(`SELECT count(*)::int AS rows FROM "TrainingAssessmentContext"
			WHERE student_user_id=$1 AND semester_id=$2`,[student,semester])).rows[0].rows,1);
		await assert.rejects(updateAssessment(owner),{ code:'23514',constraint:'d2b_score_final' });
		await assert.rejects(owner.query(`INSERT INTO "ManagedRequest"(owner_id,kind,semester_id,external_category,external_subject,status)
			VALUES ($1,'external_recognition',$2,'fixture','New scoring obligation','pending_assignment')`,[student,semester]),
			{ code:'23514',constraint:'d2b_score_final' });
		await assert.rejects(owner.query(`UPDATE "Term" SET end_date=end_date+1 WHERE term_id=
			(SELECT term_id FROM "TrainingScoreStudentTerm" WHERE student_user_id=$1 AND semester_id=$2)`,[student,semester]),
			{ code:'23514',constraint:'d2b_score_final' });
		await assert.rejects(withTransaction(owner,async db => {
			await insertLegacyScore(db);
			await db.query('SET CONSTRAINTS p1_legacy_score_effect IMMEDIATE');
		}),{ code:'23514',constraint:'d2b_score_final',message:'Legacy score requires verified identity across finalized semesters' });
		assert.equal(await advanceTrainingScoreLifecycle(runtime,{ student,semester },true),'already_finalized');
		assert.deepEqual(await state(),{ closures:1,finals:1,notices:1 });
		assert.equal((await owner.query('UPDATE "Activity" SET title=title||$2 WHERE activity_id=$1',[activity,' metadata'])).rowCount,1);
		if (fixture.requests) await verifyRequestWriters(owner,runtime,{ ...fixture.requests,semester,manager });
	} finally {
		await runtime.end();
	}
}

async function verifyRequestWriters(owner: Pool, runtime: Pool, fixture: {
	student: string; semester: number; activity: string; manager: string;
}) {
	const { student,semester,activity,manager } = fixture;
	const term = String(semester);
	const { rows:[office] } = await owner.query<{ id: string }>(`SELECT organization_id::text AS id FROM "Organization"
		WHERE type='student_affairs_office' AND is_active ORDER BY organization_id LIMIT 1`);
	const faculty = new FacultyAuthority(office.id);
	// A testcase-only key for this disposable service composition.
	const requests = (pool: Pick<Pool,'connect'> = runtime) => normalRequests(pool as Pool,pool as Pool,faculty,'p1-request-race-fixture');
	const live = requests();
	const upload = { fileName:'p1-request.pdf',declaredMime:'application/pdf',bytes:PDF() };
	await owner.query(`INSERT INTO "FacultyAppealWindow"(faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id)
		VALUES ('SEED-FAC-IT',$1,clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour',$2)
		ON CONFLICT (faculty_id,scoring_semester_id) DO UPDATE SET opens_at=excluded.opens_at,closes_at=excluded.closes_at`,[semester,manager]);
	const final = () => advanceTrainingScoreLifecycle(runtime,{ student,semester },true);
	async function submit(type: 'activity_score_appeal'|'non_activity_score_appeal') {
		const target = type === 'activity_score_appeal' ? { activityId:activity } : { semesterId:term,policySubjectRef:'achievement:1.5' };
		const options = await live.appeals.options(student,type,target);
		assert.equal(options.availability,'ready');
		assert.ok(options.contextToken);
		const draftKey = 'p1-'+type;
		const staged = await live.evidence.stage(student,{ operation:'create',draftKey },draftKey,upload);
		const payload = {
			...target,draftKey,contextToken:options.contextToken,uploadHandles:[staged.original.handle],
			description:'Verified P1 request writer fixture',...(type === 'non_activity_score_appeal' && { claim:'missing' }),
		};
		await heldFinalizerFirst(runtime,{ student,semester },() =>
			requests(shortLock(runtime)).appeals.submit(student,draftKey,type,payload));
		const writer = beforeCommit(runtime);
		const filed = await writer.verify(requests(writer.pool).appeals.submit(student,draftKey,type,payload),async () => {
			assert.ok(writer.requestWrites.has('ManagedRequest'));
			assert.ok(writer.requestWrites.has('ManagedRequestEvidence'));
			assert.equal(await final(),'contended');
		},true);
		assert.ok(filed);
		assert.equal(filed.current.status,'pending_review');
		return filed.current;
	}
	const uc26 = await submit('activity_score_appeal');
	const uc33 = await submit('non_activity_score_appeal');
	const detail = await live.ownerReads.detail(student,uc33.requestId);
	assert.ok('editContextToken' in detail && detail.editContextToken && detail.revisions[0].evidence[0]?.evidenceId);
	const editUpload = await live.evidence.stage(student,{ operation:'edit',requestId:uc33.requestId },'p1-edit-upload',upload);
	const edit = {
		contextToken:detail.editContextToken,description:'Review the appended evidence',
		evidence:{ keepEvidenceIds:[],uploadHandles:[editUpload.original.handle] },
	};
	await heldFinalizerFirst(runtime,{ student,semester },() =>
		requests(shortLock(runtime)).mutations.mutate(student,uc33.requestId,'p1-request-edit',uc33.version,'edit',edit));
	const editing = beforeCommit(runtime);
	const edited = await editing.verify(requests(editing.pool).mutations.mutate(student,uc33.requestId,'p1-request-edit',uc33.version,'edit',edit),
		async () => {
			assert.ok(editing.requestWrites.has('ManagedRequestEvidence'));
			assert.equal(await final(),'contended');
		},true);
	assert.ok(edited);
	assert.equal((await live.ownerReads.detail(student,uc33.requestId)).revisions[0].description,edit.description);
	for (const item of [uc26,edited.current]) {
		const opened = await live.staff.decisions.open(manager,item.requestId,'p1-review-open-'+item.requestId,item.version,{ open:true });
		const rejecting = beforeCommit(runtime);
		const reject = (pool: Pick<Pool,'connect'>) => requests(pool).staff.decisions.act(manager,item.requestId,'p1-review-reject-'+item.requestId,
			opened.receipt.current.version,{ action:'reject',disposition:'ordinary_rejection',reason:'Reviewed the scoring evidence' });
		await heldFinalizerFirst(runtime,{ student,semester },() => reject(shortLock(runtime)));
		await rejecting.verify(reject(rejecting.pool),async () => {
			assert.ok(rejecting.requestWrites.has('ManagedRequestDecision'));
			assert.equal(await final(),'contended');
		},false);
		assert.equal((await live.ownerReads.detail(student,item.requestId)).request.status,'under_review');
		const result = await reject(runtime);
		assert.equal(result.current.status,'rejected');
	}
	await owner.query(`UPDATE "FacultyAppealWindow" SET opens_at=clock_timestamp()-interval '24 hours',
		closes_at=clock_timestamp()-interval '1 hour',version=version+1
		WHERE faculty_id='SEED-FAC-IT' AND scoring_semester_id=$1`,[semester]);
	const closure = new ActivityScoringClosure(runtime);
	const review = await closure.review(manager,activity);
	assert.equal(review.status,'ready');
	assert.ok('reviewToken' in review);
	await closure.confirm(manager,activity,review.reviewToken,[student]);
	assert.equal(await final(),'final_published');
	assert.equal((await live.appeals.options(student,'activity_score_appeal',{ activityId:activity })).availability,'closed');
	assert.equal((await live.appeals.options(student,'non_activity_score_appeal',{
		semesterId:term,policySubjectRef:'achievement:1.5',
	})).availability,'closed');
	await assert.rejects(live.evidence.stage(student,{ operation:'edit',requestId:uc33.requestId },'p1-post-final-evidence',upload),
		{ code:'INVALID_STATE' });
}
