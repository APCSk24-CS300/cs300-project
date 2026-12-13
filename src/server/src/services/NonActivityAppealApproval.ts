import { TrainingPolicyTextRepository } from '../repositories/TrainingPolicyTextRepository.ts';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { RequestError, requestNotFound } from '../middleware/RequireRequestAccess.ts';
import { hasActivityPolicyAccess } from '../repositories/ActivityTrainingPolicyRepository.ts';
import {
	readTrainingEvidenceIdentity, type CurrentTrainingEvidence, type EvidenceIdentity, type EvidenceReviewRow, type EvidenceScope,
} from '../repositories/TrainingEvidenceRepository.ts';
import { readHistoricalTrainingPolicy } from '../repositories/TrainingPolicyRepository.ts';
import { requestFingerprint, type ManagedRequest, type RequestAssignment } from '../repositories/RequestWorkflowRepository.ts';
import { Function7Error } from './Function7Access.ts';
import { requireCurrentDecisionEvidence } from './RequestEvidenceService.ts';
import { invalidRequest, type RequestSchemas } from './RequestInputs.ts';
import { authorizeTrainingEvidenceFaculty, type FacultyEvidenceProvider } from './TrainingEvidenceFaculty.ts';
import { TrainingEvidenceLifecycle, type EvidenceDependencies } from './TrainingEvidenceLifecycle.ts';
import { findEvidenceOccurrenceConflicts, lockTrainingPolicyOccurrences, readRecognitionOccurrenceComparison, trainingEvidenceLockKey } from './TrainingEvidenceOccurrence.ts';
import { validateTrainingPolicyEntry, type PolicyEntry } from './TrainingPolicyEvaluator.ts';
import { reviewedOccurrenceRef } from './TrainingPolicyOccurrence.ts';

type Submission = {
	decisionToken: string; verificationBasis: string; evidenceIds: string[]; recordChange: RequestSchemas['UC22RecordChange'];
};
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

	constructor(pool: Pick<Pool,'connect'>, private readonly authority: NonActivityAppealAuthority, private readonly signingKey: string) {
		if (!signingKey) throw new Error('Non-activity Appeal approval requires a signing key');
		this.lifecycle = new TrainingEvidenceLifecycle(pool,authority);
	}

	private async target(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, command?: NonActivityAppealCommand): Promise<Target | undefined> {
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
		return { subject,filed,scope,identity,lockKey:trainingEvidenceLockKey(scope,identity) };
	}

	async lock(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, command?: NonActivityAppealCommand) {
		const target = await this.target(db,head,assignment,command);
		if (target) await lockTrainingPolicyOccurrences(db,[target.lockKey]);
		return target?.lockKey;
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
					rule:{ policyKey:ready.historical.binding.policyKey,ruleKey },semesterId:ready.target.scope.semesterId,label:rule.applicability,display:text?.display('rule',ruleKey),
				}] : [];
			}) }),
			...('ref' in record && { relatedResultRef:record.ref }),
		};
		const canApprove = !!ready && (ready.target.filed.claim === 'missing' ? record.state === 'missing' : record.state === 'recorded');
		return { context,canApprove };
	}

	async decide(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, command: NonActivityAppealCommand, heldKey: string) {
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
}
