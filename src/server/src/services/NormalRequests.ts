import type { Pool, PoolClient } from 'pg';
import { requestUnavailable } from '../middleware/RequireRequestAccess.ts';
import { semesterName } from '../repositories/AdminLookupRepository.ts';
import { readManagedRequest, currentRequestAssignment } from '../repositories/RequestWorkflowRepository.ts';
import { readHistoricalTrainingPolicy } from '../repositories/TrainingPolicyRepository.ts';
import { readTrainingEvidenceForStudents } from '../repositories/TrainingEvidenceRepository.ts';
import { readOwnedScoreProof } from '../repositories/OwnedTrainingPolicyScoreRepository.ts';
import { AppealFilingService, readActivityAppealResult, type AppealAuthority } from './AppealFilingService.ts';
import { FacultyAppealWindowService } from './FacultyAppealWindowService.ts';
import type { FacultyAuthority } from './FacultyAuthority.ts';
import { RecognitionFilingService, recognitionReferencesFromCurrentPolicy } from './RecognitionFilingService.ts';
import { RequestAssignmentService } from './RequestAssignmentService.ts';
import { RequestEvidenceService } from './RequestEvidenceService.ts';
import { createRequestNoticeAccess } from './RequestNotificationAccess.ts';
import { RequestReviewService, RequestDecisionService } from './RequestReviewService.ts';
import { RequestWorkflowService } from './RequestWorkflowService.ts';
import { RequestEditContext, StudentRequestMutationService } from './StudentRequestMutationService.ts';
import { StudentRequestReadService } from './StudentRequestReadService.ts';

async function subjects(db: PoolClient, actor: string, semester: string): ReturnType<AppealAuthority['subjects']> {
	const policy = await readHistoricalTrainingPolicy(db,semester);
	if (policy.kind !== 'resolved') return null;
	const proof = await readOwnedScoreProof(db,actor);
	if (!proof) return null;
	const { rows:[visible] } = await db.query<{ count: string }>(`
		SELECT count(*) FROM "TrainingEvidenceState" s JOIN "TrainingEvidenceEvent" e
			ON (e.record_id,e.revision)=(s.record_id,s.current_revision)
		WHERE s.student_user_id=$1 AND e.effect_status<>'revoked'`,[actor]);
	if (visible.count !== proof.evidence_count) return null;
	const records = await readTrainingEvidenceForStudents(db,semester,[actor]);
	const result: NonNullable<Awaited<ReturnType<AppealAuthority['subjects']>>> = [];
	for (const group of policy.policy.assessments.keys()) {
		const known = records.find(record => record.group === group && record.occurrenceRef === null);
		const rule = [...policy.policy.rules.values()].find(rule => rule.group === group);
		result.push({
			subject:{ subjectRef:`assessment:${group}`, label:rule?.applicability ?? group,
				kind:group === 'orientation' ? 'status' : 'semester_assessment' },
			record:!known ? { state:'missing' } : known.status === 'unknown' ? { state:'unavailable' } :
				known.status === 'revoked' ? { state:'revoked',ref:known.recordId,revision:String(known.revision) } :
				{ state:'recorded',ref:known.recordId,revision:String(known.revision),
					...(known.points !== null && { effectivePoints:String(known.points) }) },
		});
	}
	for (const record of records) {
		if (!record.occurrenceRef || record.status === 'unknown') continue;
		const rule = policy.policy.rules.get(record.ruleKey ?? '');
		const label = rule?.applicability ?? record.group;
		result.push({ subject:{ subjectRef:`occurrence:${record.recordId}`, label, kind:'occurrence' },
			record:record.status === 'revoked' ? { state:'revoked',ref:record.recordId,revision:String(record.revision) } :
				{ state:'recorded',ref:record.recordId,revision:String(record.revision),
					...(record.points !== null && { effectivePoints:String(record.points) }) } });
	}
	return result;
}

/** Compose only with the dedicated non-owner workflow role. Scored decisions remain gated. */
export function normalRequests(pool: Pool, runtime: Pool, faculty: FacultyAuthority, signingKey: string,
	mapping: Readonly<Record<string,readonly string[]>>) {
	const windows = new FacultyAppealWindowService(runtime,faculty.windows);
	const assignment = new RequestAssignmentService(pool,faculty.routing,{ pollSeconds:30,maxBackoffSeconds:300 });
	const routeInitial = assignment.routeInitial.bind(assignment);
	const evidence = new RequestEvidenceService(pool,undefined,true);
	const filing = new RecognitionFilingService(pool,{
		references:recognitionReferencesFromCurrentPolicy(async (_db,_actor,_semester,policy) => ({
			rules:Object.entries(mapping).flatMap(([categoryCode,keys]) => [...new Set(keys)].flatMap(ruleKey => {
				const rule = policy.rules.get(ruleKey);
				return rule ? [{ categoryCode,rule:{ policyKey:policy.policyKey,ruleKey },label:rule.applicability }] : [];
			})),
			revision:JSON.stringify(mapping),
		})),
		verifySubject:async (db,_actor,{ subject }) =>
			(await db.query('SELECT 1 FROM "Activity" WHERE activity_id=$1',[subject])).rowCount ? 'internal' : 'eligible',
	},signingKey,routeInitial);
	const appeals = new AppealFilingService(pool,windows,{
		activityResult:readActivityAppealResult,
		semesters:async db => (await db.query<{ id:string; code:string }>(
			'SELECT semester_id::text AS id,btrim(quarter_academic_year) AS code FROM "Semester" ORDER BY starts_at DESC'
		)).rows.map(({ id,code }) => ({ id,label:semesterName(code) })),
		subjects:async (db,actor,term) => (await faculty.semesterFaculty(db,actor,term)).kind === 'verified'
			? subjects(db,actor,term) : null,
	},signingKey,routeInitial);
	const edit = new RequestEditContext(windows,signingKey);
	const ownerReads = new StudentRequestReadService(pool,evidence,{
		edit,reviewScope:faculty.reviewScope,subjectOption:(db,actor,term,ref) => appeals.subjectOption(db,actor,term,ref),
	});
	const review = new RequestReviewService(pool,faculty.reviewScope,ownerReads);
	const workflow = new RequestWorkflowService(pool,{
		routeInitial, authorizeFiling:async () => requestUnavailable(),
		authorizeEdit:(db,head,input,token) => edit.authorize(db,head,input,token),
		reviewScope:faculty.reviewScope, prepareReview:(db,head,assigned) => review.detail(db,head,assigned),
		authorizeDuplicate:async (db,actor,head,reference) => {
			const prior = await readManagedRequest(db,reference);
			if (!prior || prior.id === head.id || prior.ownerId !== head.ownerId || prior.kind !== head.kind) return false;
			const current = await currentRequestAssignment(db,prior.id);
			return !!current && current.managerId === actor && await faculty.reviewScope(db,actor,current.scope,prior) === 'allowed';
		},
	});
	const noticeAccess = createRequestNoticeAccess(pool,faculty.reviewScope,async (db,recipient) =>
		(await db.query<{ allowed:boolean }>(`SELECT (matrix->'requests'->>'email')='true' AS allowed
			FROM "NotificationPreference" WHERE user_id=$1`,[recipient])).rows[0]?.allowed === true);
	return { filing,evidence,ownerReads,appeals,mutations:new StudentRequestMutationService(workflow),
		staff:{ windows,review,decisions:new RequestDecisionService(workflow) },assignment,noticeAccess };
}
