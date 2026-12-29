import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool, type PoolClient } from 'pg';
import { withTransaction } from '../../src/repositories/AdminAudit.ts';
import { bindRequestScoringScope, bindTrainingScoreLifecycleScope } from '../../src/repositories/PrivateScoringScope.ts';
import { addRequestAssignment } from '../../src/repositories/RequestAssignmentRepository.ts';
import { hasCompleteScoringInventory } from '../../src/repositories/ScoringInventory.ts';
import { readBoundDeclarativeTrainingPolicy } from '../../src/repositories/TrainingPolicyRepository.ts';
import { advanceRequest, currentRequestAssignment, readManagedRequest, type RequestSubject } from '../../src/repositories/RequestWorkflowRepository.ts';
import { normalActivityEligibility } from '../../src/services/ActivityEligibilityEvidence.ts';
import { ActivityAppealApproval, type ActivityAppealCommand } from '../../src/services/ActivityAppealApproval.ts';
import { FacultyAuthority } from '../../src/services/FacultyAuthority.ts';
import { FacultyAuthorityPublisher } from '../../src/services/FacultyAuthorityPublisher.ts';
import { attendanceAccess } from '../../src/services/Function7Access.ts';
import { OwnedTrainingPolicyScoreService, readAuthoritativeTrainingScore } from '../../src/services/OwnedTrainingPolicyScore.ts';
import { NonActivityAppealApproval, type NonActivityAppealCommand, type NonActivityProofReview } from '../../src/services/NonActivityAppealApproval.ts';
import { ParticipationVerificationService, readOfficialParticipationReview } from '../../src/services/ParticipationVerificationService.ts';
import { RecognitionApproval, type RecognitionCommand } from '../../src/services/RecognitionApproval.ts';
import { RequestEvidenceService } from '../../src/services/RequestEvidenceService.ts';
import { RequestWorkflowService } from '../../src/services/RequestWorkflowService.ts';
import { reviewedEvidencePublication } from '../../src/services/TrainingAssessmentPublisher.ts';
import { TrainingEvidenceLifecycle } from '../../src/services/TrainingEvidenceLifecycle.ts';
import { TrainingEvidenceReviewService } from '../../src/services/TrainingEvidenceReview.ts';
import type { PolicyProofInput } from '../../src/services/TrainingEvidenceProof.ts';
import { reviewedOccurrenceRef } from '../../src/services/TrainingPolicyOccurrence.ts';
import { advanceTrainingScoreLifecycle } from '../../src/services/TrainingScoreLifecycle.ts';
import { PDF } from './fileBytes.ts';
import type { seedSyntheticDb03Projections } from './declarativeScoreSeed.ts';

type Runtime = Pick<Pool, 'connect'>;
type Term = { id: string; policyKey: string; packageDigest: string; populationRef: string };
type Projections = Awaited<ReturnType<typeof seedSyntheticDb03Projections>>;
const identitySql = 'SELECT pg_backend_pid() AS pid, current_user AS role, session_user AS login';
type Identity = { pid: number; role: string; login: string };
const expectedLogin = { role:'app_runtime', login:'app_runtime' };
const raceStudents = ['early-direct','late-direct','early-recognition','late-recognition'].map(name => 'r7a-'+name);
export const mixedPolicyStudents = [...raceStudents,'r7a-inventory','r7a-direct-before-appeal','r7a-appeal-before-direct',
	'r7a-native-before-appeal','r7a-appeal-before-native','r7a-survey','r7a-opaque-history'];

// Like P1's beforeCommit helper, pause the service at its transaction boundary.
// The contender and observer keep their own physical connections throughout.
function observedWriter(runtime: Pool, pause: boolean) {
	const backend = Promise.withResolvers<Identity>();
	const commit = Promise.withResolvers<void>();
	const release = Promise.withResolvers<boolean>();
	const rollback = new Error('R7A forced rollback before commit');
	const pool: Runtime = { connect:async () => {
		const client = await runtime.connect();
		return {
			query:async (sql: string, values?: unknown[]) => {
				if (sql === 'COMMIT') {
					commit.resolve();
					if (pause && !await release.promise) throw rollback;
				}
				const result = await client.query(sql,values);
				if (sql === 'BEGIN') {
					await client.query("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='8s'");
					backend.resolve((await client.query<Identity>(identitySql)).rows[0]);
				}
				return result;
			},
			release:client.release.bind(client),
		} as PoolClient;
	} };
	return { pool, backend:backend.promise, commit:commit.promise, release:release.resolve, rollback };
}

async function beforeEnd<T>(boundary: Promise<T>, work: Promise<unknown>, description: string) {
	const abort = new AbortController();
	try {
		return await Promise.race([boundary,
			work.then(() => assert.fail(description + ' completed early')),
			delay(8000,undefined,{ signal:abort.signal }).then(() => assert.fail(description + ' timed out'))]);
	} finally { abort.abort(); }
}

async function observeContention(observer: PoolClient, holder: Identity, waiter: Identity) {
	const identity = (await observer.query<Identity>(identitySql)).rows[0];
	for (const { role,login } of [holder,waiter,identity]) assert.deepEqual({ role,login },expectedLogin);
	assert.equal(new Set([holder.pid,waiter.pid,identity.pid]).size,3);
	const deadline = Date.now() + 3500;
	do {
		const { rows:[row] } = await observer.query<{ blockers: number[]; locks: string[] }>(`
			SELECT pg_blocking_pids($1) AS blockers,
				ARRAY(SELECT locktype FROM pg_locks WHERE pid=$1 AND NOT granted ORDER BY locktype) AS locks`,[waiter.pid]);
		if (row.blockers.includes(holder.pid)) {
			assert.ok(row.locks.length);
			return { holder,waiter,observer:identity,...row };
		}
		await delay(20);
	} while (Date.now() < deadline);
	assert.fail('The contender never waited on the first writer');
}

export async function mixedPolicyAcceptance(t: TestContext, owner: Pool, connectionString: string, fixture: {
	terms: [Term,Term]; projections: [Projections,Projections];
	referenceActivity: string; baseActivity: string; additionalActivity: string;
	activityManager: string; appealActivities: string[]; surveyActivities: [string,string]; admin: string;
}) {
	const runtime = new Pool({ connectionString, connectionTimeoutMillis:5000, max:5 });
	const observer = await runtime.connect();
	t.after(async () => { observer.release(); await runtime.end(); });
	const faculty = 'SEED-FAC-IT';
	const activityManager = fixture.activityManager;
	const [directManager, requestManager] = ['r7a-direct-manager','r7a-request-manager'];
	const managers = [directManager,requestManager];
	const ruleKey = '5.3.team-or-award';
	const group = '5.3';
	const { terms,admin } = fixture;
	const { officeId,category } = await withTransaction(owner,async db => {
		const { rows:[office] } = await db.query<{ id:string }>(`INSERT INTO "Organization"(name,type)
			VALUES ('R7A synthetic Student Affairs','student_affairs_office') RETURNING organization_id::text AS id`);
		await db.query(`INSERT INTO "User"(user_id,email,password_hash,full_name,is_active,must_change_password)
			SELECT id,id||'@example.invalid','unused',id,true,false FROM unnest($1::text[]) id`,[managers]);
		await db.query(`INSERT INTO "Manager"(user_id) SELECT unnest($1::text[])`,[managers]);
		await db.query(`INSERT INTO "UserRole"(user_id,role_id,granted_by_user_id)
			SELECT id,role_id,$2 FROM unnest($1::text[]) id CROSS JOIN "Role" WHERE code='manager'`,[managers,admin]);
		await db.query(`INSERT INTO "OrganizationMember"(organization_id,user_id,responsibility,starts_at)
			SELECT $1,id,'R7A fixture',now()-interval '1 day' FROM unnest($2::text[]) id`,[office.id,managers]);
		await db.query(`INSERT INTO "UserPermission"(user_id,permission_id)
			SELECT id,permission_id FROM unnest($1::text[]) id CROSS JOIN "Permission"
			WHERE code IN ('score.submit','appeal.review') ON CONFLICT DO NOTHING`,[managers]);
		await db.query(`INSERT INTO "UserPermission"(user_id,permission_id)
			SELECT id,permission_id FROM unnest($1::text[]) id CROSS JOIN "Permission"
			WHERE code IN ('score.read_own','appeal.submit') ON CONFLICT DO NOTHING`,[mixedPolicyStudents]);
		const { rows:[activity] } = await db.query<{ category:string }>(
			'SELECT category_id::text AS category FROM "Activity" WHERE activity_id=$1',[fixture.referenceActivity]);
		return { officeId:office.id,category:activity.category };
	});
	const authority = new FacultyAuthority(officeId);
	const publisher = new FacultyAuthorityPublisher(owner,{ managerAssignments:new Set([admin]),academicFacts:new Set([admin]) },officeId);
	const publication = { actor:admin,source:'r7a-disposable',reason:'Synthetic R7A authority' };
	for (const manager of managers) {
		await publisher.managerAssignment({ ...publication,manager,faculty,revoke:false,expectedRevision:0 });
	}
	for (const student of mixedPolicyStudents) {
		for (const term of terms) {
			if (student === mixedPolicyStudents[3] && term === terms[0]) {
				// The pinned finality calendar requires a roster certified during the original term.
				await owner.query(`INSERT INTO "StudentSemesterFaculty"
					(student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id,certified_at)
					SELECT $1,semester_id,$2,'r7a-historical-roster',$3,starts_at+1 FROM "Semester" WHERE semester_id=$4`,
					[student,faculty,admin,term.id]);
			} else {
				await publisher.certifySemester({ ...publication,student,semester:Number(term.id),faculty,expectedRevision:0 });
			}
		}
	}
	const occurrenceDates = new Map<string,string>();
	const sealed = new Map<string,Projections>();
	for (const [index,term] of terms.entries()) {
		const { rows:[{ instant }] } = await observer.query<{ instant:Date }>(`SELECT
			(starts_at+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AS instant FROM "Semester" WHERE semester_id=$1`,[term.id]);
		occurrenceDates.set(term.id,instant.toISOString());
		const bound = await readBoundDeclarativeTrainingPolicy(observer,term.id,term.populationRef);
		assert.equal(bound.kind,'resolved');
		assert.deepEqual([bound.binding.policyKey,bound.compiled.digest],[term.policyKey,term.packageDigest]);
		assert.deepEqual(bound.binding.db03Projections,fixture.projections[index]);
		sealed.set(term.id,fixture.projections[index]);
	}
	function projection(term: Term, rule: string) {
		const match = sealed.get(term.id)?.find(item => item.ruleKey === rule);
		assert.ok(match);
		return [match.policyVersionId,match.criterionId];
	}
	t.diagnostic(JSON.stringify({ terms,occurrenceDates:[...occurrenceDates],observer:(await observer.query(identitySql)).rows[0] }));
	const lifecycle = (pool: Runtime) => new TrainingEvidenceLifecycle(pool,{ ...reviewedEvidencePublication(),faculty:authority.scoreEvidence });
	const draft = (student: string, term: Term, occurrenceRef: string, issuer: string, expectedRevision = 0) =>
		lifecycle(runtime).createReview(directManager,{ kind:'faculty',facultyId:faculty,semesterId:term.id },[{
			rowId:'1',inputRows:[1],studentId:student,group,occurrenceRef,expectedRevision,
			reason:'Documented issuer and qualifying team membership',operation:expectedRevision ? 'correct' : 'confirm',
			entry:{ kind:'rule',ruleKey },policyProofInput:{
				ruleKey,packageDigest:term.packageDigest,populationRef:term.populationRef,lane:'non_activity',eligible:true,
				unit:{ kind:'occurrence',occurrenceKind:'reviewed_occurrence',occurrenceRef },achievementRef:reviewedOccurrenceRef(issuer),
				occurredAt:occurrenceDates.get(term.id),facts:{},
				source:{ kind:'manager_review',evidenceId:occurrenceRef,revision:String(expectedRevision+1) },
			},
		}]);
	const confirm = (pool: Runtime, review: Awaited<ReturnType<typeof draft>>) => lifecycle(pool).confirm(directManager,{
		reviewId:review.reviewId,revision:review.revision,confirmationKey:review.reviewId,rowIds:['1'],acknowledgeChanges:true,
	});
	const recognition = new RecognitionApproval(undefined,'r7a-test-decision-token',
		async (db,head,assignment) => await authority.reviewScope(db,assignment.managerId,assignment.scope,head) === 'allowed');
	const nonActivity = new NonActivityAppealApproval(runtime,{
		...reviewedEvidencePublication(),faculty:authority.scoreEvidence,
		subject:async (_db,input) => input.subjectRef === 'achievement:5.3'
			? { facultyId:faculty,group,ruleKeys:[ruleKey],newOccurrence:true,revision:'r7a-5.3' }
			: null,
	},'r7a-test-non-activity-token');
	const activityAppeal = new ActivityAppealApproval(
		(db,manager,scope) => authority.scoreActivityAppeal(db,manager,scope),'r7a-test-activity-token');
	const workflow = (pool: Runtime) => new RequestWorkflowService(pool,{
		recognitionApproval:recognition,nonActivityAppealApproval:nonActivity,activityAppealApproval:activityAppeal,
		bindScoringScope:bindRequestScoringScope,reviewScope:authority.reviewScope,
		authorizeFiling:async (_db,_student,input) => input.subject,authorizeEdit:async () => {},
		prepareReview:async () => ({}),
		routeInitial:async (db,head) => {
			const scope = head.activityId ? { kind:'activity' as const,id:head.activityId } : { kind:'faculty' as const,id:faculty };
			const manager = head.activityId ? activityManager : requestManager;
			const candidates = await authority.eligibleReviewers(db,scope);
			assert.ok(candidates?.includes(manager));
			await addRequestAssignment(db,head.id,manager,scope,'r7a_fixture');
			return advanceRequest(db,head,'pending_review');
		},
	});
	const custody = new RequestEvidenceService(runtime,undefined,true);
	const fileRequest = async (student: string, term: Term, key: string, subject: RequestSubject) => {
		const upload = await custody.stage(student,{ operation:'create',draftKey:key },'upload-'+key,
			{ fileName:'proof.pdf',declaredMime:'application/pdf',bytes:PDF() });
		const filed = (await workflow(runtime).file(student,key,{
			draftKey:key,semesterId:Number(term.id),contextToken:'r7a-fixture',
			subject,
			description:'Verified qualifying team membership',handles:[upload.original.handle],
		})).original;
		const manager = subject.kind === 'activity_score_appeal' ? activityManager : requestManager;
		await workflow(runtime).act(manager,filed.requestId,'open-'+key,filed.version,{ kind:'open' });
		return filed.requestId;
	};
	async function previewRequest<T>(publicId: string, preview: (db: PoolClient, request: {
		head: NonNullable<Awaited<ReturnType<typeof readManagedRequest>>>;
		assignment: NonNullable<Awaited<ReturnType<typeof currentRequestAssignment>>>;
		evidence: string;
	}) => Promise<T>) {
		return withTransaction(runtime,async db => {
			const head = await readManagedRequest(db,publicId);
			assert.ok(head);
			const assignment = await currentRequestAssignment(db,head.id);
			assert.ok(assignment);
			assert.ok(await bindRequestScoringScope(db,head,assignment,true));
			const { rows:[{ evidence }] } = await db.query<{ evidence:string }>(
				'SELECT evidence_id::text AS evidence FROM "ManagedRequestRevisionEvidence" WHERE request_id=$1 AND revision=$2',
				[head.id,head.revision]);
			return preview(db,{ head,assignment,evidence });
		});
	}
	const file = async (student: string, term: Term, key: string, issuer: string,
		selectedRule = ruleKey, facts: NonNullable<RecognitionCommand['recognitionProof']>['facts'] = {}, points = 15) => {
		const requestId = await fileRequest(student,term,key,{ kind:'external_recognition',category,subject:'External academic contest' });
		return previewRequest(requestId,async (db,{ head,assignment,evidence }) => {
			const command: Omit<RecognitionCommand,'decisionToken'> = {
				kind:'approve',recognition:true,rule:{ policyKey:term.policyKey,ruleKey:selectedRule },evidenceIds:[evidence],
				verificationBasis:'Verified issuer',entitlementBasis:'Verified team membership',ruleSelectionBasis:'Qualifying contest',
				occurrenceVerification:{ occurredAt:occurrenceDates.get(term.id)!,sourceReference:issuer,verificationBasis:'Issuer record' },
				recognitionProof:{ evidenceId:evidence,externalSubjectVerified:true,eligible:true,facts },
			};
			const preview = await recognition.preview(db,head,assignment,command);
			assert.equal(preview.points,points);
			return { head,requestId,command:{ ...command,decisionToken:preview.decisionToken } };
		});
	};
	const approve = (pool: Runtime, request: Awaited<ReturnType<typeof file>>) =>
		workflow(pool).act(requestManager,request.requestId,'approve',request.head.version,request.command);
	const snapshot = async (student: string, requestId: string) => (await owner.query(`
		SELECT
			(SELECT jsonb_agg(jsonb_build_array(s.record_id,s.semester_id,s.policy_key,s.current_revision,s.occurrence_ref,
				e.points,e.revision) ORDER BY s.record_id)
			 FROM "TrainingEvidenceState" s JOIN "TrainingEvidenceEvent" e USING (record_id)
			 WHERE s.student_user_id=$1) AS direct,
			(SELECT jsonb_agg(jsonb_build_array(e.score_id::text,s.semester_id,e.rule_key,e.occurrence_ref,s.points_awarded,
				s.policy_version_id::text,s.criterion_id::text,s.recognition_id::text) ORDER BY e.score_id)
			 FROM "RecognitionEntitlement" e JOIN "TrainingScore" s USING (score_id) WHERE e.student_id=$1) AS recognized,
			(SELECT jsonb_build_array(status,version,current_revision) FROM "ManagedRequest" WHERE request_id=$2) AS request,
			(SELECT jsonb_agg(jsonb_build_array(disposition,effect_ref,basis->'policyProof'))
			 FROM "ManagedRequestDecision" WHERE request_id=$2) AS decisions,
			(SELECT jsonb_agg(jsonb_build_array(m.revision,e.evidence_id::text,e.digest,p.evidence_id IS NOT NULL)
				ORDER BY m.revision,e.evidence_id) FROM "ManagedRequestRevisionEvidence" m
			 JOIN "ManagedRequestEvidence" e USING (request_id,evidence_id)
			 LEFT JOIN "ManagedRequestEvidencePayload" p USING (evidence_id) WHERE m.request_id=$2) AS evidence,
			(SELECT count(*)::int FROM "RequestReplayReceipt" WHERE request_id=$2) AS replays,
			(SELECT count(*)::int FROM "RequestNoticeCorrelation" WHERE request_id=$2) AS notices,
			(SELECT count(*)::int FROM "AuditLog" WHERE entity_type='ManagedRequest' AND entity_id=($2::bigint)::text
			 AND action='request.approve') AS approval_audits`,[student,requestId])).rows[0];
	const read = new OwnedTrainingPolicyScoreService(runtime,undefined,undefined,async (_db,_student,term) =>
		terms.find(item => item.id === term)?.populationRef ?? null);

	async function contend(check: TestContext, firstWrite: (pool: Runtime) => Promise<unknown>,
		secondWrite: (pool: Runtime) => Promise<unknown>, during: () => Promise<void>, rejected?: (error: unknown) => boolean) {
		const holder = observedWriter(runtime,true);
		const waiter = observedWriter(runtime,false);
		const first = firstWrite(holder.pool);
		let second: Promise<unknown> | undefined;
		try {
			await beforeEnd(holder.commit,first,'First writer');
			second = secondWrite(waiter.pool);
			void second.catch(() => undefined);
			const waiterId = await beforeEnd(waiter.backend,second,'Second writer');
			check.diagnostic(JSON.stringify(await observeContention(observer,await holder.backend,waiterId)));
			await during();
			holder.release(true);
			const result = await first;
			if (rejected) await assert.rejects(second,rejected);
			else await second;
			return result;
		} finally {
			holder.release(false);
			await Promise.allSettled(second ? [first,second] : [first]);
		}
	}
	async function rollbackAtCommit(write: (pool: Runtime) => Promise<unknown>, verify: () => Promise<void>) {
		const writer = observedWriter(runtime,true);
		const attempt = write(writer.pool);
		try {
			await beforeEnd(writer.commit,attempt,'Rollback writer');
			await verify();
			writer.release(false);
			await assert.rejects(attempt,writer.rollback);
			await verify();
		} finally {
			writer.release(false);
			await Promise.allSettled([attempt]);
		}
	}
	const errorCode = (code: string) => (error: unknown) =>
		error instanceof Error && 'code' in error && error.code === code;

	for (const [index, student] of raceStudents.entries()) {
		const directTerm = terms[index % 2];
		const recognitionTerm = terms[1 - index % 2];
		const directFirst = index < 2;
		await t.test(`R7A ${directFirst ? 'UC22' : 'UC25'} commits first, UC22 term ${directTerm.id}`,async race => {
			const issuer = 'R7A city federation contest ' + student;
			const review = await draft(student,directTerm,student+'-official-edition',issuer);
			assert.deepEqual([review.rows[0].points,review.rows[0].comparison?.reason],[15,null]);
			const request = await file(student,recognitionTerm,student,issuer.toUpperCase());
			const before = await snapshot(student,request.head.id);
			assert.deepEqual([before.direct,before.recognized,before.decisions,before.approval_audits],[null,null,null,0]);
			assert.deepEqual(before.evidence.map(([revision,id,,payload]:[number,string,string,boolean]) => [revision,id,payload]),
				[[1,request.command.evidenceIds[0],true]]);
			const writeDirect = (pool: Runtime) => confirm(pool,review);
			const writeRecognition = (pool: Runtime) => approve(pool,request);
			const winner = await contend(race,directFirst ? writeDirect : writeRecognition,directFirst ? writeRecognition : writeDirect,
				async () => assert.deepEqual(await snapshot(student,request.head.id),before),
				errorCode(directFirst ? 'ENTITLEMENT_CONFLICT' : 'EVIDENCE_CONFLICT'));
			const after = await snapshot(student,request.head.id);
			if (directFirst) {
				assert.equal(after.direct.length,1);
				assert.deepEqual(after.direct[0].slice(1),[Number(directTerm.id),directTerm.policyKey,1,student+'-official-edition',15,1]);
				assert.deepEqual({ ...after,direct:null },before);
				assert.deepEqual(await confirm(runtime,review),winner);
			} else {
				assert.equal(after.direct,null);
				assert.equal(after.recognized.length,1);
				assert.deepEqual(after.recognized[0].slice(1,5),[Number(recognitionTerm.id),ruleKey,reviewedOccurrenceRef(issuer),15]);
				assert.deepEqual(after.recognized[0].slice(5,7),projection(recognitionTerm,ruleKey));
				assert.deepEqual(after.request,['approved',request.head.version+1,request.head.revision]);
				assert.equal(after.decisions.length,1);
				assert.deepEqual(after.decisions[0].slice(0,2),['approved','recognition:'+after.recognized[0][7]]);
				assert.equal(after.decisions[0][2].packageDigest,recognitionTerm.packageDigest);
				assert.deepEqual([after.replays,after.notices,after.approval_audits],[before.replays+1,before.notices+1,1]);
				assert.ok(winner && typeof winner === 'object' && 'original' in winner);
				assert.deepEqual((await approve(runtime,request)).original,winner.original);
			}
			assert.deepEqual(await snapshot(student,request.head.id),after);
			const winnerTerm = directFirst ? directTerm : recognitionTerm;
			const loserTerm = directFirst ? recognitionTerm : directTerm;
			const winningItems = (await read.contributions(student,winnerTerm.id)).items;
			assert.deepEqual(winningItems.map(item => [item.ruleKey,item.rawPoints,item.effectivePoints,item.source]),
				[[ruleKey,'15','15',directFirst ? 'non_activity' : 'approved_recognition']]);
			assert.deepEqual((await read.contributions(student,loserTerm.id)).items,[]);
			race.diagnostic(JSON.stringify({ persisted:after,winningItems }));
		});
	}

	const student = mixedPolicyStudents[4];
	const [d1,d4] = terms;
	for (const [index, subject] of mixedPolicyStudents.slice(5,7).entries()) {
		const directFirst = index === 0;
		await t.test(`R7A ${directFirst ? 'UC22' : 'UC33'} commits first for the same D4 proof`,async check => {
			const issuer = 'R7A official team verification '+subject;
			const ref = reviewedOccurrenceRef(issuer)!;
			const review = await draft(subject,d4,ref,issuer);
			assert.equal(review.rows[0].comparison?.reason,null);
			const publicId = await fileRequest(subject,d4,subject,{
				kind:'non_activity_score_appeal',policySubject:'achievement:5.3',claim:'missing',
			});
			const preview = () => previewRequest(publicId,async (db,{ head,assignment,evidence }) => {
				const command: NonActivityProofReview = {
					evidenceIds:[evidence],verificationBasis:'Verified official team selection',
					recordChange:{ operation:'record_missing',value:{ kind:'rule',rule:{ policyKey:d4.policyKey,ruleKey } },
						occurrenceBasis:'Verified issuer and edition',occurrenceReference:issuer,
						policyProof:{ evidenceId:evidence,eligible:true,occurredAt:occurrenceDates.get(d4.id),
							achievementReference:issuer,facts:{} } },
				};
				const decision = await nonActivity.preview(db,head,assignment,command);
				return { head,command:{ ...command,decisionToken:decision.decisionToken },relatedResultRef:decision.relatedResultRef };
			});
			const initial = await preview();
			assert.equal(initial.relatedResultRef,undefined);
			const decide = (pool:Runtime,key:string,command:NonActivityAppealCommand) =>
				workflow(pool).act(requestManager,publicId,key,initial.head.version,command);
			const action = { ...initial.command,kind:'approve' as const };
			const before = await snapshot(subject,initial.head.id);
			const writeDirect = (pool: Runtime) => confirm(pool,review);
			const writeAppeal = (pool: Runtime) => decide(pool,'approve-appeal',action);
			if (!directFirst) await rollbackAtCommit(writeAppeal,async () => assert.deepEqual(await snapshot(subject,initial.head.id),before));
			await contend(check,directFirst ? writeDirect : writeAppeal,directFirst ? writeAppeal : writeDirect,
				async () => assert.deepEqual(await snapshot(subject,initial.head.id),before),
				errorCode(directFirst ? 'PRECONDITION_FAILED' : 'EVIDENCE_CONFLICT'));
			const after = await snapshot(subject,initial.head.id);
			assert.equal(after.direct.length,1);
			assert.deepEqual(after.direct[0].slice(1),[Number(d4.id),d4.policyKey,1,ref,15,1]);
			assert.equal(after.recognized,null);
			if (directFirst) {
				assert.deepEqual({ ...after,direct:null },before);
				const refreshed = await preview();
				assert.ok(refreshed.relatedResultRef);
				const reflected = await decide(runtime,'already-reflected',{
					...refreshed.command,kind:'already_reflected',reason:'Matches the effective direct award',
					relatedResultRef:refreshed.relatedResultRef,
				});
				assert.equal(reflected.current.status,'rejected');
				const stored = await snapshot(subject,initial.head.id);
				assert.deepEqual(stored.direct,after.direct);
				assert.deepEqual(stored.decisions.map((decision:unknown[]) => decision.slice(0,2)),[['already_reflected',null]]);
			} else {
				assert.deepEqual(after.request,['approved',initial.head.version+1,initial.head.revision]);
				assert.equal(after.decisions.length,1);
				assert.equal(after.decisions[0][0],'approved');
				assert.ok(after.decisions[0][1].includes(after.direct[0][0]));
				assert.deepEqual([after.replays,after.notices,after.approval_audits],[before.replays+1,before.notices+1,1]);
				assert.equal((await decide(runtime,'approve-appeal',action)).replayed,true);
				assert.deepEqual(await snapshot(subject,initial.head.id),after);
			}
			assert.deepEqual((await read.contributions(subject,d4.id)).items.map(item => [item.ruleKey,item.rawPoints]),
				[[ruleKey,'15']]);
			if (!directFirst) {
				await publisher.certifySemester({ ...publication,student:subject,semester:Number(d4.id),
					faculty:'SEED-FAC-MCS',expectedRevision:1 });
				assert.deepEqual(await withTransaction(runtime,db => authority.semesterFaculty(db,subject,d4.id)),
					{ kind:'verified',facultyId:'SEED-FAC-MCS',revision:2 });
				await assert.rejects(decide(runtime,'approve-appeal',action),{ status:404,code:'NOT_FOUND' });
				assert.deepEqual(await snapshot(subject,initial.head.id),after);
				check.diagnostic('Certified faculty transfer to SEED-FAC-MCS revision 2 denied the original exact replay');
			}
			check.diagnostic(JSON.stringify(await snapshot(subject,initial.head.id)));
		});
	}

	const verified = <T,>(value:T) => ({ status:'verified' as const,value });
	const activityReview = new TrainingEvidenceReviewService(runtime,reviewedEvidencePublication());
	const verification = (pool: Runtime) => new ParticipationVerificationService(pool,'approved_binding',normalActivityEligibility);
	const activityRevision = async (activity: string) => {
		const preview = await withTransaction(runtime,async db => {
			await attendanceAccess(db,activityManager,activity,false);
			return readOfficialParticipationReview(db,activity,'approved_binding',true,false,normalActivityEligibility,false,activityManager);
		});
		assert.deepEqual(preview.blockers,[]);
		return '"' + preview.revision + '"';
	};
	const verifyActivity = async (activity: string) =>
		verification(runtime).confirm(activityManager,activity,await activityRevision(activity),true);
	async function activityProof(activity: string, proof: PolicyProofInput, expectedPoints: string | null) {
		const scope = { kind:'activity' as const,activityId:activity,semesterId:d1.id };
		const preview = await activityReview.create(activityManager,scope,[{
			studentNumber:student,groupKey:proof.ruleKey.split('.').slice(0,2).join('.'),reason:'Verified official source',policyProof:proof,
		}],proof.lane === 'base_activity' ? 'base_activity' : 'reviewed_activity');
		assert.equal(preview.items[0].disposition,'ready');
		assert.equal(preview.items[0].proposedPoints,expectedPoints);
		return (await activityReview.confirm(activityManager,preview.previewId,preview.revision,preview.previewId,['1'],true)).items[0].record;
	}

	for (const [index,activity] of fixture.appealActivities.entries()) {
		const subject = mixedPolicyStudents[7+index];
		const nativeFirst = index === 0;
		await t.test(`R7A ${nativeFirst ? 'UC21' : 'UC26'} commits first for the same D4 Base claim`,async check => {
			const donation = '4.2.blood-donation';
			const prove = async (eligible:boolean,recordId?:string) => {
				const preview = await activityReview.create(activityManager,{ kind:'activity',activityId:activity,semesterId:d4.id },[{
					studentNumber:subject,groupKey:'4.2',reason:'Verified activity certificate',
					...(recordId ? { action:'correct',recordId,expectedRevision:1 } : {}),
					policyProof:{
						ruleKey:donation,packageDigest:d4.packageDigest,populationRef:d4.populationRef,lane:'base_activity',eligible:true,
						unit:{ kind:'occurrence',occurrenceKind:'donation',occurrenceRef:activity },
						facts:{ 'donation.successful':verified(true),'donation.certificateVerified':verified(eligible) },
						source:{ kind:'manager_review',evidenceId:subject,revision:recordId ? '2' : '1' },
					},
				}],'base_activity');
				assert.equal(preview.items[0].disposition,'ready');
				return (await activityReview.confirm(activityManager,preview.previewId,preview.revision,preview.previewId,['1'],true)).items[0].record;
			};
			const original = await prove(false);
			await verifyActivity(activity);
			const { rows:[{ registrationId }] } = await owner.query<{ registrationId:string }>(
				'SELECT registration_id::text AS "registrationId" FROM "Registration" WHERE activity_id=$1 AND user_id=$2',[activity,subject]);
			const publicId = await fileRequest(subject,d4,subject,{ kind:'activity_score_appeal',activityId:activity,registrationId,
				baseAwardSubject:JSON.stringify([d4.policyKey,donation]) });
			await prove(true,original.recordId);
			const compare = () => previewRequest(publicId,async (db,{ head,assignment,evidence }) =>
				({ head,evidence,decision:await activityAppeal.review(db,head,assignment) }));
			const initial = await compare();
			assert.ok(initial.decision.decisionToken);
			const decide = (pool:Runtime,key:string,action:ActivityAppealCommand) =>
				workflow(pool).act(activityManager,publicId,key,initial.head.version,action);
			const action = { kind:'approve' as const,decisionToken:initial.decision.decisionToken,
				evidenceIds:[initial.evidence],verificationBasis:'Verified certificate after official correction' };
			const etag = await activityRevision(activity);
			const writeNative = (pool:Runtime) => verification(pool).confirm(activityManager,activity,etag,true);
			const writeAppeal = (pool:Runtime) => decide(pool,'approve-activity',action);
			const activityState = async () => (await owner.query(`
				SELECT (SELECT jsonb_agg(jsonb_build_array(c.score_id::text,c.origin,p.registration_id::text,
					t.points_awarded,t.semester_id,l.policy_key,l.rule_key))
					FROM "ActivityScoreAwardClaim" c JOIN "TrainingScore" t USING (score_id)
					JOIN "Participation" p USING (participation_id)
					JOIN "TrainingScoreRuleLink" l USING (score_id)
					WHERE c.activity_id=$1 AND c.student_id=$2) AS claims,
				(SELECT array_agg(version ORDER BY version) FROM "ParticipationListVersion" WHERE activity_id=$1) AS versions,
				(SELECT count(*)::int FROM "AuditLog" WHERE entity_id=$1 AND action='participation.list.confirm') AS official_audits,
				(SELECT count(*)::int FROM "ParticipationConfirmationReplay" WHERE activity_id=$1) AS official_replays`,
				[activity,subject])).rows[0];
			const before = await activityState();
			const originalRequest = await snapshot(subject,initial.head.id);
			assert.deepEqual(before,{ claims:null,versions:[1],official_audits:1,official_replays:1 });
			if (nativeFirst) await rollbackAtCommit(writeNative,async () => {
				assert.deepEqual(await activityState(),before);
				assert.deepEqual(await snapshot(subject,initial.head.id),originalRequest);
			});
			await contend(check,nativeFirst ? writeNative : writeAppeal,nativeFirst ? writeAppeal : writeNative,async () => {
				assert.deepEqual(await activityState(),before);
				assert.deepEqual(await snapshot(subject,initial.head.id),originalRequest);
			},errorCode('PRECONDITION_FAILED'));
			const persisted = await activityState();
			assert.equal(persisted.claims.length,1);
			assert.deepEqual(persisted.claims[0].slice(1),[
				nativeFirst ? 'participation' : 'internal_appeal',registrationId,10,Number(d4.id),d4.policyKey,donation,
			]);
			if (nativeFirst) {
				assert.deepEqual(await snapshot(subject,initial.head.id),originalRequest);
				assert.deepEqual(persisted.versions,[1,2]);
				const refreshed = await compare();
				assert.ok(refreshed.decision.decisionToken && refreshed.decision.relatedResultRef);
				const reflected = await decide(runtime,'reflect-activity',{ ...action,kind:'already_reflected',
					decisionToken:refreshed.decision.decisionToken,relatedResultRef:refreshed.decision.relatedResultRef,
					reason:'The exact native Base award is effective' });
				assert.equal(reflected.current.status,'rejected');
				await writeNative(runtime);
			} else {
				const request = await snapshot(subject,initial.head.id);
				assert.deepEqual(request.request,['approved',initial.head.version+1,initial.head.revision]);
				assert.deepEqual(request.decisions[0].slice(0,2),['approved','activity-base:'+persisted.claims[0][0]]);
				assert.deepEqual([request.replays,request.notices,request.approval_audits],
					[originalRequest.replays+1,originalRequest.notices+1,1]);
				assert.deepEqual(persisted.versions,[1]);
				assert.equal((await writeAppeal(runtime)).replayed,true);
				await verifyActivity(activity);
			}
			const after = await activityState();
			assert.deepEqual(after,{ claims:persisted.claims,versions:[1,2],official_audits:2,official_replays:2 });
			assert.deepEqual((await read.contributions(subject,d4.id)).items.map(item => [item.ruleKey,item.rawPoints]),[[donation,'10']]);
			check.diagnostic(JSON.stringify({ after,request:await snapshot(subject,initial.head.id) }));
		});
	}

	await t.test('R7A D1 four-lane inventory, irrelevant correction and D4 term isolation',async check => {
		const common = { packageDigest:d1.packageDigest,populationRef:d1.populationRef,eligible:true };
		const base = await activityProof(fixture.baseActivity,{
			...common,ruleKey:'4.2.blood-donation',lane:'base_activity',
			unit:{ kind:'occurrence',occurrenceKind:'donation',occurrenceRef:fixture.baseActivity },
			achievementRef:reviewedOccurrenceRef('R7A verified blood donation certificate'),
			facts:{ 'donation.successful':verified(true),'donation.certificateVerified':verified(true) },
			source:{ kind:'manager_review',evidenceId:'verified-donation-certificate',revision:'1' },
		},null);
		await verifyActivity(fixture.baseActivity);
		const { rows:[baseClaim] } = await owner.query(`SELECT c.score_id::text AS id,c.origin,s.points_awarded::int AS points,
			s.semester_id,s.policy_version_id::text AS "policyVersionId",s.criterion_id::text AS "criterionId"
			FROM "ActivityScoreAwardClaim" c JOIN "TrainingScore" s USING (score_id)
			WHERE c.activity_id=$1 AND c.student_id=$2`,[fixture.baseActivity,student]);
		assert.deepEqual([baseClaim.origin,baseClaim.points,baseClaim.semester_id],['participation',10,Number(d1.id)]);
		assert.deepEqual([baseClaim.policyVersionId,baseClaim.criterionId],projection(d1,'4.2.blood-donation'));
		await verifyActivity(fixture.additionalActivity);
		const additional = await activityProof(fixture.additionalActivity,{
			...common,ruleKey:'5.2.other-prize',lane:'reviewed_activity',
			unit:{ kind:'occurrence',occurrenceKind:'prize',occurrenceRef:'r7a-official-second-place' },
			achievementRef:reviewedOccurrenceRef('R7A certified university prize'),
			facts:{ 'competition.prizeLevel':verified('second'),'event.organizingLevel':verified('university') },
			source:{ kind:'manager_review',evidenceId:'certified-competition-results',revision:'1' },
		},'3');
		const historic = await file(student,d1,'historical-recognition','R7A independent historical recognition');
		const recognitionReceipt = await approve(runtime,historic);
		const direct = await confirm(runtime,await draft(student,d1,'historical-reviewed','R7A historical team record'));
		const later = await draft(student,d4,'later-reviewed','R7A independent later team record');
		assert.equal(later.rows[0].comparison?.reason,null);
		const correction = await confirm(runtime,await draft(student,d1,'historical-reviewed','R7A historical team record',1));
		assert.equal(correction.rows[0].recordId,direct.rows[0].recordId);
		assert.equal(correction.rows[0].revision,2);
		const target = await confirm(runtime,later);
		for (const [key,issuer] of [['additional','R7A certified university prize'],
			['recognition','R7A independent historical recognition']]) {
			const overlapping = await draft(student,d4,'target-overlap-'+key,issuer);
			assert.equal(overlapping.rows[0].comparison?.reason,'CROSS_TERM_POLICY_REVIEW');
			await assert.rejects(confirm(runtime,overlapping),{ code:'EVIDENCE_CONFLICT' });
		}
		const source = await read.contributions(student,d1.id);
		const destination = await read.contributions(student,d4.id);
		assert.deepEqual([source.summary.policyKey,source.summary.provisionalTotal],[d1.policyKey,40]);
		assert.deepEqual([destination.summary.policyKey,destination.summary.provisionalTotal],[d4.policyKey,15]);
		assert.deepEqual(source.items.map(item => [item.ruleKey,item.rawPoints,item.source]).sort(),
			[['4.2.blood-donation','10','base_award'],['5.2.other-prize','3','additional_award'],
				[ruleKey,'15','approved_recognition'],[ruleKey,'15','non_activity']]);
		assert.equal(new Set(source.items.map(item => item.contributionId)).size,4);
		assert.deepEqual(destination.items.map(item => [item.ruleKey,item.rawPoints,item.source]),[[ruleKey,'15','non_activity']]);
		assert.ok(!source.items.some(item => item.contributionId === destination.items[0].contributionId));
		const persisted = (await owner.query(`SELECT s.record_id,s.policy_key,s.semester_id,e.points,e.revision,
			e.entry->'policyProof'->>'packageDigest' AS digest
			FROM "TrainingEvidenceState" s JOIN "TrainingEvidenceEvent" e USING (record_id)
			WHERE s.student_user_id=$1 ORDER BY s.record_id,e.revision`,[student])).rows;
		for (const [id,term,points,revision] of [[base.recordId,d1,null,1],[additional.recordId,d1,3,1],
			[direct.rows[0].recordId,d1,15,2],[target.rows[0].recordId,d4,15,1]] as const) {
			assert.ok(persisted.some(row => row.record_id === id && row.policy_key === term.policyKey &&
				row.semester_id === Number(term.id) && row.points === points && row.revision === revision && row.digest === term.packageDigest));
		}
		const recognized = await snapshot(student,historic.head.id);
		assert.equal(recognized.decisions[0][2].packageDigest,d1.packageDigest);
		assert.equal(recognized.recognized[0][4],15);
		assert.deepEqual(recognized.recognized[0].slice(5,7),projection(d1,ruleKey));
		assert.equal(recognitionReceipt.current.status,'approved');
		await assert.rejects(owner.query('UPDATE "ActivityTrainingPolicy" SET semester_id=$2 WHERE activity_id=$1',
			[fixture.baseActivity,d4.id]),/Published activity policy bindings and score rule links are immutable/);
		assert.deepEqual((await owner.query(`SELECT semester_id,policy_key FROM "ActivityTrainingPolicy" WHERE activity_id=$1`,
			[fixture.baseActivity])).rows,[{ semester_id:Number(d1.id),policy_key:d1.policyKey }]);
		check.diagnostic(JSON.stringify({ baseClaim,persisted,recognized,source:source.items,target:destination.items }));
	});

	await t.test('R7A designated 2.2 is independent by semester and distinguishes confirmed zero from missing',async check => {
		const subject = mixedPolicyStudents[9];
		const surveyRule = '2.2.course-feedback';
		const award = async (term:Term,activity:string,completed:number,points:number) => {
			const proof = await activityReview.create(activityManager,{ kind:'activity',activityId:activity,semesterId:term.id },[{
				studentNumber:subject,groupKey:'2.2',reason:'Verified the designated survey attendance and course count',
				policyProof:{ ruleKey:surveyRule,lane:'base_activity',packageDigest:term.packageDigest,populationRef:term.populationRef,
					unit:{ kind:'semester' },eligible:true,source:{ kind:'manager_review',evidenceId:activity,revision:'1' },
					facts:{ 'academic.registeredCourses':verified(6),'academic.completedCourseFeedback':verified(completed),
						'academic.finalYear':verified(false) } },
			}],'base_activity');
			assert.equal(proof.items[0].disposition,'ready');
			await activityReview.confirm(activityManager,proof.previewId,proof.revision,proof.previewId,['1'],true);
			const etag = await activityRevision(activity);
			const first = await verification(runtime).confirm(activityManager,activity,etag,true);
			assert.deepEqual(await verification(runtime).confirm(activityManager,activity,etag,true),first);
			const { rows:[official] } = await owner.query(`
				SELECT version,snapshot#>'{confirmation,baseScores,0}' AS effect FROM "ParticipationListVersion"
				WHERE activity_id=$1`,[activity]);
			assert.deepEqual([official.version,official.effect.studentId,official.effect.points,official.effect.state],
				[1,subject,points,'effective']);
			return official;
		};
		const zero = await award(d1,fixture.surveyActivities[0],3,0);
		const missing = await read.contributions(subject,d4.id);
		assert.equal(missing.items.some(item => item.groupKey === '2.2'),false);
		const positive = await award(d4,fixture.surveyActivities[1],4,5);
		const scopes = await Promise.all(terms.map(term => read.contributions(subject,term.id)));
		assert.deepEqual(scopes.map(result => result.items.map(item => [item.ruleKey,item.rawPoints,item.state])),
			[[['2.2.confirmed-zero','0','confirmed_zero']],[[surveyRule,'5','included']]]);
		check.diagnostic(JSON.stringify({ zero,positive }));
	});

	await t.test('R7A a historical Recognition without an attributable source holds a D4 occurrence',async check => {
		const subject = mixedPolicyStudents[10];
		const pending = await draft(subject,d4,'otherwise-eligible','R7A verified new entry');
		assert.equal(pending.rows[0].comparison?.reason,null);
		// Deliberately use the legacy storage shape without a Recognition entitlement or decision.
		// This is a negative inventory fixture. The workflow awards in the other cases use the services.
		const { rows:[opaque] } = await owner.query(`
			WITH appeal AS (
				INSERT INTO "Appeal"(submitted_by_user_id,type,description,status,reviewed_by_user_id,response,reviewed_at)
				VALUES ($1,'recognition','Opaque historical fixture','approved',$2,'Archived source',now()) RETURNING appeal_id
			), legacy AS (
				INSERT INTO "Recognition"(appeal_id,student_user_id,title,occurred_at,semester_id,criterion_id,policy_version_id,verified_by_user_id)
				SELECT appeal.appeal_id,$1,'Opaque historical fixture',$4::timestamptz,v.semester_id,v.criterion_id,v.policy_version_id,$2
				FROM appeal CROSS JOIN (SELECT * FROM "ScoringPolicyVersion" WHERE semester_id=$3 ORDER BY policy_version_id LIMIT 1) v
				RETURNING recognition_id,semester_id,criterion_id,policy_version_id
			)
			INSERT INTO "TrainingScore"(recognition_id,semester_id,criterion_id,policy_version_id,base_points,weighted_points,
				points_awarded,awarded_by_user_id)
			SELECT recognition_id,semester_id,criterion_id,policy_version_id,3,3,3,$2 FROM legacy
			RETURNING score_id::text,recognition_id::text,semester_id,points_awarded::int`,
			[subject,requestManager,d1.id,occurrenceDates.get(d1.id)]);
		assert.deepEqual([opaque.semester_id,opaque.points_awarded],[Number(d1.id),3]);
		assert.equal(await hasCompleteScoringInventory(observer,[subject],['TrainingScore','RecognitionEntitlement']),false);
		assert.equal((await owner.query('SELECT FROM "RecognitionEntitlement" WHERE score_id=$1',[opaque.score_id])).rowCount,0);
		const after = await draft(subject,d4,'otherwise-eligible','R7A verified new entry');
		assert.ok(after.rows[0].comparison?.reason);
		await assert.rejects(confirm(runtime,pending),{ code:'EVIDENCE_CONFLICT' });
		await assert.rejects(confirm(runtime,after),{ code:'EVIDENCE_CONFLICT' });
		assert.equal((await owner.query('SELECT FROM "TrainingEvidenceState" WHERE student_user_id=$1',[subject])).rowCount,0);
		assert.deepEqual((await read.contributions(subject,d4.id)).items,[]);
		check.diagnostic(JSON.stringify({ opaque,comparison:after.rows[0].comparison }));
	});

	await t.test('R7A service-published final bytes and provenance survive a later conflicting D4 claim',async check => {
		const subject = mixedPolicyStudents[3];
		const target = { student:subject,semester:Number(d1.id) };
		const termId = await withTransaction(owner,async db => {
			const { rows:[program] } = await db.query<{ id:number }>(`INSERT INTO "Program"(code,name_vi,name_en,program_group)
				VALUES ('R7A_STD','R7A Standard','R7A Standard','dai_tra') RETURNING program_id AS id`);
			await db.query('UPDATE "Student" SET program_id=$2 WHERE user_id=$1',[subject,program.id]);
			const { rows:[year] } = await db.query<{ id:number }>(`INSERT INTO "AcademicYear"(code,start_date,end_date)
				SELECT '2100-2101',starts_at-30,ends_at+300 FROM "Semester" WHERE semester_id=$1 RETURNING academic_year_id AS id`,[d1.id]);
			const { rows:[calendar] } = await db.query<{ id:number }>(`INSERT INTO "TermCalendar"(academic_year_id,code,name_vi,name_en)
				VALUES ($1,'R7A_FINAL','R7A','R7A') RETURNING calendar_id AS id`,[year.id]);
			const { rows:[term] } = await db.query<{ id:number }>(`INSERT INTO "Term"
				(calendar_id,code,term_order,type,name_vi,name_en,aliases,start_date,end_date,conduct_evaluated)
				SELECT $2,'HK1',1,'regular','HK1','HK1','{}',starts_at,ends_at,true FROM "Semester" WHERE semester_id=$1
				RETURNING term_id AS id`,[d1.id,calendar.id]);
			await db.query('INSERT INTO "ProgramCalendar"(program_id,academic_year_id,calendar_id) VALUES ($1,$2,$3)',
				[program.id,year.id,calendar.id]);
			await db.query(`INSERT INTO "TrainingAssessmentContext"(student_user_id,semester_id,discipline,disability,suspended,
				expelled,evidence_ref,verified_by_user_id,handbook_status)
				VALUES ($1,$2,'none',false,false,false,'r7a-verified-assessment',$3,'temporary_leave')`,[subject,d1.id,activityManager]);
			return term.id;
		});
		const preliminary = await withTransaction(runtime,async db => {
			assert.ok(await bindTrainingScoreLifecycleScope(db,{ operation:'lifecycle_subject',student:subject,semester:d1.id }));
			assert.equal((await db.query('SELECT public.p1_pin_term($1,$2,$3) AS term',[subject,d1.id,termId])).rows[0].term,termId);
			return readAuthoritativeTrainingScore(db,subject,d1.id);
		});
		assert.equal(preliminary.summary.status,'available');
		assert.deepEqual(preliminary.items.map(item => [item.ruleKey,item.rawPoints]),[[ruleKey,'15']]);
		// Use P1's expired preliminary clock fixture. The final row must come from the service.
		await owner.query(`INSERT INTO "TrainingScoreResult"
			(student_user_id,semester_id,term_id,stage,policy_key,policy_revision,policy_digest,published_at,
			 feedback_until,summary,contributions,provenance)
			VALUES ($1,$2,$3,'preliminary',$4,$5,$6,statement_timestamp()-interval '480 hours',
				statement_timestamp()-interval '120 hours',$7,$8,'{"producer":"r7a-elapsed-feedback-fixture"}')`,
			[subject,d1.id,termId,d1.policyKey,preliminary.summary.interpretationRevision,d1.packageDigest,
				preliminary.summary,JSON.stringify(preliminary.items)]);
		assert.equal(await advanceTrainingScoreLifecycle(runtime,target,true),'final_published');
		const final = () => owner.query(`SELECT to_jsonb(s)::text AS bytes,
			(SELECT count(*)::int FROM "Notification" n JOIN "NotificationDelivery" d USING (notification_id)
			 WHERE n.recipient_user_id=$1 AND n.event_key='training-score-final:'||$2::text) AS notices
			FROM "TrainingScoreResult" s WHERE s.student_user_id=$1 AND s.semester_id=$2::int AND s.stage='final'`,
			[subject,d1.id]).then(result => result.rows);
		const before = await final();
		assert.equal(before.length,1);
		assert.equal(before[0].notices,1);
		const stored = JSON.parse(before[0].bytes);
		assert.equal(stored.policy_digest,d1.packageDigest);
		assert.deepEqual(stored.contributions,preliminary.items);
		assert.equal(stored.provenance.producer,'training_score_lifecycle');
		assert.ok(stored.provenance.sources);
		const conflict = await draft(subject,d4,'new-later-conflict','R7A city federation contest '+subject);
		assert.equal(conflict.rows[0].comparison?.reason,'CROSS_TERM_POLICY_REVIEW');
		await assert.rejects(confirm(runtime,conflict),{ code:'EVIDENCE_CONFLICT' });
		assert.equal(await advanceTrainingScoreLifecycle(runtime,target,true),'already_finalized');
		assert.deepEqual(await final(),before);
		assert.equal((await read.read(subject,d1.id)).summary.resultStage,'final');
		check.diagnostic(JSON.stringify(before[0]));
	});

	await t.test('R7A verified category cap, 3.6 allowance, cross-term hold and pre-commit rollback',async check => {
		const subject = mixedPolicyStudents[0];
		const winningIssuer = 'R7A city federation contest ' + subject;
		const facts = { 'team.representativeMember':verified(true),'team.representativeLevel':verified('university'),
			'competition.teamCount':verified(4) };
		await assert.rejects(file(subject,d4,'related-later',winningIssuer,'3.6.representative-team',facts),
			{ code:'ENTITLEMENT_CONFLICT' });
		const allowed = await file(subject,d1,'related-same',winningIssuer,'3.6.representative-team',facts);
		const before = await snapshot(subject,allowed.head.id);
		await rollbackAtCommit(pool => approve(pool,allowed),async () =>
			assert.deepEqual(await snapshot(subject,allowed.head.id),before));
		assert.equal((await approve(runtime,allowed)).current.status,'approved');
		const category = async (number: number) => (await read.read(subject,d1.id)).summary.categories.find(item => item.category === number);
		const category3 = await category(3);
		assert.deepEqual([category3?.rawPoints,category3?.effectivePoints],['15','15']);
		for (const [count,raw] of [[2,'30'],[3,'45']] as const) {
			await confirm(runtime,await draft(subject,d1,`cap-edition-${count}`,`R7A independent cap issuer ${count}`));
			const category5 = await category(5);
			assert.deepEqual([category5?.rawPoints,category5?.effectivePoints,category5?.maximum],[raw,'30',30]);
			check.diagnostic(JSON.stringify({ category3,category5 }));
		}
		const awarded = await snapshot(subject,allowed.head.id);
		await publisher.managerAssignment({ ...publication,manager:requestManager,faculty,revoke:true,expectedRevision:1 });
		await assert.rejects(approve(runtime,allowed),{ status:404,code:'NOT_FOUND' });
		assert.deepEqual(await snapshot(subject,allowed.head.id),awarded);
		check.diagnostic('Manager faculty revocation denied the original exact Recognition replay');
	});
}
