import type { Pool, PoolClient } from 'pg';
import { readRequestActor, RequestError, requestNotFound, requireRequestActor, requireScopedGrant, type RequestReviewScopeProvider } from '../middleware/RequireRequestAccess.ts';
import { withFacultyReviewSnapshot } from '../repositories/FacultyAuthorityRepository.ts';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { currentRequestAssignment, parseRequestId, readManagedRequest, type ManagedRequest, type RequestAssignment } from '../repositories/RequestWorkflowRepository.ts';
import { managedRequestColumns, requestCard, StudentRequestReadService } from './StudentRequestReadService.ts';
import { invalidRequest, optionalRequestText, requestBody, requestIdList, requestText, type RequestSchemas } from './RequestInputs.ts';
import { mutationReceipt } from './StudentRequestMutationService.ts';
import type { RequestAction, RequestWorkflowService } from './RequestWorkflowService.ts';
import type { ActivityAppealApproval } from './ActivityAppealApproval.ts';
import type { NonActivityAppealApproval, NonActivityProofReview } from './NonActivityAppealApproval.ts';
import type { RecognitionApproval, RecognitionCommand, RecognitionReview } from './RecognitionApproval.ts';
import type { bindRequestScoringScope } from '../repositories/PrivateScoringScope.ts';
import { isHandbookAssessmentStatus } from './TrainingAssessmentPublisher.ts';

type OpenSnapshot = RequestSchemas['OpenSnapshot'];

function readRecordChange(payload: unknown): RequestSchemas['UC22RecordChange'] {
	const body = requestBody(payload,['operation','value','occurrenceBasis','occurrenceReference','requiredSessionsMet','firstRoundCompleted','policyProof']);
	let policyProof:RequestSchemas['NonActivityProof']|undefined;
	if (body.policyProof !== undefined) {
		const proof = requestBody(body.policyProof,['evidenceId','eligible','occurredAt','achievementReference','facts']);
		if (proof.eligible !== true || !proof.facts || typeof proof.facts !== 'object' || Array.isArray(proof.facts)) return invalidRequest();
		policyProof = { evidenceId:requestText(proof.evidenceId,19),eligible:true,occurredAt:optionalRequestText(proof.occurredAt,40),
			achievementReference:optionalRequestText(proof.achievementReference,200),facts:proof.facts as RequestSchemas['NonActivityProof']['facts'] };
	}
	if (body.operation === 'revoke') {
		requestBody(payload,['operation','policyProof']);
		return { operation:'revoke',...(policyProof && { policyProof }) };
	}
	if (body.operation !== 'record_missing' && body.operation !== 'correct') return invalidRequest('Choose a record change');
	if (body.requiredSessionsMet !== undefined && typeof body.requiredSessionsMet !== 'boolean') return invalidRequest();
	if (body.firstRoundCompleted !== undefined && typeof body.firstRoundCompleted !== 'boolean') return invalidRequest();
	const value = requestBody(body.value,['kind','rule','requestedPoints','statusValueRef','facts']);
	const result = { operation:body.operation,occurrenceBasis:optionalRequestText(body.occurrenceBasis,16_000),
		occurrenceReference:optionalRequestText(body.occurrenceReference,200),requiredSessionsMet:body.requiredSessionsMet,
		firstRoundCompleted:body.firstRoundCompleted,...(policyProof && { policyProof }) } as const;
	if (value.kind === 'status') {
		if (policyProof) return invalidRequest('Select an approved status');
		requestBody(body.value,['kind','statusValueRef']);
		return { ...result,value:{ kind:'status',statusValueRef:requestText(value.statusValueRef,256) } };
	}
	if (value.kind === 'assessment_context' && body.operation === 'correct' && policyProof) {
		requestBody(body.value,['kind','facts']);
		const { discipline,disability,suspended,expelled,handbookStatus } = requestBody(value.facts,
			['discipline','disability','suspended','expelled','handbookStatus']);
		if ((discipline !== 'none' && discipline !== 'reprimand' && discipline !== 'warning') || typeof disability !== 'boolean' ||
			typeof suspended !== 'boolean' || typeof expelled !== 'boolean' || handbookStatus === undefined || !isHandbookAssessmentStatus(handbookStatus)) return invalidRequest();
		return { ...result,value:{ kind:'assessment_context',facts:{ discipline,disability,suspended,expelled,handbookStatus } } };
	}
	if (value.kind !== 'rule') return invalidRequest('Choose an applicable value');
	requestBody(body.value,['kind','rule','requestedPoints']);
	const rule = requestBody(value.rule,['policyKey','ruleKey']);
	const points = value.requestedPoints;
	if (points !== undefined && (typeof points !== 'number' || !Number.isSafeInteger(points))) {
		return invalidRequest('Provide a permitted integer value');
	}
	return { ...result,value:{ kind:'rule',rule:{ policyKey:requestText(rule.policyKey,256),ruleKey:requestText(rule.ruleKey,256) },
		requestedPoints:points } };
}

function readNonActivityProofReview(payload:unknown):NonActivityProofReview {
	const body = requestBody(payload,['recordChange','verificationBasis','evidenceIds']);
	return { recordChange:readRecordChange(body.recordChange),verificationBasis:requestText(body.verificationBasis),
		evidenceIds:requestIdList(body.evidenceIds,'numeric') };
}

const recognitionSelection = ['evidenceIds','rule','occurrenceVerification','recognitionProof'];

function readRecognitionReview(body: Record<string,unknown>): RecognitionReview {
	const rule = requestBody(body.rule,['policyKey','ruleKey']);
	const occurrence = requestBody(body.occurrenceVerification,['occurredAt','verificationBasis','sourceReference','requiredSessionsMet','firstRoundCompleted']);
	if (occurrence.requiredSessionsMet !== undefined && typeof occurrence.requiredSessionsMet !== 'boolean') return invalidRequest();
	if (occurrence.firstRoundCompleted !== undefined && typeof occurrence.firstRoundCompleted !== 'boolean') return invalidRequest();
	const evidenceIds = requestIdList(body.evidenceIds,'numeric');
	if (!evidenceIds.length) return invalidRequest('Select evidence from the reviewed revision');
	let recognitionProof:RecognitionCommand['recognitionProof'];
	if (body.recognitionProof !== undefined) {
		const proof = requestBody(body.recognitionProof,['evidenceId','externalSubjectVerified','eligible','facts','achievementReference']);
		if (proof.externalSubjectVerified !== true || proof.eligible !== true || !proof.facts ||
			typeof proof.facts !== 'object' || Array.isArray(proof.facts)) return invalidRequest();
		recognitionProof = { evidenceId:requestText(proof.evidenceId,19),externalSubjectVerified:true,eligible:true,
			facts:proof.facts as NonNullable<RecognitionCommand['recognitionProof']>['facts'],
			achievementReference:optionalRequestText(proof.achievementReference,200) };
	}
	return {
		evidenceIds,
		...(recognitionProof && { recognitionProof }),
		rule:{ policyKey:requestText(rule.policyKey,256),ruleKey:requestText(rule.ruleKey,256) },
		occurrenceVerification:{ occurredAt:optionalRequestText(occurrence.occurredAt),
			verificationBasis:requestText(occurrence.verificationBasis),sourceReference:optionalRequestText(occurrence.sourceReference),
			requiredSessionsMet:occurrence.requiredSessionsMet,firstRoundCompleted:occurrence.firstRoundCompleted },
	};
}

function readRecognitionCommand(payload: unknown): RecognitionCommand {
	const body = requestBody(payload,[...recognitionSelection,'action','type','decisionToken','verificationBasis','ruleSelectionBasis',
		'entitlementBasis','requestedPoints','note']);
	const points = body.requestedPoints;
	if (points !== undefined && (typeof points !== 'number' || !Number.isSafeInteger(points))) return invalidRequest('Provide a permitted integer value');
	return { ...readRecognitionReview(body),kind:'approve',recognition:true,decisionToken:requestText(body.decisionToken,512),
		verificationBasis:requestText(body.verificationBasis),ruleSelectionBasis:requestText(body.ruleSelectionBasis),
		entitlementBasis:requestText(body.entitlementBasis),note:optionalRequestText(body.note,16_000),requestedPoints:points };
}

export class RequestReviewService {
	constructor(private readonly pool: Pick<Pool, 'connect'>, private readonly scope: RequestReviewScopeProvider,
		private readonly reads: StudentRequestReadService, private readonly activityApproval?: ActivityAppealApproval,
		private readonly nonActivityApproval?: NonActivityAppealApproval, private readonly recognition?: RecognitionApproval,
		private readonly bindScoringScope?: typeof bindRequestScoringScope) {}

	private async assigned(db: PoolClient, actor: string, id: string) {
		const head = await readManagedRequest(db,id,true) ?? requestNotFound();
		const assignment = await currentRequestAssignment(db,head.id) ?? requestNotFound();
		if (assignment.managerId !== actor) return requestNotFound();
		requireScopedGrant(await this.scope(db,actor,assignment.scope,head));
		return { head,assignment };
	}

	private async card(db: PoolClient, head: ManagedRequest): Promise<RequestSchemas['AssignedRequestCard']> {
		const { rows:[row] } = await db.query<Parameters<typeof requestCard>[0] & { studentLabel:string }>(
			`SELECT ${managedRequestColumns},
			 (SELECT full_name FROM "User" u WHERE u.user_id=owner_id) AS "studentLabel"
			 FROM "ManagedRequest" WHERE request_id=$1`,[head.id]);
		const { studentLabel,...summary } = row;
		return { ...requestCard(summary),student:{id:head.ownerId,label:studentLabel},requestEtag:`"${head.version}"` };
	}

	async queue(actor: string, cursor?: unknown) {
		const position = cursor === undefined ? undefined : parseRequestId(requestText(cursor,19));
		if (cursor !== undefined && position?.namespace !== 'appeal') return invalidRequest('Invalid queue cursor');
		return withTransaction(this.pool, async db => {
			requireRequestActor(await readRequestActor(db,actor),'manager','appeal.review');
			const items: RequestSchemas['AssignedRequestCard'][] = [];
			const rows = (await db.query<{ id:string; anchor:string|null }>(`SELECT h.request_id::text AS id,h.appeal_id::text AS anchor
				FROM "ManagedRequest" h JOIN "ManagedRequestAssignment" a USING(request_id)
				WHERE a.manager_id=$1 AND a.ended_at IS NULL AND ($2::bigint IS NULL OR h.request_id<$2)
				ORDER BY h.request_id DESC LIMIT 51`, [actor,position?.id])).rows;
			for (const row of rows.slice(0,50)) {
				try {
					const { head } = await this.assigned(db,actor,row.anchor ?? `m-${row.id}`);
					items.push(await this.card(db,head));
				} catch (error) {
					if (!(error instanceof Error) || !('status' in error) || error.status !== 404) throw error;
				}
			}
			return { items,nextCursor:rows.length > 50 ? rows[49].id : null };
		});
	}

	async context(actor: string, id: string, view: unknown) {
		if (view !== undefined && view !== 'open' && view !== 'review') return invalidRequest('Invalid review view');
		const transaction = (this.activityApproval || this.nonActivityApproval || this.recognition) && view !== 'open'
			? withFacultyReviewSnapshot : withTransaction;
		return transaction(this.pool, async db => {
			requireRequestActor(await readRequestActor(db,actor),'manager','appeal.review');
			const { head,assignment } = await this.assigned(db,actor,id);
			const opening: RequestSchemas['OpenContext'] = { view:'open',requestVersion:head.version };
			if (view === 'open') return opening;
			const { rows } = await db.query<{ id:string; anchor:string|null; status:RequestSchemas['RequestStatus']; submitted:Date }>(
				`SELECT c.request_id::text AS id,c.appeal_id::text AS anchor,c.status,c.submitted_at AS submitted
				 FROM "ManagedRequest" h JOIN "ManagedRequest" c ON c.owner_id=h.owner_id AND c.kind=h.kind
				 JOIN "ManagedRequestAssignment" a ON a.request_id=c.request_id AND a.ended_at IS NULL
				 WHERE h.request_id=$1 AND c.request_id<>h.request_id AND a.manager_id=$2
				 AND a.activity_id IS NOT DISTINCT FROM $3 AND a.faculty_id IS NOT DISTINCT FROM $4
				 AND (c.external_category=h.external_category OR (c.semester_id=h.semester_id AND
				   (c.activity_id=h.activity_id OR c.policy_subject=h.policy_subject)))
				 ORDER BY c.submitted_at DESC LIMIT 20`,
				[head.id,actor,assignment.scope.kind === 'activity' ? assignment.scope.id : null,
					assignment.scope.kind === 'faculty' ? assignment.scope.id : null]);
			const data: RequestSchemas['ReviewContext'] = { view:'review',requestVersion:head.version,
				reviewRevisionId:String(head.revision),blockerCodes:['SCORING_CONFIGURATION_REQUIRED'],
				potentialMatches:rows.map(row => ({ requestId:row.anchor ?? `m-${row.id}`,type:head.kind,
					status:row.status,submittedAt:row.submitted.toISOString(),hasAuthorizedDetail:true,
					matchBasis:head.kind === 'external_recognition' ? 'category' :
						head.kind === 'activity_score_appeal' ? 'activity_base_award_semester' : 'policy_subject_semester' })),
				relatedSourceState:'unavailable',nextCursor:null,
				duplicateReview:{ priorResults:[],comparators:'essential_unavailable' } };
			if (this.bindScoringScope && !await this.bindScoringScope(db,head,assignment)) return data;
			if (head.kind === 'activity_score_appeal' && this.activityApproval) {
				Object.assign(data,await this.activityApproval.review(db,head,assignment));
			}
			if (head.kind === 'non_activity_score_appeal' && this.nonActivityApproval) {
				Object.assign(data,(await this.nonActivityApproval.review(db,head,assignment)).context);
			}
			if (head.kind === 'external_recognition' && this.recognition) {
				Object.assign(data,await this.recognition.review(db,head,assignment));
			}
			return data;
		});
	}

	async detail(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment): Promise<RequestSchemas['ManagerDetail']> {
		const scoped = !this.bindScoringScope || await this.bindScoringScope(db,head,assignment);
		const base = await this.reads.managedDetail(db,head);
		const { rows } = await db.query<{ manager:string; label:string; start:Date; end:Date|null;
			activity:string|null; faculty:string|null; semesterFaculty:boolean|null; origin:string; actor:string|null; actorLabel:string|null; reason:string|null }>(
			`SELECT a.manager_id AS manager,u.full_name AS label,a.started_at AS start,a.ended_at AS end,
			 a.activity_id AS activity,a.faculty_id AS faculty,a.system_cause LIKE 'semester_faculty:%' AS "semesterFaculty",a.origin,a.actor_id AS actor,b.full_name AS "actorLabel",a.end_reason AS reason
			 FROM "ManagedRequestAssignment" a JOIN "User" u ON u.user_id=a.manager_id
			 LEFT JOIN "User" b ON b.user_id=a.actor_id WHERE a.request_id=$1 ORDER BY a.assignment_id`,[head.id]);
		const scoring = scoped && head.kind === 'activity_score_appeal' && this.activityApproval
			? await this.activityApproval.review(db,head,assignment) : undefined;
		const nonActivity = scoped && head.kind === 'non_activity_score_appeal' && this.nonActivityApproval
			? await this.nonActivityApproval.review(db,head,assignment,false) : undefined;
		const recognition = scoped && head.kind === 'external_recognition' && this.recognition
			? await this.recognition.review(db,head,assignment,false) : undefined;
		const actions: RequestSchemas['ManagerDetail']['actions'] = head.status === 'under_review' ? ['ask','reject']
			: head.status === 'additional_information_required' ? ['reject'] : [];
		if (scoring?.decisionToken && scoring.relatedSourceState === 'missing' || nonActivity?.canApprove ||
			recognition?.decisionToken || recognition?.recognitionProofRequired && recognition.policyChoices?.length) actions.push('approve');
		return { request:await this.card(db,head),description:base.description,revisions:base.revisions,
			prompts:await this.reads.managerPrompts(db,head),subjectDetails:base.subjectDetails,
			...(base.decision ? { decision:base.decision } : {}),
			blockerCodes:scoring?.blockerCodes ?? nonActivity?.context.blockerCodes ?? recognition?.blockerCodes ?? ['SCORING_CONFIGURATION_REQUIRED'],
			actions,
			assignmentHistory:rows.map(row => ({
				manager:{id:row.manager,label:row.label},assignedAt:row.start.toISOString(),endedAt:row.end?.toISOString() ?? null,
				basis:row.activity ? 'activity' : row.semesterFaculty ? 'semester_faculty' : 'current_faculty',scope:{id:row.activity ?? row.faculty!,label:row.activity ?? row.faculty!},
				origin:row.origin === 'manual' ? 'administrator' : 'system',
				...(row.actor && row.actorLabel ? { assignedBy:{id:row.actor,label:row.actorLabel} } : {}),
				...(row.reason ? { endedReason:row.reason } : {}),
			})) };
	}
	async previewProof(actor:string,id:string,version:number,payload:unknown) {
		const { recognition,nonActivityApproval,bindScoringScope } = this;
		if (!bindScoringScope) return requestNotFound();
		return withFacultyReviewSnapshot(this.pool,async db => {
			requireRequestActor(await readRequestActor(db,actor),'manager','appeal.review');
			const { head,assignment } = await this.assigned(db,actor,id);
			if (head.version !== version) throw new RequestError(412,'PRECONDITION_FAILED','Reload the current request');
			if (!await bindScoringScope(db,head,assignment,true)) return requestNotFound();
			if (head.kind === 'external_recognition' && recognition) {
				return recognition.preview(db,head,assignment,readRecognitionReview(requestBody(payload,recognitionSelection)));
			}
			if (head.kind === 'non_activity_score_appeal' && nonActivityApproval) {
				return nonActivityApproval.preview(db,head,assignment,readNonActivityProofReview(payload));
			}
			return requestNotFound();
		});
	}
}

export class RequestDecisionService {
	constructor(private readonly workflow: RequestWorkflowService) {}

	async open(actor: string, id: string, key: string, version: number, payload: unknown) {
		if (requestBody(payload,['open']).open !== true) return invalidRequest('Confirm opening the assigned request');
		const result = await this.workflow.act(actor,id,key,version,{ kind:'open' });
		if (!('kind' in result) || !result.kind) return invalidRequest();
		const snapshot = ({ requestId,status,version }: OpenSnapshot) => ({ requestId,status,version });
		const receipt = { replayed:result.replayed,original:snapshot(result.original),current:snapshot(result.current) };
		return result.kind === 'detail' ? { kind:result.kind,receipt,detail:result.detail } : { kind:result.kind,receipt };
	}

	async act(actor: string, id: string, key: string, version: number, payload: unknown) {
		if (payload && typeof payload === 'object' && !Array.isArray(payload) &&
			(('action' in payload && payload.action === 'approve') || ('disposition' in payload && payload.disposition === 'already_reflected'))) {
			const kind = 'action' in payload && payload.action === 'approve' ? 'approve' : 'already_reflected';
			if ('type' in payload && payload.type === 'external_recognition' && kind === 'approve') {
				return mutationReceipt(await this.workflow.act(actor,id,key,version,readRecognitionCommand(payload)));
			}
			if (!('type' in payload) || payload.type !== 'activity_score_appeal' && payload.type !== 'non_activity_score_appeal') {
				return mutationReceipt(await this.workflow.act(actor,id,key,version,{ kind }));
			}
			const fields = ['action','type','decisionToken','verificationBasis','evidenceIds'];
			if (payload.type === 'non_activity_score_appeal') fields.push('recordChange');
			const body = requestBody(payload,kind === 'approve' ? [...fields,'note'] : [...fields,'disposition','reason','relatedResultRef']);
			if (body.action !== (kind === 'approve' ? 'approve' : 'reject')) return invalidRequest();
			const evidenceIds = requestIdList(body.evidenceIds,'numeric');
			if (!evidenceIds.length) return invalidRequest('Select evidence from the reviewed revision');
			const common = { decisionToken:requestText(body.decisionToken,512),verificationBasis:requestText(body.verificationBasis),evidenceIds };
			const command = kind === 'approve' ? { kind,...common,note:optionalRequestText(body.note,16_000) } as const
				: { kind,...common,reason:requestText(body.reason),relatedResultRef:requestText(body.relatedResultRef,256) } as const;
			if (payload.type === 'non_activity_score_appeal') {
				return mutationReceipt(await this.workflow.act(actor,id,key,version,{ ...command,recordChange:readRecordChange(body.recordChange) }));
			}
			return mutationReceipt(await this.workflow.act(actor,id,key,version,command));
		}
		const body = requestBody(payload, ['action','type','decisionToken','disposition','reason','note','verificationBasis',
			'evidenceIds','relatedResultRef','rule','entitlementBasis','ruleSelectionBasis','occurrenceVerification','requestedPoints',
			'registrationId','baseAwardSubject','recordChange','resultRef','evidenceBasis']);
		let action: RequestAction;
		if (body.action === 'request_information') {
			requestBody(payload,['action','note']);
			action = { kind:'prompt',note:requestText(body.note) };
		} else if (body.action === 'reject' && body.disposition === 'ordinary_rejection') {
			requestBody(payload,['action','disposition','reason']);
			action = { kind:'reject',reason:requestText(body.reason) };
		} else if (body.action === 'reject' && body.disposition === 'duplicate') {
			requestBody(payload,['action','disposition','reason','verificationBasis','evidenceIds','relatedResultRef']);
			action = { kind:'reject',reason:requestText(body.reason),duplicate:{
				verificationBasis:requestText(body.verificationBasis),evidenceIds:requestIdList(body.evidenceIds,'numeric'),
				relatedResultRef:optionalRequestText(body.relatedResultRef) } };
		} else return invalidRequest('Choose a valid review action');
		return mutationReceipt(await this.workflow.act(actor,id,key,version,action));
	}
}
