import { usesOfficialBase } from './OfficialBase.ts';
import type { PoolClient } from 'pg';
import { readParticipationListVersion } from '../repositories/ParticipationListVersionRepository.ts';
import type { VersionSnapshot } from '../repositories/ParticipationListVersionRepository.ts';
import { readBoundDeclarativeTrainingPolicy } from '../repositories/TrainingPolicyRepository.ts';
import type { ManagedRequest } from '../repositories/RequestWorkflowRepository.ts';
import { verifiedDesignatedActivitySemester, verifiedPolicyOccurrenceInSemester } from '../repositories/SemesterRepository.ts';
import { Function7Error } from './Function7Access.ts';
import { requireCurrentDecisionEvidence } from './RequestEvidenceService.ts';
import { allowsDeclarativePolicyLane, type DeclarativeCandidateContext, type PolicyUnit } from './TrainingPolicyDeclarativeEvaluation.ts';
import type { PolicyLane, PolicyPredicate } from './TrainingPolicyDeclarativeModel.ts';
import { courseFeedbackFacts, evaluatePolicyPredicates, isPolicyFactValue, policyFactDefinition, scopedFactValue, type ScopedPolicyFacts } from './TrainingPolicyFacts.ts';

type EvidenceSource =
	| { kind: 'manager_review'; evidenceId: string; revision: string }
	| { kind: 'request_evidence'; evidenceId: string; revision: string; requestId: string };

export interface PolicyProofInput {
	ruleKey: string;
	packageDigest: string;
	lane: PolicyLane;
	populationRef: string;
	unit: PolicyUnit;
	achievementRef?: string;
	occurredAt?: string;
	source: EvidenceSource;
	facts: ScopedPolicyFacts;
	eligible: boolean | null;
}

export interface PolicyProof extends PolicyProofInput {
	version: 1;
	studentId: string;
	semesterId: string;
	activityId: string | null;
	review: { id: string; revision: number; reviewer: string; authority: 'manager_review' | 'request_review' };
}

export type PolicyProofTarget = {
	studentId: string; semesterId: string; activityId: string | null; lane: PolicyLane;
	reviewId: string; reviewRevision: number; actor: string;
};
export type BoundEvidencePolicy = Extract<Awaited<ReturnType<typeof readBoundDeclarativeTrainingPolicy>>, { kind: 'resolved' }>;

const ref = (value: unknown): value is string => typeof value === 'string' && value.length <= 200 &&
	value.trim() === value && value.length > 0 && !/[\p{Cc}\p{Cf}\uD800-\uDFFF]/u.test(value);
const instant = (value: unknown): value is string => typeof value === 'string' &&
	/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
const fields = (value: unknown, allowed: readonly string[]): value is Record<string, unknown> =>
	!!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => allowed.includes(key));
const inputKeys = ['ruleKey','packageDigest','lane','populationRef','unit','achievementRef','occurredAt','source','facts','eligible'];
const proofKeys = [...inputKeys,'version','studentId','semesterId','activityId','review'];

function invalid(): never {
	throw new Function7Error(422, 'INVALID_EVIDENCE_REVIEW', 'Supply an exact structured policy proof for this review');
}

function validateInput(input: PolicyProofInput, bound: BoundEvidencePolicy, target: PolicyProofTarget) {
	if (target.lane === 'base_activity' && usesOfficialBase(bound.compiled.interpretation)) return invalid();
	if (!fields(input, inputKeys) || !ref(input.ruleKey) || input.packageDigest !== bound.compiled.digest ||
		input.lane !== target.lane || input.populationRef !== bound.binding.populationRef ||
		bound.binding.semesterId !== target.semesterId || (input.eligible !== null && typeof input.eligible !== 'boolean')) return invalid();
	const capability = bound.compiled.interpretation.rules[input.ruleKey];
	const { unit, source, facts } = input;
	if (!capability || !allowsDeclarativePolicyLane(bound.compiled.interpretation,capability,target.lane) ||
		!fields(unit, ['kind','occurrenceKind','occurrenceRef']) || unit.kind !== capability.group.scope ||
		(unit.kind === 'semester' ? Object.keys(unit).length !== 1
			: unit.occurrenceKind !== capability.group.occurrenceKind || !ref(unit.occurrenceRef)) ||
		(unit.kind === 'occurrence' && unit.occurrenceKind === 'activity' &&
			target.activityId !== null && unit.occurrenceRef !== target.activityId) ||
		(unit.kind === 'semester' && input.achievementRef !== undefined) ||
		(capability.group.key === '5.2' && !ref(input.achievementRef)) ||
		(input.achievementRef !== undefined && !ref(input.achievementRef)) ||
		(input.occurredAt !== undefined && !instant(input.occurredAt)) ||
		!fields(source, ['kind','evidenceId','revision','requestId']) || !ref(source.evidenceId) || !ref(source.revision) ||
		(source.kind === 'request_evidence' ? !ref(source.requestId) :
			source.kind !== 'manager_review' || Object.hasOwn(source, 'requestId')) ||
		!facts || typeof facts !== 'object' || Array.isArray(facts)) return invalid();
	for (const [id, fact] of Object.entries(facts)) {
		const definition = policyFactDefinition(id);
		if (!definition || id === 'participation.officialEligible' || id === 'participation.requiredSessionsMet' ||
			definition.occurrenceKinds && (unit.kind !== 'occurrence' || !definition.occurrenceKinds.includes(unit.occurrenceKind)) ||
			definition.scope === 'occurrence' && unit.kind !== 'occurrence' ||
			!fields(fact, ['status','value']) ||
			(fact.status === 'verified' ? !isPolicyFactValue(id, fact.value)
				: !['unknown','non_applicable','conflict'].includes(String(fact.status)) || Object.hasOwn(fact, 'value'))) return invalid();
	}
}

/** Call after the owning workflow checks live Manager scope in this transaction. */
export async function verifyReviewedPolicyProof(db: PoolClient, input: PolicyProofInput, bound: BoundEvidencePolicy,
	target: PolicyProofTarget, request?: ManagedRequest): Promise<PolicyProof> {
	validateInput(input, bound, target);
	if (input.source.kind === 'request_evidence') {
		const { rows: [authority] } = await db.query<{ claim: Record<string, unknown> | null }>(
			'SELECT public.phase_d_request_scoring_scope() AS claim');
		const claim = authority.claim;
		if (!request || request.id !== input.source.requestId || String(request.revision) !== input.source.revision ||
			request.ownerId !== target.studentId || String(request.semesterId) !== target.semesterId ||
			request.activityId !== target.activityId || claim?.operation !== 'request_approve' ||
			claim.actor !== target.actor || claim.request !== request.id || claim.revision !== request.revision ||
			claim.student !== target.studentId || claim.semester !== target.semesterId ||
			!/^[1-9]\d{0,18}$/.test(input.source.evidenceId) || BigInt(input.source.evidenceId) > 9223372036854775807n) return invalid();
		await requireCurrentDecisionEvidence(db, request, [input.source.evidenceId]);
	} else if (request || target.lane === 'recognition') return invalid();
	if (input.unit.kind === 'occurrence' &&
		!(target.activityId ? await verifiedDesignatedActivitySemester(db, target.semesterId, target.activityId) :
			input.occurredAt && await verifiedPolicyOccurrenceInSemester(db, target.semesterId, input.occurredAt))) return invalid();
	return { ...input, version: 1, studentId: target.studentId, semesterId: target.semesterId, activityId: target.activityId,
		review: { id: target.reviewId, revision: target.reviewRevision, reviewer: target.actor,
			authority: request ? 'request_review' : 'manager_review' } };
}

/** Decode the ledger envelope against its independently selected scope and policy. */
export function readReviewedPolicyProof(value: unknown, bound: BoundEvidencePolicy, target: PolicyProofTarget): PolicyProof {
	if (!fields(value, proofKeys)) return invalid();
	const { version, studentId, semesterId, activityId, review, ...input } = value;
	validateInput(input as unknown as PolicyProofInput, bound, target);
	if (version !== 1 || studentId !== target.studentId || semesterId !== target.semesterId || activityId !== target.activityId ||
		!fields(review, ['id','revision','reviewer','authority']) || review.id !== target.reviewId ||
		review.revision !== target.reviewRevision || review.reviewer !== target.actor ||
		review.authority !== ((input.source as EvidenceSource).kind === 'request_evidence' ? 'request_review' : 'manager_review')) return invalid();
	return value as unknown as PolicyProof;
}

/** Native eligibility comes from the official version and its still-active Registration and Participation. */
export async function readOfficialPolicyFacts(db: PoolClient, activityId: string, studentId: string, semesterId: string) {
	const official = await readParticipationListVersion(db, activityId);
	if (!official || official.scoringSemesterId !== semesterId) return { facts: {} as ScopedPolicyFacts, source: null };
	const participant = official.snapshot.participants.find(item => item.student.studentNumber === studentId);
	const { rows: [status] } = await db.query<{ active: boolean }>(`
		SELECT EXISTS (SELECT FROM "Activity" a JOIN "Registration" r USING (activity_id) JOIN "Participation" p USING (registration_id)
			WHERE a.activity_id=$1 AND a.status='completed' AND a.scoring_semester_id=$2
			AND r.registration_id=$3 AND r.user_id=$4 AND r.status='confirmed' AND p.invalidated_at IS NULL
			AND p.verified_at IS NOT NULL) AS active`,
	[activityId, semesterId, participant?.student.registrationId ?? null, studentId]);
	return { facts: officialPolicyFacts(official.snapshot, studentId, status.active),
		source: { activityId, revision: official.version, evidenceKey: official.evidenceKey } };
}

export function officialPolicyFacts(snapshot: Pick<VersionSnapshot,'participants'> & { sessions:{ sessionId:string }[] }, studentId: string, active = true): ScopedPolicyFacts {
	const participant = snapshot.participants.find(item => item.student.studentNumber === studentId);
	const eligible = !!participant && active;
	return {
		'participation.officialEligible': { status: 'verified', value: eligible },
		'participation.requiredSessionsMet': { status: 'verified', value: eligible && snapshot.sessions.length > 0 &&
			snapshot.sessions.every(session => participant.attendedSessionIds.includes(session.sessionId)) },
	};
}

export function policyProofContext(proof: PolicyProof, officialFacts: ScopedPolicyFacts = {}): DeclarativeCandidateContext {
	const { studentId: subjectRef, semesterId, lane, unit, ruleKey, packageDigest } = proof;
	let eligible = proof.eligible;
	let facts = proof.facts;
	if (ruleKey.startsWith('2.2.') && lane === 'base_activity' && unit.kind === 'semester') {
		facts = courseFeedbackFacts(facts);
		if (scopedFactValue(facts, 'academic.finalYear') === true && scopedFactValue(facts, 'academic.programFeedbackCompleted') === false) eligible = false;
		if (proof.activityId) {
			const participant = scopedFactValue(officialFacts,'participation.officialEligible');
			if (participant === false) eligible = false;
			else if (participant !== true && eligible !== false) eligible = null;
		}
	}
	facts = { ...facts, ...officialFacts };
	const outcome = evaluatePolicyPredicates(workflowProofPredicates(ruleKey,lane),facts);
	if (outcome === 'false') eligible = false;
	else if (outcome === 'unknown' && eligible !== false) eligible = null;
	return { subjectRef, semesterId, lane, unit, facts,
		...(eligible === null ? { reviewPending:true } : { attestation: { ruleKey, packageDigest, subjectRef, semesterId, lane, unit, eligible } }) };
}

/** Structured verification for the handbook rules whose published predicate is the Manager attestation. */
export function workflowProofPredicates(ruleKey:string,lane:PolicyLane): PolicyPredicate[] {
	const required = (...ids:string[]) => ids.map(fact => ({ fact,op:'eq' as const,value:true }));
	const official = lane === 'reviewed_activity' ? required('participation.officialEligible') : [];
	const group = ruleKey.split('.').slice(0,2).join('.');
	switch (group) {
	case '1.3': return required('academic.currentExcellent','academic.precedingExcellent');
	case '2.3': return [...official,...required('survey.completed'),{ fact:'survey.qualifyingType',op:'eq',value:'social' }];
	case '3.1': return [...official,...required('competition.qualifyingType',...(lane === 'recognition' ? ['competition.firstRoundCompleted'] : []))];
	case '3.10': return [...official,...required('consultation.qualifyingContribution')];
	case '3.11': return required('media.authorOrCoauthor','media.officialPublication');
	case '4.3': return [...required('service.qualifyingService'),{ fact:'service.durationBand',op:'eq',value:ruleKey.split('.').at(-1)! }];
	default:return [];
	}
}

export function policyProofFactControls(rule:BoundEvidencePolicy['compiled']['canonicalPackage']['rules'][number], lane:PolicyLane,
	group?:NonNullable<BoundEvidencePolicy['compiled']['interpretation']['rules'][string]>['group']) {
	const predicates = [...(rule.metadata.scoring.allOf ?? []),...workflowProofPredicates(rule.ruleKey,lane),...(group?.assessment?.appliesWhen ?? [])];
	const measurement = group?.assessment?.measurement?.fact;
	return [...new Set([...predicates.map(predicate => predicate.fact),...(measurement ? [measurement] : [])])]
		.flatMap(id => {
			const definition = policyFactDefinition(id);
			return definition && id !== 'participation.officialEligible' && id !== 'participation.requiredSessionsMet' ?
				[{ id,type:definition.type,...(definition.type === 'enum' && { values:[...definition.values] }) }] : [];
		});
}
