import { compiledDisplay, criterionMetadata } from './PolicySelectorDisplay.ts';
import { TrainingPolicyTextRepository } from '../repositories/TrainingPolicyTextRepository.ts';
import type { Pool, PoolClient } from 'pg';
import { readRequestActor, requestUnavailable, requireRequestActor } from '../middleware/RequireRequestAccess.ts';
import { semesterName } from '../repositories/AdminLookupRepository.ts';
import { readManagedRequest, currentRequestAssignment } from '../repositories/RequestWorkflowRepository.ts';
import { readDeclarativeWorkflowPolicy, readHistoricalTrainingPolicy } from '../repositories/TrainingPolicyRepository.ts';
import { readTrainingEvidenceForStudents } from '../repositories/TrainingEvidenceRepository.ts';
import { readOwnedScoreProof } from '../repositories/OwnedTrainingPolicyScoreRepository.ts';
import { hasCompleteScoringInventory, hasScoringRoutine } from '../repositories/ScoringInventory.ts';
import { bindPrivateScoringScope, bindRequestScoringScope } from '../repositories/PrivateScoringScope.ts';
import { ActivityAppealApproval } from './ActivityAppealApproval.ts';
import { hasVerifiedCancellationCutoff } from './ActivityEligibilityEvidence.ts';
import { AppealFilingService, readActivityAppealResult, type AppealAuthority } from './AppealFilingService.ts';
import { FacultyAppealWindowService } from './FacultyAppealWindowService.ts';
import type { FacultyAuthority } from './FacultyAuthority.ts';
import { RecognitionFilingService, recognitionReferencesFromCurrentPolicy } from './RecognitionFilingService.ts';
import { isInternalRecognitionSubject, RecognitionApproval, type RecognitionApprovalAuthority } from './RecognitionApproval.ts';
import { declarativeNonActivityRecord, NonActivityAppealApproval, nonActivityResultRef, nonActivityRevisionRef, nonActivityRules } from './NonActivityAppealApproval.ts';
import { hasCertifiedSchoolMembership, readDeclarativeScoreEntitlements } from './DeclarativeTrainingScore.ts';
import { schoolWidePopulation } from './TrainingPolicyDeclarativeModel.ts';
import { assessmentContextSubject, isManualAssessment, readCurrentAssessment, reviewedEvidencePublication } from './TrainingAssessmentPublisher.ts';
import { RequestAssignmentService } from './RequestAssignmentService.ts';
import { RequestEvidenceService } from './RequestEvidenceService.ts';
import { createRequestNoticeAccess } from './RequestNotificationAccess.ts';
import { RequestReviewService, RequestDecisionService } from './RequestReviewService.ts';
import { RequestWorkflowService } from './RequestWorkflowService.ts';
import { RequestEditContext, StudentRequestMutationService } from './StudentRequestMutationService.ts';
import { StudentRequestReadService } from './StudentRequestReadService.ts';

async function nonActivitySubject(faculty: FacultyAuthority, db: PoolClient,
	input: { actor:string; studentId:string; semesterId:string; subjectRef:string }) {
	const { actor,studentId,semesterId,subjectRef } = input;
	const fact = await faculty.semesterFaculty(db,studentId,semesterId);
	if (fact.kind !== 'verified' || (await faculty.facultyGrant(db,actor,fact.facultyId,'score.submit')).kind !== 'allowed') return null;
	const bound = await readDeclarativeWorkflowPolicy(db,semesterId);
	if (bound) {
		if (bound.kind !== 'resolved') return null;
		if (subjectRef === assessmentContextSubject) return { facultyId:fact.facultyId,group:assessmentContextSubject,
			ruleKeys:[],revision:JSON.stringify([fact.revision,subjectRef]) };
		const occurrence = subjectRef.startsWith('occurrence:') ? (await readTrainingEvidenceForStudents(db,semesterId,[studentId]))
			.find(row => row.occurrenceRef && subjectRef === `occurrence:${row.recordId}`) : undefined;
		const newOccurrence = subjectRef.startsWith('achievement:');
		const group = occurrence?.group ?? (newOccurrence ? subjectRef.slice(12) : subjectRef.startsWith('assessment:') ? subjectRef.slice(11) : undefined);
		if (!group) return null;
		const ruleKeys = nonActivityRules(bound,group).filter(item => item.group.scope === (occurrence || newOccurrence ? 'occurrence' : 'semester'))
			.map(item => item.rule.ruleKey);
		if (!ruleKeys.length) return null;
		return { facultyId:fact.facultyId,group,occurrenceRef:occurrence?.occurrenceRef ?? undefined,newOccurrence,
			ruleKeys,revision:JSON.stringify([fact.revision,subjectRef,occurrence?.revision ?? null]) };
	}
	const policy = await readHistoricalTrainingPolicy(db,semesterId);
	if (policy.kind !== 'resolved' || !await hasCompleteScoringInventory(db,[studentId],
		['TrainingEvidenceState','TrainingEvidenceEvent','TrainingEvidenceReview','TrainingPolicyEvidence'])) return null;
	const assessment = subjectRef.startsWith('assessment:') ? subjectRef.slice('assessment:'.length) : undefined;
	const record = subjectRef.startsWith('occurrence:') ? (await readTrainingEvidenceForStudents(db,semesterId,[studentId]))
		.find(row => row.occurrenceRef && row.recordId === subjectRef.slice('occurrence:'.length)) : undefined;
	const achievement = subjectRef.startsWith('achievement:') ? subjectRef.slice('achievement:'.length) : undefined;
	const group = record?.group ?? assessment ?? achievement;
	if (!group || (assessment && !policy.policy.assessments.has(group))) return null;
	const ruleKeys = [...policy.policy.rules.values()].filter(rule => rule.group === group &&
		rule.scope === (record || achievement ? 'occurrence' : 'semester') && !rule.override &&
		rule.config?.eligibility !== 'review_required').map(rule => rule.key);
	if (policy.policy.config && !ruleKeys.length) return null;
	if (achievement && !ruleKeys.length) return null;
	return { facultyId:fact.facultyId,group,occurrenceRef:record?.occurrenceRef ?? undefined,ruleKeys,
		newOccurrence:!!achievement,
		revision:JSON.stringify([fact.revision,subjectRef,record?.revision ?? null]),
		...(group === 'orientation' && { statusValues:{ completed:'completed',mandatory_not_completed:'mandatory_not_completed' } as const }),
	};
}

export async function readNonActivityAppealSubjects(db: PoolClient, actor: string, semester: string, includeDisplay: boolean): ReturnType<AppealAuthority['subjects']> {
	const bound = await readDeclarativeWorkflowPolicy(db,semester);
	if (bound) {
		if (bound.kind !== 'resolved') return null;
		if (bound.binding.populationRef === schoolWidePopulation && !await hasCertifiedSchoolMembership(db,actor,semester)) return null;
		const selections:NonNullable<Awaited<ReturnType<AppealAuthority['subjects']>>> = [];
		const status = await readCurrentAssessment(db,actor,semester);
		if (status && isManualAssessment(status)) selections.push({
			subject:{ subjectRef:assessmentContextSubject,label:'Scoring assessment context',kind:'status',
                ...(includeDisplay ? {display:{vi:{label:'Bối cảnh đánh giá điểm rèn luyện',description:null},en:{label:'Scoring assessment context',description:null}}} : {}) },
			record:{ state:'recorded',ref:assessmentContextSubject,revision:status.verifiedAt },
			disputedRevisionRef:assessmentContextSubject+':'+status.verifiedAt,
		});
		const result = await readDeclarativeScoreEntitlements(db,bound,actor,semester);
		if (result.kind !== 'resolved') return selections.length ? selections : null;
		const records = await readTrainingEvidenceForStudents(db,semester,[actor]);
		const groups = new Map(nonActivityRules(bound).map(item => [item.group.key,item]));
		for (const [key,item] of groups) {
			const label = item.rule.metadata.description ?? key;
			const display = includeDisplay ? compiledDisplay(bound.compiled,'scoring_group',key) ?? compiledDisplay(bound.compiled,'section',item.group.sectionKey) : undefined;
			const add = (subjectRef:string,kind:'semester_assessment'|'occurrence',current?:typeof records[number]) => {
				const record = declarativeNonActivityRecord(bound,current,result.resolution);
				if (item.group.assessment?.measurement && record.state === 'missing') return;
				selections.push({ subject:{ subjectRef,kind,label,display:includeDisplay && current?.ruleKey && current.policyKey===bound.binding.policyKey && current.interpretationRevision===bound.binding.interpretationRevision ? compiledDisplay(bound.compiled,'rule',current.ruleKey) ?? display : display,
                    criterionCode:item.group.sectionKey,...(includeDisplay ? criterionMetadata(bound.compiled,item.group.sectionKey) : {}) },record,
					...(current && record.state === 'recorded' && { disputedRevisionRef:nonActivityRevisionRef(current) }) });
			};
			if (item.group.scope === 'semester') {
				add(`assessment:${key}`,'semester_assessment',records.find(row => row.group === key && row.occurrenceRef === null));
			} else {
				add(`achievement:${key}`,'occurrence');
				for (const row of records.filter(row => row.group === key && row.occurrenceRef !== null)) add(`occurrence:${row.recordId}`,'occurrence',row);
			}
		}
		return selections;
	}
	const policy = await readHistoricalTrainingPolicy(db,semester);
	if (policy.kind !== 'resolved') return null;
	if (await hasScoringRoutine(db,'public.phase_d_score_inventory_reference(text)') &&
		!await hasCompleteScoringInventory(db,[actor],['TrainingEvidenceState','TrainingEvidenceEvent'])) return null;
	const proof = await readOwnedScoreProof(db,actor);
	if (!proof) return null;
	const { rows:[visible] } = await db.query<{ count: string }>(`
		SELECT count(*) FROM "TrainingEvidenceState" s JOIN "TrainingEvidenceEvent" e
			ON (e.record_id,e.revision)=(s.record_id,s.current_revision)
		WHERE s.student_user_id=$1 AND e.effect_status<>'revoked'`,[actor]);
	if (visible.count !== proof.evidence_count) return null;
	const records = await readTrainingEvidenceForStudents(db,semester,[actor]);
	const text = includeDisplay ? await new TrainingPolicyTextRepository(db).load(policy.binding.policyKey) : undefined;
	const result: NonNullable<Awaited<ReturnType<AppealAuthority['subjects']>>> = [];
	for (const group of policy.policy.assessments.keys()) {
		const known = records.find(record => record.group === group && record.occurrenceRef === null);
		const rule = [...policy.policy.rules.values()].find(rule => rule.group === group && rule.config?.eligibility !== 'review_required');
		if (policy.policy.config && !rule) continue;
		result.push({
			subject:{ subjectRef:`assessment:${group}`, label:rule?.applicability ?? group,
				kind:group === 'orientation' ? 'status' : 'semester_assessment', display:text?.display('assessment_group',group),
                ...(rule ? {criterionCode:rule.section,criterionDisplay:text?.display('section',rule.section),categoryDisplay:text?.display('category',String(rule.category))}: {}) },
			record:!known ? { state:'missing' } : known.status === 'unknown' ? { state:'unavailable' } :
				known.status === 'revoked' ? { state:'revoked',ref:nonActivityResultRef(known.recordId),revision:String(known.revision) } :
				{ state:'recorded',ref:nonActivityResultRef(known.recordId),revision:String(known.revision),
					...(known.points !== null && { effectivePoints:String(known.points) }) },
		});
	}
	for (const record of records) {
		if (!record.occurrenceRef || record.status === 'unknown') continue;
		const rule = policy.policy.rules.get(record.ruleKey ?? '');
		const label = rule?.applicability ?? record.group;
		result.push({ subject:{ subjectRef:`occurrence:${record.recordId}`, label, kind:'occurrence',
			display:(rule ? text?.display('rule',rule.key) : undefined) ?? text?.display('scoring_group',record.group),
            ...(rule ? {criterionCode:rule.section,criterionDisplay:text?.display('section',rule.section),categoryDisplay:text?.display('category',String(rule.category))}: {}) },
			record:record.status === 'revoked' ? { state:'revoked',ref:nonActivityResultRef(record.recordId),revision:String(record.revision) } :
				{ state:'recorded',ref:nonActivityResultRef(record.recordId),revision:String(record.revision),
					...(record.points !== null && { effectivePoints:String(record.points) }) } });
	}
	const occurrenceGroups = new Map([...policy.policy.rules.values()].filter(rule =>
		rule.scope === 'occurrence' && !rule.override && rule.config?.eligibility !== 'review_required')
		.map(rule => [rule.group,rule]));
	for (const [group,rule] of occurrenceGroups) {
		result.push({ subject:{ subjectRef:`achievement:${group}`, label:`Missing achievement · ${rule.applicability}`, kind:'occurrence', display:text?.display('scoring_group',group),
            criterionCode:rule.section,criterionDisplay:text?.display('section',rule.section),categoryDisplay:text?.display('category',String(rule.category)) },
			record:{ state:'missing' } });
	}
	return result;
}

/** Compose with the dedicated non-owner workflow role and live subject authority. */
export function normalRequests(pool: Pool, runtime: Pool, faculty: FacultyAuthority, signingKey: string,
	verifiedRecognition?: RecognitionApprovalAuthority) {
	const windows = new FacultyAppealWindowService(runtime,faculty.windows);
	const assignment = new RequestAssignmentService(runtime,faculty.routing,{ pollSeconds:30,maxBackoffSeconds:300 });
	const routeInitial = assignment.routeInitial.bind(assignment);
	const evidence = new RequestEvidenceService(runtime,undefined,true);
	const filing = new RecognitionFilingService(runtime,{
		references:recognitionReferencesFromCurrentPolicy,
		verifySubject:async (db,_actor,{ subject }) => await isInternalRecognitionSubject(db,subject) ? 'internal' : 'eligible',
	},signingKey,routeInitial);
	const appeals = new AppealFilingService(pool,windows,{
		activityResult:readActivityAppealResult,
		semesters:async db => (await db.query<{ id:string; code:string }>(
			'SELECT semester_id::text AS id,btrim(quarter_academic_year) AS code FROM "Semester" ORDER BY starts_at DESC'
		)).rows.map(({ id,code }) => ({ id,label:semesterName(code) })),
		subjects:async (db,student,term,ownerRead = true,includeDisplay = false) => {
			if ((await faculty.semesterFaculty(db,student,term)).kind !== 'verified') return null;
			if (ownerRead) {
				requireRequestActor(await readRequestActor(db,student),'student','appeal.submit');
				if (!await bindPrivateScoringScope(db,{ operation:'student_subject',actor:student,student,semester:term })) return null;
			}
			return readNonActivityAppealSubjects(db,student,term,includeDisplay);
		},
	},signingKey,routeInitial);
	const edit = new RequestEditContext(windows,signingKey);
	const ownerReads = new StudentRequestReadService(pool,evidence,{
		edit,reviewScope:faculty.reviewScope,
		subjectOption:(db,student,term,ref,ownerRead) => appeals.subjectOption(db,student,term,ref,ownerRead),
	});
	const scoringAvailable = (db: PoolClient) => hasScoringRoutine(db,'public.phase_d_score_inventory_reference(text)');
	const activityAppealApproval = new ActivityAppealApproval(async (db,actor,scope) => {
		if (scope.kind !== 'activity' || !await scoringAvailable(db)) return 'unavailable';
		const grant = await faculty.scoreActivityAppeal(db,actor,scope);
		return grant === 'allowed' && !await hasVerifiedCancellationCutoff(db,scope.id) ? 'unavailable' : grant;
	},signingKey);
	const nonActivityAppealApproval = new NonActivityAppealApproval(pool,{
		faculty:faculty.scoreEvidence,
		subject:async (db,input) => await scoringAvailable(db) ? nonActivitySubject(faculty,db,input) : null,
		...reviewedEvidencePublication(),
	},signingKey);
	const mayVerifyRecognition = async (db:PoolClient,_head:Parameters<RecognitionApprovalAuthority>[1]['head'],
		assignment:Parameters<RecognitionApprovalAuthority>[1]['assignment']) => assignment.scope.kind === 'faculty' &&
		await scoringAvailable(db) &&
		(await faculty.facultyGrant(db,assignment.managerId,assignment.scope.id,'score.submit')).kind === 'allowed';
	const recognitionApproval = new RecognitionApproval(verifiedRecognition && (async (db,input) =>
		await mayVerifyRecognition(db,input.head,input.assignment) ? verifiedRecognition(db,input) : null),signingKey,mayVerifyRecognition);
	const review = new RequestReviewService(pool,faculty.reviewScope,ownerReads,
		activityAppealApproval,nonActivityAppealApproval,recognitionApproval,bindRequestScoringScope);
	const workflow = new RequestWorkflowService(pool,{
		activityAppealApproval,nonActivityAppealApproval,recognitionApproval,bindScoringScope:bindRequestScoringScope,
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
	return { filing,evidence,ownerReads,appeals,ownedScorePool:pool,mutations:new StudentRequestMutationService(workflow),
		staff:{ windows,review,decisions:new RequestDecisionService(workflow) },assignment,noticeAccess };
}
