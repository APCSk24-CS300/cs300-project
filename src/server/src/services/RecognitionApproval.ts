import { compiledDisplay, criterionMetadata } from './PolicySelectorDisplay.ts';
import { TrainingPolicyTextRepository } from '../repositories/TrainingPolicyTextRepository.ts';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import { RequestError } from '../middleware/RequireRequestAccess.ts';
import { hasCompatibleLegacyAward, readRecognitionScoreTuple } from '../repositories/LegacyScoringConfiguration.ts';
import { readDeclarativeScoreProjection } from '../repositories/DeclarativeScoreProjection.ts';
import { hasCompleteScoringInventory } from '../repositories/ScoringInventory.ts';
import { readDeclarativeWorkflowPolicy, readHistoricalTrainingPolicy, trainingPolicyRetiredForWrites } from '../repositories/TrainingPolicyRepository.ts';
import { verifiedPolicyOccurrenceInSemester } from '../repositories/SemesterRepository.ts';
import { requestFingerprint, type ManagedRequest, type RequestAssignment } from '../repositories/RequestWorkflowRepository.ts';
import { requireCurrentDecisionEvidence } from './RequestEvidenceService.ts';
import { invalidRequest, type RequestSchemas } from './RequestInputs.ts';
import { lockTrainingPolicyOccurrences, readRecognitionOccurrenceComparison, readTrainingPolicyEntitlements } from './TrainingEvidenceOccurrence.ts';
import { policyProofContext, verifyReviewedPolicyProof, policyProofFactControls, type BoundEvidencePolicy } from './TrainingEvidenceProof.ts';
import { Function7Error } from './Function7Access.ts';
import { validateTrainingPolicyEntry } from './TrainingPolicyEvaluator.ts';
import { conflictsOnPolicyOccurrence, policyOccurrenceEntitlementRef, policyOccurrenceKey, reviewedOccurrenceRef } from './TrainingPolicyOccurrence.ts';

export type RecognitionCommand = Omit<RequestSchemas['ApproveRecognition'],'action'|'type'> & {
	kind:'approve'; recognition:true;
};
export type RecognitionReview = Pick<RecognitionCommand,'rule'|'occurrenceVerification'|'evidenceIds'|'recognitionProof'|'requestedPoints'>;
type Authorization = {
	occurrenceRef:string; occurredAt:string; revision:string;
	/** Compatibility projection only; the filed category is the shared ActivityCategory ID. */
	legacyCategory?:'volunteering'|'academic'|'other';
	choices:readonly { ruleKey:string; criterionId:string; policyVersionId:string; requiredSessionsMet?:boolean; firstRoundCompleted?:boolean }[];
};
type FiledRecognition = {
	subject:string; description:string;
	proposal:RequestSchemas['PolicyRuleRef']|null; originalProposal:RequestSchemas['PolicyRuleRef']|null;
};
/** Owner verifies the actual external occurrence, compatible score tuples and canonical identity through commit. */
export type RecognitionApprovalAuthority = (db: PoolClient, input: {
	head:ManagedRequest; assignment:RequestAssignment; filed:FiledRecognition;
}) => Promise<Authorization|null>;

const blocked = () => new RequestError(409,'SCORING_CONFIGURATION_REQUIRED','The scoring effect cannot be verified');
const stale = () => new RequestError(412,'PRECONDITION_FAILED','Reload the current scoring context');
const normalizedRef = (value: string, maximum: number) =>
	value.length > 0 && value.length <= maximum && value.trim() === value && !value.includes('\0');
const decimalId = (value: string) => /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;

export function declarativeRecognitionRules(compiled: BoundEvidencePolicy['compiled']) {
	return Object.values(compiled.interpretation.rules).filter(capability => capability !== undefined).filter(({ group,rule,category }) =>
		group.scope === 'occurrence' && rule.metadata.points > 0 &&
		compiled.interpretation.categoriesById[category]?.polarity === 'award' &&
		rule.metadata.scoring.calculation === 'fixed_integer' && rule.metadata.scoring.eligibility !== 'review_required' &&
		rule.metadata.scoring.allowedLanes.includes('recognition'));
}

export async function isInternalRecognitionSubject(db: PoolClient, subject: string, occurrenceRef?: string) {
	const { rows:[row] } = await db.query<{ internal:boolean }>(`SELECT EXISTS (SELECT FROM "Activity"
		WHERE activity_id=$1 OR activity_id=$2 OR lower(btrim(title))=lower(btrim($1))) AS internal`,[subject,occurrenceRef ?? null]);
	return row.internal;
}

export function actualInstant(value: string | undefined) {
	if (!value || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/i.test(value)) return;
	const local = Date.parse(value.slice(0,19)+'Z');
	const instant = Date.parse(value);
	if (Number.isFinite(instant) && Number.isFinite(local) &&
		new Date(local).toISOString().slice(0,19) === value.slice(0,19).toUpperCase()) {
		// Keep PostgreSQL's microseconds when verifying that the two representations agree.
		const micros = (value.match(/\.(\d+)/)?.[1] ?? '').padEnd(6,'0').slice(3);
		return new Date(instant).toISOString().slice(0,-1)+micros+'Z';
	}
}

export class RecognitionApproval {
	constructor(private readonly authority: RecognitionApprovalAuthority | undefined, private readonly signingKey: string,
		private readonly mayVerify?: (db:PoolClient, head:ManagedRequest, assignment:RequestAssignment) => Promise<boolean>) {
		if (!signingKey) throw new Error('Recognition approval requires a signing key');
	}

	private async target(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment) {
		if (head.kind !== 'external_recognition' || head.appealId !== null || assignment.scope.kind !== 'faculty') return;
		const { rows:[filed] } = await db.query<FiledRecognition>(`
			SELECT h.external_subject AS subject,r.description,r.proposed_rule AS proposal,
				first.proposed_rule AS "originalProposal"
			FROM "ManagedRequest" h JOIN "ManagedRequestRevision" r ON r.request_id=h.request_id AND r.revision=h.current_revision
			JOIN "ManagedRequestRevision" first ON first.request_id=h.request_id AND first.revision=1
			WHERE h.request_id=$1`,[head.id]);
		if (!filed) return;
		if (!this.authority) {
			if (!await this.mayVerify?.(db,head,assignment)) return;
			return { filed,source:undefined,key:undefined };
		}
		const source = await this.authority(db,{ head,assignment,filed });
		if (!source || !normalizedRef(source.occurrenceRef,200) || !actualInstant(source.occurredAt) || !source.revision.trim()) return;
		return { filed,source,key:policyOccurrenceKey(head.ownerId,source.occurrenceRef) };
	}

	async lock(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, command: RecognitionCommand) {
		const target = await this.target(db,head,assignment);
		if (!target) return;
		const ref = target.source?.occurrenceRef ?? reviewedOccurrenceRef(command.occurrenceVerification.sourceReference);
		if (!ref) return invalidRequest('Provide the verified issuer and achievement reference');
		const key = policyOccurrenceKey(head.ownerId,ref);
		await lockTrainingPolicyOccurrences(db,[key,JSON.stringify([head.ownerId,'declarative-evidence']),
			JSON.stringify([head.ownerId,String(head.semesterId),'declarative-evidence'])]);
		return key;
	}

	private async declarativeContext(db:PoolClient, head:ManagedRequest, assignment:RequestAssignment, bound:BoundEvidencePolicy) {
		if (head.status !== 'under_review' && head.status !== 'additional_information_required' ||
			await trainingPolicyRetiredForWrites(db,bound.binding.policyKey)) return;
		const target = await this.target(db,head,assignment);
		if (!target || await isInternalRecognitionSubject(db,target.filed.subject)) return;
		const choices = declarativeRecognitionRules(bound.compiled).filter(({ rule }) =>
			!target.source || target.source.choices.some(choice => choice.ruleKey === rule.ruleKey));
		return { ...target,choices };
	}

	private async selectProof(db:PoolClient, head:ManagedRequest, assignment:RequestAssignment, bound:BoundEvidencePolicy,
		command:RecognitionReview, lock?:string) {
		const ready = await this.declarativeContext(db,head,assignment,bound);
		if (!ready) throw blocked();
		const { source,filed } = ready;
		const { binding } = bound;
		const { semesterId } = binding;
		const { ruleKey } = command.rule;
		const capability = ready.choices.find(item => item.rule.ruleKey === ruleKey);
		const occurrence = actualInstant(command.occurrenceVerification.occurredAt);
		const occurrenceRef = source?.occurrenceRef ?? reviewedOccurrenceRef(command.occurrenceVerification.sourceReference);
		const review = command.recognitionProof;
		if (!capability || command.rule.policyKey !== binding.policyKey || !occurrence || !occurrenceRef ||
			source && occurrence !== actualInstant(source.occurredAt) || review?.externalSubjectVerified !== true || review.eligible !== true ||
			!command.evidenceIds.includes(review.evidenceId)) return invalidRequest('Verify the external occurrence, rule and current evidence');
		if (lock !== undefined && lock !== policyOccurrenceKey(head.ownerId,occurrenceRef)) throw stale();
		if (await isInternalRecognitionSubject(db,filed.subject,occurrenceRef)) return invalidRequest('Use a score appeal for an internal Activity');
		const facts = { ...review.facts };
		const firstRound = command.occurrenceVerification.firstRoundCompleted;
		if (firstRound !== undefined) {
			const fact = facts['competition.firstRoundCompleted'];
			if (fact && fact.value !== firstRound) return invalidRequest('Resolve the first-round evidence');
			facts['competition.firstRoundCompleted'] = { status:'verified', value:firstRound };
		}
		const achievementRef = review.achievementReference ? reviewedOccurrenceRef(review.achievementReference) : occurrenceRef;
		if (!achievementRef) return invalidRequest('Supply a verified achievement reference');
		await requireCurrentDecisionEvidence(db,head,command.evidenceIds);
		const proof = await verifyReviewedPolicyProof(db,{
			ruleKey,packageDigest:bound.compiled.digest,populationRef:binding.populationRef,lane:'recognition',eligible:true,
			unit:{ kind:'occurrence',occurrenceKind:capability.group.occurrenceKind!,occurrenceRef },achievementRef,occurredAt:occurrence,
			source:{ kind:'request_evidence',evidenceId:review.evidenceId,revision:String(head.revision),requestId:head.id },
			facts: facts as Parameters<typeof verifyReviewedPolicyProof>[1]['facts'],
		},bound,{ studentId:head.ownerId,semesterId,activityId:null,lane:'recognition',reviewId:head.id,
			reviewRevision:head.revision,actor:assignment.managerId },head).catch(error => {
			if (error instanceof Function7Error) return invalidRequest('Supply valid rule facts and verify the applicable occurrence instant');
			throw error;
		});
		const candidate = { id:'recognition-proposal',sourceRef:'request:'+head.id,sourceRevision:String(head.revision),
			ruleKey,activityId:null,achievementRef,context:policyProofContext(proof) };
		const comparison = await readTrainingPolicyEntitlements(db,bound,head.ownerId,{ kind:'read',semesterId },[],undefined,{ candidate });
		if (comparison.kind !== 'resolved') throw blocked();
		const outcome = comparison.outcomes.find(item => item.id === candidate.id);
		if (outcome?.state !== 'effective' || outcome.points === null) {
			throw new RequestError(409,'ENTITLEMENT_CONFLICT','The verified rule is ineligible or conflicts with an existing entitlement');
		}
		const points = outcome.points;
		if (command.requestedPoints !== undefined && command.requestedPoints !== points) return invalidRequest('Use the policy award amount');
		const choice = await readDeclarativeScoreProjection(db,bound,ruleKey,'recognition',points,true);
		if (!choice) throw blocked();
		const fingerprint = requestFingerprint([head.id,head.version,head.revision,assignment,binding,ready.filed,source?.revision,
			proof,command.occurrenceVerification.verificationBasis,[...command.evidenceIds].sort(),comparison.comparison,comparison.outcomes,choice,points]);
		const token = createHmac('sha256',this.signingKey).update('recognition-proof:'+fingerprint).digest('base64url');
		return { source,filed,binding,semesterId,occurrence,occurrenceRef,points,choice,token,proof,comparison:comparison.comparison,
			entitlementRef:policyOccurrenceEntitlementRef(head.ownerId,occurrenceRef,capability.group.key) };
	}

	async preview(db:PoolClient, head:ManagedRequest, assignment:RequestAssignment, command:RecognitionReview) {
		const bound = await readDeclarativeWorkflowPolicy(db,String(head.semesterId));
		if (bound?.kind !== 'resolved') throw blocked();
		const selected = await this.selectProof(db,head,assignment,bound,command);
		return { decisionToken:selected.token,points:selected.points };
	}

	private async compare(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, heldKey?: string) {
		if (head.status !== 'under_review' && head.status !== 'additional_information_required') return;
		const target = await this.target(db,head,assignment);
		if (!target) return;
		if (target.key && heldKey !== undefined && heldKey !== target.key) throw stale();
		const semesterId = String(head.semesterId);
		const historical = await readHistoricalTrainingPolicy(db,semesterId);
		if (historical.kind !== 'resolved' || await trainingPolicyRetiredForWrites(db, historical.binding.policyKey)) return;
		const { policy,binding } = historical;
		if (!target.source) {
			if (!await hasCompleteScoringInventory(db,[head.ownerId],['RecognitionEntitlement','TrainingEvidenceState','TrainingScoreRuleLink'])) return;
			const choices = [...policy.rules.values()].filter(rule => rule.scope === 'occurrence' && !rule.override &&
				rule.config?.eligibility !== 'review_required' &&
				(rule.points === null || rule.points >= 0)).map(rule => ({ ruleKey:rule.key }));
			const fingerprint = requestFingerprint([head.id,head.version,head.revision,head.ownerId,assignment,target.filed,binding]);
			const token = createHmac('sha256',this.signingKey).update('recognition-approval:'+fingerprint).digest('base64url');
			return { ...target,token,historical,claims:undefined,choices,semesterId };
		}
		const claims = await readRecognitionOccurrenceComparison(db,policy,{ studentId:head.ownerId,ref:target.source.occurrenceRef });
		if (!claims || claims.some(row => !row.group || !row.section)) return;
		const choices = target.source.choices.filter(choice => {
			const rule = policy.rules.get(choice.ruleKey);
			return rule?.scope === 'occurrence' && !rule.override &&
				(!rule.config || rule.config.eligibility !== 'review_required' && rule.points! >= 0) &&
				decimalId(choice.criterionId) && decimalId(choice.policyVersionId) &&
				(!rule.requiresSessions || choice.requiredSessionsMet === true) &&
				(rule.config?.eligibility !== 'first_round' || choice.firstRoundCompleted === true);
		});
		if (!choices.length || new Set(choices.map(choice => choice.ruleKey)).size !== choices.length) return;
		const fingerprint = requestFingerprint([head.id,head.version,head.revision,head.ownerId,assignment,target,binding,claims]);
		const token = createHmac('sha256',this.signingKey).update('recognition-approval:'+fingerprint).digest('base64url');
		return { ...target,token,historical,claims,choices,semesterId };
	}

	async review(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, includeDisplay = true): Promise<Pick<RequestSchemas['ReviewContext'],
		'blockerCodes'|'duplicateReview'|'decisionToken'|'recognitionProofRequired'|'policyChoices'>> {
		const bound = await readDeclarativeWorkflowPolicy(db,String(head.semesterId));
		if (bound) {
			if (bound.kind !== 'resolved') return { blockerCodes:['SCORING_CONFIGURATION_REQUIRED'],recognitionProofRequired:true,
				duplicateReview:{ priorResults:[],comparators:'essential_unavailable' as const } };
			const ready = await this.declarativeContext(db,head,assignment,bound);
			const choices: ReturnType<typeof declarativeRecognitionRules> = [];
			for (const candidate of ready?.choices ?? []) {
				const { rule } = candidate;
				if (await readDeclarativeScoreProjection(db,bound,rule.ruleKey,'recognition',rule.metadata.points,false)) choices.push(candidate);
			}
			return { blockerCodes:choices.length ? [] : ['SCORING_CONFIGURATION_REQUIRED'],recognitionProofRequired:true,
				duplicateReview:{ priorResults:[],comparators:'essential_unavailable' as const },
				policyChoices:choices.map(({ rule,group }) => ({ rule:{ policyKey:bound.compiled.policyKey,ruleKey:rule.ruleKey },
					semesterId:String(head.semesterId),label:rule.metadata.description ?? rule.ruleKey,display:includeDisplay ? compiledDisplay(bound.compiled,'rule',rule.ruleKey) : undefined,
                    ...(includeDisplay ? criterionMetadata(bound.compiled,group.sectionKey) : {}),
					proofFacts:policyProofFactControls(rule,'recognition') })) };
		}
		const context = await this.compare(db,head,assignment);
		const text = context && includeDisplay ? await new TrainingPolicyTextRepository(db).load(context.historical.binding.policyKey) : undefined;
		return {
			blockerCodes:context ? [] : ['SCORING_CONFIGURATION_REQUIRED'],
			duplicateReview:{ priorResults:[],comparators:context ? 'available' as const : 'essential_unavailable' as const },
			...(context && { decisionToken:context.token,policyChoices:context.choices.map(choice => ({
				rule:{ policyKey:context.historical.binding.policyKey,ruleKey:choice.ruleKey },
				semesterId:context.semesterId,label:context.historical.policy.rules.get(choice.ruleKey)!.applicability,
				display:text?.display('rule',choice.ruleKey),
                criterionCode:context.historical.policy.rules.get(choice.ruleKey)!.section,
                criterionDisplay:text?.display('section',context.historical.policy.rules.get(choice.ruleKey)!.section),
                categoryDisplay:text?.display('category',String(context.historical.policy.rules.get(choice.ruleKey)!.category)),
			})) }),
		};
	}

	async decide(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, command: RecognitionCommand, heldKey: string) {
		const bound = await readDeclarativeWorkflowPolicy(db,String(head.semesterId));
		if (bound) {
			if (bound.kind !== 'resolved') throw stale();
			const selected = await this.selectProof(db,head,assignment,bound,command,heldKey);
			const supplied = Buffer.from(command.decisionToken);
			if (supplied.length !== selected.token.length || !timingSafeEqual(supplied,Buffer.from(selected.token))) throw stale();
			return this.materialize(db,head,assignment,command,selected,{ policyProof:selected.proof,comparison:selected.comparison });
		}
		const ready = await this.compare(db,head,assignment,heldKey);
		const supplied = Buffer.from(command.decisionToken);
		if (!ready || supplied.length !== ready.token.length || !timingSafeEqual(supplied,Buffer.from(ready.token))) throw stale();
		const { source,filed,historical,semesterId } = ready;
		const { policy,binding } = historical;
		const ruleKey = command.rule.ruleKey;
		const occurrence = actualInstant(command.occurrenceVerification.occurredAt);
		if (!occurrence || source && occurrence !== actualInstant(source.occurredAt)) return invalidRequest('Verify the actual occurrence instant');
		if (policy.config && !await verifiedPolicyOccurrenceInSemester(db,semesterId,occurrence)) {
			return invalidRequest('Verify the occurrence in the designated assessment semester');
		}
		if (!ready.choices.some(item => item.ruleKey === ruleKey) || command.rule.policyKey !== binding.policyKey) return invalidRequest('Select an applicable historical rule');
		const entry = validateTrainingPolicyEntry(policy,{ kind:'rule',ruleKey,points:command.requestedPoints });
		if (entry.kind !== 'accepted' || !entry.rule || entry.points === null || entry.points < 0) {
			return invalidRequest('Provide an applicable score under the historical rule');
		}
		const { group,section,requires } = entry.rule;
		const occurrenceRef = source?.occurrenceRef ?? reviewedOccurrenceRef(command.occurrenceVerification.sourceReference);
		if (!occurrenceRef || policyOccurrenceKey(head.ownerId,occurrenceRef) !== heldKey) throw stale();
		const selected = source?.choices.find(item => item.ruleKey === ruleKey);
		const requiredSessionsMet = selected?.requiredSessionsMet ?? command.occurrenceVerification.requiredSessionsMet;
		if (entry.rule.requiresSessions && requiredSessionsMet !== true) return invalidRequest('Verify the required sessions');
		const firstRoundCompleted = selected?.firstRoundCompleted ?? command.occurrenceVerification.firstRoundCompleted;
		if (entry.rule.config?.eligibility === 'first_round' && firstRoundCompleted !== true) return invalidRequest('Verify first-round completion');
		const claims = ready.claims ?? await readRecognitionOccurrenceComparison(db,policy,{ studentId:head.ownerId,ref:occurrenceRef },true);
		if (!claims || claims.some(row => !row.group || !row.section)) throw blocked();
		if (!source && command.occurrenceVerification.sourceReference?.startsWith('existing:') && !claims.length) throw blocked();
		const entitlementRef = policyOccurrenceEntitlementRef(head.ownerId,occurrenceRef,group);
		const proposed = { semesterId,ruleKey,group,section,entitlementRef };
		if (claims.some(claim => claim.entitlementRef === entitlementRef) ||
			conflictsOnPolicyOccurrence([...claims,proposed],policy) ||
			requires && !claims.some(claim => claim.ruleKey === requires && claim.semesterId === semesterId)) {
			throw new RequestError(409,'ENTITLEMENT_CONFLICT','The verified scoring entitlement conflicts with an existing result or prerequisite');
		}
		await requireCurrentDecisionEvidence(db,head,command.evidenceIds);
		const choice = selected ?? await readRecognitionScoreTuple(db,semesterId,entry.points);
		if (!choice || selected && !await hasCompatibleLegacyAward(db, { ...choice, semesterId, points:entry.points })) throw blocked();
		return this.materialize(db,head,assignment,command,{ source,filed,binding,semesterId,occurrence,occurrenceRef,
			entitlementRef,choice,points:entry.points },{ requiredSessionsMet,firstRoundCompleted });
	}

	private async materialize(db:PoolClient,head:ManagedRequest,assignment:RequestAssignment,command:RecognitionCommand, selected:{
		source?:Authorization; filed:FiledRecognition; binding:Pick<BoundEvidencePolicy['binding'],'policyKey'|'interpretationRevision'|'approvalRef'>;
		semesterId:string; occurrence:string; occurrenceRef:string; entitlementRef:string; points:number;
		choice:{ criterionId:string; policyVersionId:string };
	}, lineage:{ requiredSessionsMet?:boolean; firstRoundCompleted?:boolean; policyProof?:unknown; comparison?:string }) {
		const { source,filed,binding,semesterId,occurrence,occurrenceRef,entitlementRef,choice,points } = selected;
		const { ruleKey } = command.rule;
		const { rows:[effect] } = await db.query<{ appealId:string; recognitionId:string; scoreId:string }>(`
			WITH approval AS (
				INSERT INTO "Appeal" (submitted_by_user_id,type,description,status,assigned_to_user_id,reviewed_by_user_id,response,submitted_at,reviewed_at)
				VALUES ($1,'recognition',$2,'approved',$3,$3,'Approved external recognition.', $4,clock_timestamp()) RETURNING appeal_id,reviewed_at
			), detail AS (
				INSERT INTO "RecognitionRequestDetail" (appeal_id,title,occurred_at,is_internal,category,target_semester_id,proposed_criterion_id)
				SELECT appeal_id,$5,$6,false,$7,$8,NULL FROM approval RETURNING appeal_id,title,occurred_at
			), recognized AS (
				INSERT INTO "Recognition" (appeal_id,student_user_id,title,occurred_at,semester_id,criterion_id,policy_version_id,verified_by_user_id,verified_at)
				SELECT appeal_id,$1,title,occurred_at,$8,$9,$10,$3,reviewed_at FROM detail JOIN approval USING(appeal_id)
				RETURNING recognition_id,appeal_id,verified_at
			), scored AS (
				INSERT INTO "TrainingScore" (recognition_id,policy_version_id,criterion_id,semester_id,base_points,weighted_points,points_awarded,awarded_by_user_id,awarded_at)
				SELECT recognition_id,$10,$9,$8,$11,$11,$11,$3,verified_at FROM recognized RETURNING score_id,recognition_id
			)
			SELECT appeal_id::text AS "appealId",recognition_id::text AS "recognitionId",score_id::text AS "scoreId"
			FROM scored JOIN recognized USING(recognition_id)`,
		[head.ownerId,filed.description,assignment.managerId,head.submittedAt,filed.subject,occurrence,source?.legacyCategory ?? 'other',
			semesterId,choice.criterionId,choice.policyVersionId,points]);
		await db.query(`INSERT INTO "RecognitionEntitlement"
			(score_id,student_id,occurrence_ref,entitlement_ref,policy_key,interpretation_revision,rule_key)
		VALUES ($1,$2,$3,$4,$5,$6,$7)`,[effect.scoreId,head.ownerId,occurrenceRef,entitlementRef,
			binding.policyKey,binding.interpretationRevision,ruleKey]);
		return { outcome:'approved' as const,disposition:'approved',reason:null,note:command.note ?? null,
			effectRef:'recognition:'+effect.recognitionId,basis:{ ...effect,semesterId,occurrenceRef,
				entitlementRef,occurrenceVerification:command.occurrenceVerification,authorityRevision:source?.revision ?? String(head.revision),
				interpretationRevision:binding.interpretationRevision,policyApprovalRef:binding.approvalRef,rule:command.rule,
				...lineage,originalProposal:filed.originalProposal,proposal:filed.proposal,requestedPoints:command.requestedPoints,points,
				evidenceIds:command.evidenceIds,verificationBasis:command.verificationBasis,
				entitlementBasis:command.entitlementBasis,ruleSelectionBasis:command.ruleSelectionBasis } };
	}
}
