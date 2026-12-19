import { TrainingPolicyTextRepository } from '../repositories/TrainingPolicyTextRepository.ts';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import { RequestError } from '../middleware/RequireRequestAccess.ts';
import { hasCompatibleLegacyAward, readRecognitionScoreTuple } from '../repositories/LegacyScoringConfiguration.ts';
import { hasCompleteScoringInventory } from '../repositories/ScoringInventory.ts';
import { readHistoricalTrainingPolicy, trainingPolicyRetiredForWrites } from '../repositories/TrainingPolicyRepository.ts';
import { verifiedPolicyOccurrenceInSemester } from '../repositories/SemesterRepository.ts';
import { requestFingerprint, type ManagedRequest, type RequestAssignment } from '../repositories/RequestWorkflowRepository.ts';
import { requireCurrentDecisionEvidence } from './RequestEvidenceService.ts';
import { invalidRequest, type RequestSchemas } from './RequestInputs.ts';
import { lockTrainingPolicyOccurrences, readRecognitionOccurrenceComparison } from './TrainingEvidenceOccurrence.ts';
import { validateTrainingPolicyEntry } from './TrainingPolicyEvaluator.ts';
import { conflictsOnPolicyOccurrence, policyOccurrenceEntitlementRef, policyOccurrenceKey, reviewedOccurrenceRef } from './TrainingPolicyOccurrence.ts';

export type RecognitionCommand = Omit<RequestSchemas['ApproveRecognition'],'action'|'type'> & {
	kind:'approve'; recognition:true;
};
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

function actualInstant(value: string | undefined) {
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
		await lockTrainingPolicyOccurrences(db,[key]);
		return key;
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

	async review(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, includeDisplay = true) {
		const context = await this.compare(db,head,assignment);
		const text = context && includeDisplay ? await new TrainingPolicyTextRepository(db).load(context.historical.binding.policyKey) : undefined;
		return {
			blockerCodes:context ? [] : ['SCORING_CONFIGURATION_REQUIRED'],
			duplicateReview:{ priorResults:[],comparators:context ? 'available' as const : 'essential_unavailable' as const },
			...(context && { decisionToken:context.token,policyChoices:context.choices.map(choice => ({
				rule:{ policyKey:context.historical.binding.policyKey,ruleKey:choice.ruleKey },
				semesterId:context.semesterId,label:context.historical.policy.rules.get(choice.ruleKey)!.applicability,
				display:text?.display('rule',choice.ruleKey),
			})) }),
		};
	}

	async decide(db: PoolClient, head: ManagedRequest, assignment: RequestAssignment, command: RecognitionCommand, heldKey: string) {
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
			semesterId,choice.criterionId,choice.policyVersionId,entry.points]);
		await db.query(`INSERT INTO "RecognitionEntitlement"
			(score_id,student_id,occurrence_ref,entitlement_ref,policy_key,interpretation_revision,rule_key)
		VALUES ($1,$2,$3,$4,$5,$6,$7)`,[effect.scoreId,head.ownerId,occurrenceRef,entitlementRef,
			binding.policyKey,binding.interpretationRevision,ruleKey]);
		return { outcome:'approved' as const,disposition:'approved',reason:null,note:command.note ?? null,
			effectRef:'recognition:'+effect.recognitionId,basis:{ ...effect,semesterId,occurrenceRef,
				entitlementRef,occurrenceVerification:command.occurrenceVerification,authorityRevision:source?.revision ?? String(head.revision),
				interpretationRevision:binding.interpretationRevision,policyApprovalRef:binding.approvalRef,rule:command.rule,
				requiredSessionsMet, firstRoundCompleted,
				originalProposal:filed.originalProposal,proposal:filed.proposal,requestedPoints:command.requestedPoints,points:entry.points,
				evidenceIds:command.evidenceIds,verificationBasis:command.verificationBasis,
				entitlementBasis:command.entitlementBasis,ruleSelectionBasis:command.ruleSelectionBasis } };
	}
}
