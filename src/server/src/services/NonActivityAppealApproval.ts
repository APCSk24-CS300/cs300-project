import { compiledDisplay, criterionMetadata } from './PolicySelectorDisplay.ts';
import { TrainingPolicyTextRepository } from '../repositories/TrainingPolicyTextRepository.ts';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { RequestError, requestNotFound } from '../middleware/RequireRequestAccess.ts';
import { hasActivityPolicyAccess } from '../repositories/ActivityTrainingPolicyRepository.ts';
import {
	readTrainingEvidenceIdentity, type CurrentTrainingEvidence, type EvidenceIdentity, type EvidenceReviewRow, type EvidenceScope,
} from '../repositories/TrainingEvidenceRepository.ts';
import { readDeclarativeWorkflowPolicy, readHistoricalTrainingPolicy, trainingPolicyRetiredForWrites } from '../repositories/TrainingPolicyRepository.ts';
import { requestFingerprint, type ManagedRequest, type RequestAssignment } from '../repositories/RequestWorkflowRepository.ts';
import { Function7Error } from './Function7Access.ts';
import { requireCurrentDecisionEvidence } from './RequestEvidenceService.ts';
import { invalidRequest, type RequestSchemas } from './RequestInputs.ts';
import { authorizeTrainingEvidenceFaculty, type FacultyEvidenceProvider } from './TrainingEvidenceFaculty.ts';
import { TrainingEvidenceLifecycle, type EvidenceDependencies } from './TrainingEvidenceLifecycle.ts';
import { findEvidenceOccurrenceConflicts, lockTrainingPolicyOccurrences, readRecognitionOccurrenceComparison, readTrainingPolicyEntitlements, trainingEvidenceLockKey } from './TrainingEvidenceOccurrence.ts';
import { validateTrainingPolicyEntry, type PolicyEntry } from './TrainingPolicyEvaluator.ts';
import { policyOccurrenceKey, reviewedOccurrenceRef } from './TrainingPolicyOccurrence.ts';
import { policyProofContext, policyProofFactControls, verifyReviewedPolicyProof, type BoundEvidencePolicy } from './TrainingEvidenceProof.ts';
import { selectBand, validateDeclarativePolicyEntry } from './TrainingPolicyDeclarativeEvaluation.ts';
import { canonicalPolicyJson } from './TrainingPolicyJson.ts';
import { actualInstant } from './RecognitionApproval.ts';
import { bindRequestScoringScope } from '../repositories/PrivateScoringScope.ts';
import { assessmentContextSubject, isManualAssessment, readCurrentAssessment, TrainingAssessmentPublisher } from './TrainingAssessmentPublisher.ts';

type Submission = {
	decisionToken: string; verificationBasis: string; evidenceIds: string[]; recordChange: RequestSchemas['UC22RecordChange'];
};
export type NonActivityProofReview = Omit<Submission,'decisionToken'>;
export type NonActivityAppealCommand = Submission & (
	| { kind: 'approve'; note?: string }
	| { kind: 'already_reflected'; reason: string; relatedResultRef: string }
);
type Status = 'completed' | 'mandatory_not_completed';
type Subject = {
	facultyId: string; group: string; occurrenceRef?: string; newOccurrence?: boolean; revision: string;
	ruleKeys: readonly string[]; statusValues?: Readonly<Record<string, Status>>;
};
type SubjectRequest = { actor: string; studentId: string; semesterId: string; subjectRef: string };
export type NonActivityAppealAuthority = {
	/** Resolve a filed subject to an applicable shared identity, with the mapping held through commit. */
	subject(db: PoolClient, input: SubjectRequest): Promise<Subject | null>;
	faculty: FacultyEvidenceProvider;
	insertRuleEvidence: NonNullable<EvidenceDependencies['insertRuleEvidence']>;
	authorizePublication?: EvidenceDependencies['authorizePublication'];
};
type FacultyScope = Extract<EvidenceScope, { kind: 'faculty' }>;
type FiledSubject = { subjectRef: string; claim: 'missing' | 'incorrect' | 'revoke'; disputedRef: string | null };
type Target = { subject: Subject; filed: FiledSubject; scope: FacultyScope; identity: EvidenceIdentity; lockKey: string };
type Proof = { reviewId: string; auditId: string };
type EffectiveRecord = RequestSchemas['EffectiveRecordContext'];
type Comparison = {
	record: EffectiveRecord;
	ready?: { token: string; target: Target; historical: ResolvedPolicy; fence: string; current: CurrentTrainingEvidence | undefined; proof?: Proof };
};
type ResolvedPolicy = Extract<Awaited<ReturnType<typeof readHistoricalTrainingPolicy>>, { kind: 'resolved' }>;
const unavailable = (): Comparison => ({ record:{ state:'unavailable' } });
const blocked = () => new RequestError(409,'SCORING_CONFIGURATION_REQUIRED','The scoring effect cannot be verified');
const stale = () => new RequestError(412,'PRECONDITION_FAILED','Reload the current scoring context');
export const nonActivityResultRef = (recordId: string) => 'training-evidence:' + recordId;
export const nonActivityRevisionRef = (row:Pick<CurrentTrainingEvidence,'recordId'|'revision'>) => `${nonActivityResultRef(row.recordId)}:${row.revision}`;

export function nonActivityRules(bound: Pick<BoundEvidencePolicy,'compiled'>, group?:string) {
	return Object.values(bound.compiled.interpretation.rules).filter(item => item !== undefined).filter(item =>
		(!group || item.group.key === group) && item.group.key !== '2.2' && item.rule.metadata.scoring.eligibility === 'reviewed' &&
		item.rule.metadata.scoring.allowedLanes.includes('non_activity'));
}

export function declarativeNonActivityRecord(bound:BoundEvidencePolicy,current:CurrentTrainingEvidence|undefined,
	resolution:Pick<Awaited<ReturnType<typeof readTrainingPolicyEntitlements>>,'kind'|'outcomes'>):EffectiveRecord {
	if (resolution.kind !== 'resolved') return { state:'unavailable' };
	if (!current) return { state:'missing' };
	if (current.policyKey !== bound.binding.policyKey || current.interpretationRevision !== bound.binding.interpretationRevision) {
		return { state:'integrity_conflict' };
	}
	const ref = nonActivityResultRef(current.recordId), revision = String(current.revision);
	if (current.status === 'revoked') return { state:'revoked',ref,revision };
	const outcome = resolution.outcomes.find(item => item.id === current.recordId);
	if (current.entry?.kind !== 'rule' || current.entry.policyProof?.lane !== 'non_activity' ||
		!current.ruleKey || !nonActivityRules(bound,current.group).some(item => item.rule.ruleKey === current.ruleKey) ||
		outcome?.state !== 'effective' || outcome.points === null || current.points !== outcome.points) return { state:'unknown' };
	return { state:'recorded',ref,revision,rule:{ policyKey:current.policyKey,ruleKey:current.ruleKey },effectivePoints:String(outcome.points) };
}

async function reviewProof(db: PoolClient, current: CurrentTrainingEvidence, lock: boolean): Promise<Proof | undefined> {
	const { rows:[proof] } = await db.query<Proof & { actor: string; inputRows: number[] }>(`
		SELECT e.review_id AS "reviewId",e.audit_id::text AS "auditId",e.actor_user_id AS actor,e.input_rows AS "inputRows"
		FROM "TrainingEvidenceEvent" e JOIN "TrainingEvidenceReview" r USING (review_id)
		WHERE e.record_id=$1 AND e.revision=$2 AND r.activity_id IS NULL AND r.faculty_id IS NOT NULL
			AND r.semester_id=$3 AND r.policy_key=$4 AND r.interpretation_revision=$5
			AND r.receipt->>'reviewId'=r.review_id::text AND r.receipt->'rows' @> jsonb_build_array(
				jsonb_build_object('recordId',e.record_id::text,'revision',e.revision,'changed',true))
		${lock ? 'FOR SHARE OF r' : ''}
	`,[current.recordId,current.revision,current.semesterId,current.policyKey,current.interpretationRevision]);
	if (!proof) return;
	if (current.ruleKey) {
		const verified = await db.query(`SELECT FROM "TrainingPolicyEvidence"
			WHERE evidence_id=$1 AND student_user_id=$2 AND semester_id=$3 AND activity_id IS NULL
				AND policy_key=$4 AND rule_key=$5 AND reviewed_points=$6 AND verified_by_user_id=$7
				AND status='verified' AND occurrence_key=$8 AND evidence_ref=$9
			${lock ? 'FOR SHARE' : ''}
		`,[current.evidenceId,current.studentId,current.semesterId,current.policyKey,current.ruleKey,current.points,proof.actor,
			'function7:'+current.recordId+':'+current.revision,'function7-review:'+proof.reviewId+':rows:'+proof.inputRows.join(',')]);
		if (!verified.rowCount) return;
	}
	return { reviewId:proof.reviewId,auditId:proof.auditId };
}

export class NonActivityAppealApproval {
	private readonly lifecycle: TrainingEvidenceLifecycle;
	private readonly assessment: TrainingAssessmentPublisher;

	constructor(pool: Pick<Pool,'connect'>, private readonly authority: NonActivityAppealAuthority, private readonly signingKey: string) {
		if (!signingKey) throw new Error('Non-activity Appeal approval requires a signing key');
		this.lifecycle = new TrainingEvidenceLifecycle(pool,authority);
		this.assessment = new TrainingAssessmentPublisher(pool,authority.faculty);
	}

	private async target(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, command?: NonActivityProofReview): Promise<Target | undefined> {
		if (head.kind !== 'non_activity_score_appeal' || head.appealId !== null || assignment.scope.kind !== 'faculty') return;
		const { rows:[filed] } = await db.query<FiledSubject>(`SELECT policy_subject AS "subjectRef",claim,disputed_result_ref AS "disputedRef"
			FROM "ManagedRequest" WHERE request_id=$1`,[head.id]);
		if (!filed) return;
		const semesterId = String(head.semesterId);
		const subject = await this.authority.subject(db,{ actor:assignment.managerId,studentId:head.ownerId,semesterId,subjectRef:filed.subjectRef });
		if (!subject?.group.trim() || subject.facultyId !== assignment.scope.id || !subject.revision.trim() ||
			subject.occurrenceRef !== undefined && (!subject.occurrenceRef.trim() ||
				subject.occurrenceRef.trim() !== subject.occurrenceRef || subject.occurrenceRef.length > 200)) return;
		const scope = { kind:'faculty' as const,facultyId:subject.facultyId,semesterId };
		let occurrenceRef = subject.occurrenceRef;
		if (subject.newOccurrence) {
			if (filed.claim !== 'missing') return;
			if (command) {
				if (command.recordChange.operation !== 'record_missing') return invalidRequest('Record the missing achievement');
				occurrenceRef = reviewedOccurrenceRef(command.recordChange.occurrenceReference);
				if (!occurrenceRef) return invalidRequest('Provide the verified issuer and achievement reference');
			}
		}
		const identity = { studentId:head.ownerId,group:subject.group,occurrenceRef };
		return { subject,filed,scope,identity,lockKey:filed.subjectRef === assessmentContextSubject
			? JSON.stringify([assessmentContextSubject,head.ownerId,semesterId]) : trainingEvidenceLockKey(scope,identity) };
	}

	private async statusContext(db:PoolClient,head:ManagedRequest,assignment:RequestAssignment,heldKey?:string) {
		if (head.status !== 'under_review' && head.status !== 'additional_information_required') return;
		const target = await this.target(db,head,assignment);
		if (target?.filed.subjectRef !== assessmentContextSubject || target.filed.claim !== 'incorrect' ||
			(heldKey !== undefined && heldKey !== target.lockKey)) return;
		const { scope } = target;
		const fence = await authorizeTrainingEvidenceFaculty(db,{ actor:assignment.managerId,facultyId:scope.facultyId,
			semesterId:scope.semesterId,studentIds:[head.ownerId] },this.authority.faculty).catch(error => {
			if (error instanceof Function7Error) return null;
			throw error;
		});
		if (!fence) return;
		const current = await readCurrentAssessment(db,head.ownerId,scope.semesterId);
		if (!current || !isManualAssessment(current) || target.filed.disputedRef !== assessmentContextSubject+':'+current.verifiedAt) return;
		return { scope,fence,current,facts:{ discipline:current.discipline,disability:current.disability,suspended:current.suspended,
			expelled:current.expelled,handbookStatus:current.handbookStatus ?? null } };
	}

	private async selectAssessment(db:PoolClient,head:ManagedRequest,assignment:RequestAssignment,bound:BoundEvidencePolicy,
		command:NonActivityProofReview,heldKey?:string) {
		const ready = await this.statusContext(db,head,assignment,heldKey);
		if (!ready || await trainingPolicyRetiredForWrites(db,bound.binding.policyKey)) throw stale();
		const change = command.recordChange;
		if (change.operation !== 'correct' || change.value.kind !== 'assessment_context' || !change.policyProof?.eligible ||
			!command.evidenceIds.includes(change.policyProof.evidenceId)) return invalidRequest('Verify the supported assessment context and evidence');
		await requireCurrentDecisionEvidence(db,head,command.evidenceIds);
		if (requestFingerprint(ready.facts) === requestFingerprint(change.value.facts)) throw blocked();
		const comparison = requestFingerprint([head.id,head.version,head.revision,assignment,bound.binding,ready,
			change.value.facts,change.policyProof.evidenceId,[...command.evidenceIds].sort(),command.verificationBasis]);
		const decisionToken = createHmac('sha256',this.signingKey).update('assessment-context:'+comparison).digest('base64url');
		return { ...ready,updated:change.value.facts,evidenceId:change.policyProof.evidenceId,comparison,decisionToken };
	}

	async lock(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, command?: NonActivityAppealCommand) {
		const target = await this.target(db,head,assignment,command);
		if (target) {
			const change = command?.recordChange;
			const proof = change?.policyProof;
			const prior = proof && change?.operation === 'revoke' ? await readTrainingEvidenceIdentity(db,target.scope,target.identity) : undefined;
			const ref = change?.operation === 'revoke' && prior?.entry?.kind === 'rule'
				? prior.entry.policyProof?.achievementRef : reviewedOccurrenceRef(proof?.achievementReference);
			await lockTrainingPolicyOccurrences(db,[target.lockKey,...(proof ? [JSON.stringify([head.ownerId,'declarative-evidence']),
				JSON.stringify([head.ownerId,target.scope.semesterId,'declarative-evidence']),...(ref ? [policyOccurrenceKey(head.ownerId,ref)] : [])] : [])]);
		}
		return target?.lockKey;
	}

	private async declarativeContext(db:PoolClient,head:ManagedRequest,assignment:RequestAssignment,bound:BoundEvidencePolicy,
		command?:NonActivityProofReview, heldKey?:string) {
		if (head.status !== 'under_review' && head.status !== 'additional_information_required') return;
		const target = await this.target(db,head,assignment,command);
		if (!target) return;
		if (heldKey !== undefined && target.lockKey !== heldKey) throw stale();
		const { scope,identity,subject,filed } = target;
		let fence:string;
		try {
			fence = await authorizeTrainingEvidenceFaculty(db,{ actor:assignment.managerId,facultyId:scope.facultyId,
				semesterId:scope.semesterId,studentIds:[head.ownerId] },this.authority.faculty);
		} catch (error) {
			if (error instanceof Function7Error) return;
			throw error;
		}
		const choices = nonActivityRules(bound,identity.group).filter(item => subject.ruleKeys.includes(item.rule.ruleKey) &&
			(filed.claim !== 'missing' || !item.group.assessment?.measurement) &&
			item.group.scope === (subject.newOccurrence || identity.occurrenceRef !== undefined ? 'occurrence' : 'semester'));
		if (!choices.length) return;
		const resolution = await readTrainingPolicyEntitlements(db,bound,head.ownerId,{ kind:'read',semesterId:scope.semesterId });
		const current = subject.newOccurrence && !identity.occurrenceRef ? undefined :
			await readTrainingEvidenceIdentity(db,scope,identity,heldKey !== undefined);
		const record = declarativeNonActivityRecord(bound,current,resolution);
		const disputed = filed.disputedRef;
		if (filed.claim !== 'missing' && (!current || disputed !== nonActivityRevisionRef(current))) {
			return { target,fence,choices:[],current,record:{ state:'integrity_conflict' } as EffectiveRecord };
		}
		return { target,fence,choices,current,record };
	}

	private async selectDeclarativeProof(db:PoolClient,head:ManagedRequest,assignment:RequestAssignment,bound:BoundEvidencePolicy,
		command:NonActivityProofReview,heldKey?:string) {
		const ready = await this.declarativeContext(db,head,assignment,bound,command,heldKey);
		if (!ready) throw blocked();
		const { target,current,record,fence } = ready;
		const { scope,identity,subject,filed } = target;
		const change = command.recordChange;
		if (change.operation !== ({ missing:'record_missing',incorrect:'correct',revoke:'revoke' } as const)[filed.claim] ||
			(change.operation !== 'revoke' && (change.value.kind !== 'rule' || change.value.rule.policyKey !== bound.binding.policyKey ||
				change.value.requestedPoints !== undefined)) ||
			!change.policyProof?.eligible || !command.evidenceIds.includes(change.policyProof.evidenceId)) {
			return invalidRequest('Provide the structured proof and operation for the filed subject');
		}
		if (record.state !== 'missing' && record.state !== 'recorded' || filed.claim !== 'missing' && !current) throw blocked();
		const revoking = change.operation === 'revoke';
		const prior = current?.entry?.kind === 'rule' ? current.entry.policyProof : undefined;
		if (revoking && !prior) throw blocked();
		const eligibleChoice = !revoking && change.value.kind === 'rule' ? change.value.rule.ruleKey : current?.ruleKey;
		const choice = ready.choices.find(item => item.rule.ruleKey === eligibleChoice);
		if (!choice) throw blocked();
		const facts = (revoking ? prior!.facts : change.policyProof.facts) as Parameters<typeof verifyReviewedPolicyProof>[1]['facts'];
		const band = !revoking && choice.group.assessment?.measurement && selectBand(bound.compiled.interpretation,choice.group.key,facts);
		if (band && !('capability' in band)) throw blocked();
		const ruleKey = band && 'capability' in band ? band.capability.rule.ruleKey : choice.rule.ruleKey;
		if (!ready.choices.some(item => item.rule.ruleKey === ruleKey)) throw blocked();
		const occurrence = identity.occurrenceRef;
		const occurredAt = actualInstant(revoking ? prior!.occurredAt : change.policyProof.occurredAt);
		const achievementRef = revoking ? prior!.achievementRef : reviewedOccurrenceRef(change.policyProof.achievementReference);
		if (!revoking && (occurrence && (!occurredAt || !change.occurrenceBasis) || !occurrence && change.policyProof.occurredAt !== undefined ||
			change.occurrenceReference && (!occurrence || reviewedOccurrenceRef(change.occurrenceReference) !== occurrence) ||
			change.policyProof.achievementReference && !achievementRef)) return invalidRequest('Verify the exact occurrence and applicable instant');
		await requireCurrentDecisionEvidence(db,head,command.evidenceIds);
		const input = {
			ruleKey,packageDigest:bound.compiled.digest,populationRef:bound.binding.populationRef,lane:'non_activity' as const,eligible:true,
			unit:occurrence ? { kind:'occurrence' as const,occurrenceKind:choice.group.occurrenceKind!,occurrenceRef:occurrence } : { kind:'semester' as const },
			...(occurredAt && { occurredAt }),...(achievementRef && { achievementRef }),
			source:{ kind:'request_evidence' as const,evidenceId:change.policyProof.evidenceId,requestId:head.id,revision:String(head.revision) },
			facts,
		};
		const proof = await verifyReviewedPolicyProof(db,input,bound,{ studentId:head.ownerId,semesterId:scope.semesterId,
			activityId:null,lane:'non_activity',reviewId:head.id,reviewRevision:head.revision,actor:assignment.managerId },head);
		const entry = { kind:'rule' as const,ruleKey };
		const proposed = validateDeclarativePolicyEntry(bound.compiled.interpretation,entry,policyProofContext(proof));
		if (!revoking && proposed.status !== 'eligible' && proposed.status !== 'confirmed_zero') throw blocked();
		const points = !revoking && 'points' in proposed ? proposed.points : null;
		const base = { ...identity,rowId:'1',inputRows:[1],expectedRevision:current?.revision ?? 0,policyProofInput:input,reason:command.verificationBasis };
		const row:EvidenceReviewRow = revoking ? { ...base,operation:'revoke' } : { ...base,entry,operation:current ? 'correct' : 'confirm' };
		const comparison = await readTrainingPolicyEntitlements(db,bound,head.ownerId,scope,[{
			row,ruleKey:revoking ? null : ruleKey,points,status:revoking ? 'revoked' : 'confirmed',policyProof:proof,
		}]);
		const outcome = comparison.outcomes.find(item => item.id === row.rowId);
		if (comparison.kind !== 'resolved' || !revoking && (outcome?.state !== 'effective' || outcome.points !== points)) throw blocked();
		const semantic = (value:typeof proof) => [value.ruleKey,value.unit,value.achievementRef ?? null,
			actualInstant(value.occurredAt) ?? null,value.facts,value.eligible];
		const matching = !revoking && !!prior && current?.points === points && canonicalPolicyJson(semantic(prior)) === canonicalPolicyJson(semantic(proof));
		if (filed.claim === 'missing' && current && !matching || !matching && await trainingPolicyRetiredForWrites(db,bound.binding.policyKey)) throw blocked();
		const beforeProof = current && await reviewProof(db,current,heldKey !== undefined);
		if (current && !beforeProof) throw blocked();
		const fingerprint = requestFingerprint([head.id,head.version,head.revision,assignment,target,bound.binding,fence,
			current,beforeProof,proof,comparison.comparison,outcome,command.verificationBasis,revoking ? null : change.occurrenceBasis,[...command.evidenceIds].sort()]);
		const token = createHmac('sha256',this.signingKey).update('non-activity-appeal-proof:'+fingerprint).digest('base64url');
		return { token,row,proof,matching,record,current,beforeProof,target,fence,comparison:comparison.comparison,points };
	}

	async preview(db:PoolClient,head:ManagedRequest,assignment:RequestAssignment,command:NonActivityProofReview) {
		const bound = await readDeclarativeWorkflowPolicy(db,String(head.semesterId));
		if (bound?.kind !== 'resolved') throw blocked();
		if (command.recordChange.operation === 'correct' && command.recordChange.value.kind === 'assessment_context') {
			const preview = await this.selectAssessment(db,head,assignment,bound,command);
			return { decisionToken:preview.decisionToken,points:null };
		}
		try {
			const result = await this.selectDeclarativeProof(db,head,assignment,bound,command);
			return { decisionToken:result.token,points:result.points,
				...(result.matching && 'ref' in result.record && { relatedResultRef:result.record.ref }) };
		} catch (error) {
			if (error instanceof Function7Error) return invalidRequest('Supply valid rule facts and verify the current evidence');
			throw error;
		}
	}

	private async compare(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, heldKey?: string,
		command?: NonActivityAppealCommand): Promise<Comparison> {
		if (head.status !== 'under_review' && head.status !== 'additional_information_required') return unavailable();
		const target = await this.target(db,head,assignment,command);
		if (!target) return unavailable();
		if (heldKey !== undefined && target.lockKey !== heldKey) throw stale();
		const { scope,identity,subject,filed } = target;
		let fence: string;
		try {
			fence = await authorizeTrainingEvidenceFaculty(db,{ actor:assignment.managerId,facultyId:scope.facultyId,
				semesterId:scope.semesterId,studentIds:[identity.studentId] },this.authority.faculty);
		} catch (error) {
			if (error instanceof Function7Error) return unavailable();
			throw error;
		}
		if (!await hasActivityPolicyAccess(db,['TrainingEvidenceState','TrainingEvidenceEvent','TrainingEvidenceReview','TrainingPolicyEvidence'])) {
			return unavailable();
		}
		const historical = await readHistoricalTrainingPolicy(db,scope.semesterId);
		if (historical.kind !== 'resolved') return unavailable();
		const { policy,binding } = historical;
		const occurrenceSubject = subject.newOccurrence || identity.occurrenceRef !== undefined;
		if (occurrenceSubject ? ![...policy.rules.values()].some(rule => rule.scope === 'occurrence' && rule.group === identity.group)
			: !policy.assessments.has(identity.group)) return unavailable();

		const current = subject.newOccurrence && !identity.occurrenceRef ? undefined :
			await readTrainingEvidenceIdentity(db,scope,identity,heldKey !== undefined);
		const ref = current && nonActivityResultRef(current.recordId);
		if (filed.disputedRef && filed.disputedRef !== ref && filed.disputedRef !== current?.recordId) return unavailable();
		let proof: Proof | undefined;
		let record: EffectiveRecord = { state:'missing' };
		if (current) {
			if (current.policyKey !== binding.policyKey || current.interpretationRevision !== binding.interpretationRevision) {
				return { record:{ state:'integrity_conflict' } };
			}
			proof = await reviewProof(db,current,heldKey !== undefined);
			if (!proof) return { record:{ state:'integrity_conflict' } };
			if (current.status === 'unknown') return { record:{ state:'unknown' } };
			if (current.status === 'revoked') record = { state:'revoked',ref:ref!,revision:String(current.revision) };
			else {
				const value = current.entry && validateTrainingPolicyEntry(policy,current.entry);
				if (!value || value.kind !== 'accepted' || value.group !== identity.group ||
					(value.rule?.key ?? null) !== current.ruleKey || value.points !== current.points ||
					(value.rule?.scope === 'occurrence') !== (identity.occurrenceRef !== undefined) ||
					current.entry?.kind === 'unknown' || value.orientation === 'unknown') return { record:{ state:'integrity_conflict' } };
				const statusValueRef = Object.entries(subject.statusValues ?? {}).find(([,status]) => status === value.orientation)?.[0];
				if (value.orientation && !statusValueRef) return unavailable();
				record = { state:'recorded',ref:ref!,revision:String(current.revision),
					...(current.ruleKey && { rule:{ policyKey:current.policyKey,ruleKey:current.ruleKey } }),
					...(current.points !== null && { effectivePoints:String(current.points) }),
					...(statusValueRef && { statusValueRef }) };
			}
		}
		if (record.state === 'revoked' && filed.claim !== 'revoke' || record.state === 'missing' && filed.claim !== 'missing') return { record };
		const fingerprint = requestFingerprint(subject.newOccurrence
			? [head.id,head.version,head.revision,assignment,subject,filed,binding,fence]
			: [head.id,head.version,head.revision,assignment,target,binding,fence,current,proof]);
		const token = createHmac('sha256',this.signingKey).update('non-activity-appeal-decision:'+fingerprint).digest('base64url');
		return { record,ready:{ token,target,historical,fence,current,proof } };
	}

	async review(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, includeDisplay = true) {
		const bound = await readDeclarativeWorkflowPolicy(db,String(head.semesterId));
		if (bound) {
			const status = bound.kind === 'resolved' ? await this.statusContext(db,head,assignment) : undefined;
			if (status) return { context:{ nonActivityProofRequired:true,assessmentContext:status.facts,relatedSourceState:'recorded' as const,
				blockerCodes:[],duplicateReview:{ priorResults:[],comparators:'available' as const } },canApprove:true };
			const ready = bound.kind === 'resolved' ? await this.declarativeContext(db,head,assignment,bound) : undefined;
			const record = ready?.record ?? { state:'unavailable' as const };
			const available = !!ready?.choices.length && (record.state === 'missing' || record.state === 'recorded');
			const context: Partial<RequestSchemas['ReviewContext']> = { nonActivityProofRequired:true,effectiveRecord:record,
				relatedSourceState:record.state,blockerCodes:available ? [] : ['SCORING_CONFIGURATION_REQUIRED'],
				duplicateReview:{ priorResults:[],comparators:available ? 'available' : 'essential_unavailable' },
				...(available && bound.kind === 'resolved' && { policyChoices:ready.choices.map(({ rule,group }) => ({
					rule:{ policyKey:bound.binding.policyKey,ruleKey:rule.ruleKey },semesterId:bound.binding.semesterId,
					label:rule.metadata.description ?? rule.ruleKey,display:includeDisplay ? compiledDisplay(bound.compiled,'rule',rule.ruleKey) : undefined,
                    ...(includeDisplay ? criterionMetadata(bound.compiled,group.sectionKey) : {}),proofFacts:policyProofFactControls(rule,'non_activity',bound.compiled.interpretation.rules[rule.ruleKey]?.group),
				})) }),...('ref' in record && { relatedResultRef:record.ref }) };
			return { context,canApprove:available && (ready.target.filed.claim === 'missing' ? record.state === 'missing' : record.state === 'recorded') };
		}
		const { record,ready } = await this.compare(db,head,assignment);
		const text = ready && includeDisplay ? await new TrainingPolicyTextRepository(db).load(ready.historical.binding.policyKey) : undefined;
		const context: Pick<RequestSchemas['ReviewContext'], 'relatedSourceState' | 'relatedResultRef' | 'effectiveRecord' |
			'decisionToken' | 'blockerCodes' | 'duplicateReview' | 'policyChoices'> = {
			effectiveRecord:record,relatedSourceState:record.state,
			blockerCodes:ready ? [] : ['SCORING_CONFIGURATION_REQUIRED'],
			duplicateReview:{ priorResults:[],comparators:ready ? 'available' : 'essential_unavailable' },
			...(ready && { decisionToken:ready.token,policyChoices:ready.target.subject.ruleKeys.flatMap(ruleKey => {
				const rule = ready.historical.policy.rules.get(ruleKey);
				return rule && rule.group === ready.target.identity.group && !rule.override ? [{
					rule:{ policyKey:ready.historical.binding.policyKey,ruleKey },semesterId:ready.target.scope.semesterId,label:rule.applicability,display:text?.display('rule',ruleKey),criterionCode:rule.section,
                    criterionDisplay:text?.display('section',rule.section),categoryDisplay:text?.display('category',String(rule.category)),
				}] : [];
			}) }),
			...('ref' in record && { relatedResultRef:record.ref }),
		};
		const canApprove = !!ready && (ready.target.filed.claim === 'missing' ? record.state === 'missing' : record.state === 'recorded');
		return { context,canApprove };
	}

	async decide(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, command: NonActivityAppealCommand, heldKey: string) {
		const bound = await readDeclarativeWorkflowPolicy(db,String(head.semesterId));
		if (bound) {
			if (bound.kind !== 'resolved') throw stale();
			if (command.recordChange.operation === 'correct' && command.recordChange.value.kind === 'assessment_context') {
				if (command.kind !== 'approve') throw blocked();
				const selected = await this.selectAssessment(db,head,assignment,bound,command,heldKey);
				const supplied = Buffer.from(command.decisionToken);
				if (supplied.length !== selected.decisionToken.length || !timingSafeEqual(supplied,Buffer.from(selected.decisionToken))) throw stale();
				const after = await this.assessment.publishInTransaction(db,{ ...selected.scope,actor:assignment.managerId,
					studentId:head.ownerId,reason:command.verificationBasis,expectedVerifiedAt:selected.current.verifiedAt,facts:selected.updated });
				if (!await bindRequestScoringScope(db,head,assignment,true)) throw stale();
				return { outcome:'approved' as const,disposition:'approved',reason:null,note:command.note ?? null,
					effectRef:assessmentContextSubject+':'+after.sourceRef,basis:{ evidenceIds:command.evidenceIds,
						assessmentEvidenceId:selected.evidenceId,comparison:selected.comparison,scope:selected.scope,authorityFence:selected.fence,
						before:selected.current,after,policyKey:bound.binding.policyKey,interpretationRevision:bound.binding.interpretationRevision } };
			}
			return this.decideDeclarative(db,head,assignment,command,bound,heldKey);
		}
		const { ready,record } = await this.compare(db,head,assignment,heldKey,command);
		const supplied = Buffer.from(command.decisionToken);
		if (!ready || supplied.length !== ready.token.length || !timingSafeEqual(supplied,Buffer.from(ready.token))) throw stale();
		const { target,historical,current } = ready;
		const { scope,identity,subject,filed } = target;
		const { policy,binding } = historical;
		const change = command.recordChange;
		const expected = { missing:'record_missing',incorrect:'correct',revoke:'revoke' } as const;
		if (change.operation !== expected[filed.claim]) return invalidRequest('Use the operation for the filed claim');
		const base = { ...identity,rowId:'1',inputRows:[1],expectedRevision:current?.revision ?? 0,reason:command.verificationBasis };
		let row: EvidenceReviewRow;
		let matching: boolean;
		let requiredSessionsMet: boolean | undefined;
		if (change.operation === 'revoke') {
			row = { ...base,operation:'revoke' };
			matching = current?.status === 'revoked';
		} else {
			if (identity.occurrenceRef !== undefined && !change.occurrenceBasis) return invalidRequest('Document the verified occurrence');
			const value = change.value;
			if (value.kind === 'assessment_context') throw blocked();
			let entry: PolicyEntry;
			if (value.kind === 'status') {
				const status = subject.statusValues && Object.hasOwn(subject.statusValues,value.statusValueRef)
					? subject.statusValues[value.statusValueRef] : undefined;
				if (status !== 'completed' && status !== 'mandatory_not_completed') return invalidRequest('Select an approved status');
				entry = { kind:'orientation',status };
			} else {
				if (value.rule.policyKey !== binding.policyKey || !subject.ruleKeys.includes(value.rule.ruleKey)) {
					return invalidRequest('Select an applicable historical policy rule');
				}
				entry = { kind:'rule',ruleKey:value.rule.ruleKey,points:value.requestedPoints };
			}
			const applied = validateTrainingPolicyEntry(policy,entry);
			if (applied.kind !== 'accepted' || applied.group !== identity.group ||
				(applied.rule?.scope === 'occurrence') !== (identity.occurrenceRef !== undefined)) {
				return invalidRequest('Use a permitted result for this shared identity');
			}
			if (applied.rule?.requiresSessions) {
				if (change.requiredSessionsMet !== true) return invalidRequest('Verify the required sessions');
				requiredSessionsMet = true;
			}
			if (applied.rule?.config?.eligibility === 'first_round' && change.firstRoundCompleted !== true) {
				return invalidRequest('Verify first-round completion');
			}
			if (identity.occurrenceRef && (subject.newOccurrence || applied.rule?.requires)) {
				const claims = await readRecognitionOccurrenceComparison(db,policy,{ studentId:head.ownerId,ref:identity.occurrenceRef },true);
				if (!claims || claims.some(claim => !claim.group || !claim.section) ||
					change.occurrenceReference?.startsWith('existing:') && !claims.length ||
					applied.rule?.requires && !claims.some(
					claim => claim.semesterId === scope.semesterId && claim.ruleKey === applied.rule?.requires)) throw blocked();
			}
			row = { ...base,operation:change.operation === 'record_missing' ? 'confirm' : 'correct',entry };
			matching = current?.status === 'confirmed' && current.ruleKey === (applied.rule?.key ?? null) &&
				current.points === applied.points && (entry.kind !== 'orientation' ||
					current.entry?.kind === 'orientation' && current.entry.status === entry.status);
			if (command.kind === 'already_reflected' &&
				(await findEvidenceOccurrenceConflicts(db,policy,scope,[row],false)).size) throw blocked();
		}
		await requireCurrentDecisionEvidence(db,head,command.evidenceIds);
		const basis = { verificationBasis:command.verificationBasis,evidenceIds:command.evidenceIds,recordChange:change,requiredSessionsMet,
			...(change.operation !== 'revoke' && { firstRoundCompleted:change.firstRoundCompleted }),
			subjectRef:filed.subjectRef,scope,identity,authorityFence:ready.fence,subjectRevision:subject.revision,
			policyKey:binding.policyKey,interpretationRevision:binding.interpretationRevision,policyApprovalRef:binding.approvalRef,
			before:current ?? null,beforeProof:ready.proof ?? null };
		if (command.kind === 'already_reflected') {
			if (!matching || !('ref' in record)) throw blocked();
			if (command.relatedResultRef !== record.ref) return requestNotFound();
			return { outcome:'rejected' as const,disposition:'already_reflected',reason:command.reason,note:null,effectRef:null,
				basis:{ ...basis,relatedResultRef:record.ref } };
		}
		if (filed.claim === 'missing' ? !!current : current?.status !== 'confirmed' || matching) throw blocked();
		try {
			const review = await this.lifecycle.createReviewInTransaction(db,assignment.managerId,scope,[row]);
			const receipt = await this.lifecycle.confirmInTransaction(db,assignment.managerId,{
				reviewId:review.reviewId,revision:review.revision,confirmationKey:'requests-uc33:'+review.reviewId,
				rowIds:[row.rowId],acknowledgeChanges:true,
			});
			const [effect] = receipt.rows;
			if (receipt.rows.length !== 1 || !effect.changed || effect.revision !== row.expectedRevision + 1 ||
				current && effect.recordId !== current.recordId) throw stale();
			const afterProof = await reviewProof(db,effect.record,true);
			if (!afterProof || afterProof.reviewId !== receipt.reviewId) throw blocked();
			return { outcome:'approved' as const,disposition:'approved',reason:null,note:command.note ?? null,
				effectRef:nonActivityResultRef(effect.recordId)+':'+effect.revision,basis:{ ...basis,after:effect.record,afterProof } };
		} catch (error) {
			if (error instanceof Function7Error) throw blocked();
			throw error;
		}
	}

	private async decideDeclarative(db:PoolClient,head:ManagedRequest,assignment:RequestAssignment,command:NonActivityAppealCommand,
		bound:BoundEvidencePolicy,heldKey:string) {
		try {
			const selected = await this.selectDeclarativeProof(db,head,assignment,bound,command,heldKey).catch(error => {
				if (error instanceof Function7Error || error instanceof RequestError && error.status === 409) throw stale();
				throw error;
			});
			const supplied = Buffer.from(command.decisionToken);
			if (supplied.length !== selected.token.length || !timingSafeEqual(supplied,Buffer.from(selected.token))) throw stale();
			const { row,proof,matching,record,current,beforeProof,target,fence,comparison,points } = selected;
			const { scope,identity,subject,filed } = target;
			const { binding } = bound;
			const basis = { verificationBasis:command.verificationBasis,evidenceIds:command.evidenceIds,recordChange:command.recordChange,
				subjectRef:filed.subjectRef,scope,identity,authorityFence:fence,subjectRevision:subject.revision,policyKey:binding.policyKey,
				interpretationRevision:binding.interpretationRevision,policyApprovalRef:binding.approvalRef,
				before:current ?? null,beforeProof:beforeProof ?? null,comparison,points };
			if (command.kind === 'already_reflected') {
				if (!matching || record.state !== 'recorded') throw blocked();
				if (command.relatedResultRef !== record.ref) return requestNotFound();
				return { outcome:'rejected' as const,disposition:'already_reflected',reason:command.reason,note:null,effectRef:null,
					basis:{ ...basis,policyProof:proof,relatedResultRef:record.ref } };
			}
			if (matching) throw blocked();
			const review = await this.lifecycle.createReviewInTransaction(db,assignment.managerId,scope,[row],head);
			const confirmation = await this.lifecycle.confirmInTransaction(db,assignment.managerId,{
				reviewId:review.reviewId,revision:review.revision,confirmationKey:'requests-uc33:'+review.reviewId,
				rowIds:[row.rowId],acknowledgeChanges:true,
			},head);
			const [effect] = confirmation.rows;
			if (confirmation.rows.length !== 1 || !effect.changed || effect.revision !== row.expectedRevision+1 ||
				current && effect.recordId !== current.recordId) throw stale();
			const afterProof = await reviewProof(db,effect.record,true);
			const entry = effect.record.entry;
			const materializedProof = row.operation === 'revoke' ? review.rows[0]?.policyProof : entry?.kind === 'rule' ? entry.policyProof : undefined;
			if (!afterProof || afterProof.reviewId !== review.reviewId || !materializedProof || effect.record.points !== points ||
				(row.operation === 'revoke' ? effect.record.status !== 'revoked' : effect.record.status !== 'confirmed')) throw blocked();
			return { outcome:'approved' as const,disposition:'approved',reason:null,note:command.note ?? null,
				effectRef:nonActivityRevisionRef(effect),basis:{ ...basis,policyProof:materializedProof,after:effect.record,afterProof } };
		} catch (error) {
			if (error instanceof Function7Error) throw blocked();
			throw error;
		}
	}
}
