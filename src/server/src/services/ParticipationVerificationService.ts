import { usesOfficialBase } from './OfficialBase.ts';
import { bindF7ActivityScoringSubjects } from '../repositories/PrivateScoringScope.ts';
import type { Pool, PoolClient } from 'pg';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import { readApprovedActivityBaseConfiguration, readDeclarativeActivityConfiguration, type DeclarativeActivityConfiguration } from '../repositories/ActivityTrainingPolicyRepository.ts';
import { readActivityTrainingEvidence } from '../repositories/TrainingEvidenceRepository.ts';
import { readHistoricalTrainingPolicy, trainingPolicyRetiredForWrites } from '../repositories/TrainingPolicyRepository.ts';
import { activityAwardEligible, readActivityBasePolicyProof } from './ActivityAwardEligibility.ts';
import { attendanceSessionCards } from '../repositories/AttendanceListRepository.ts';
import { applyParticipationReconciliation, lockParticipationCredits, planParticipationReconciliation } from '../repositories/ParticipationRepository.ts';
import { confirmationReceipt, readConfirmationReplay, readParticipationListVersion, recordConfirmationReplay,
	recordParticipationListVersion, type BaseScoreDecision, type VersionSnapshot, type VersionParticipant } from '../repositories/ParticipationListVersionRepository.ts';
import { savedParticipationEvidence } from '../repositories/ParticipationReviewRepository.ts';
import { attendanceAccess, Function7Error } from './Function7Access.ts';
import { readActivityPolicy, type ActivityPolicySource } from './Function7Policy.ts';
import { findActivityBaseOccurrenceConflicts, hasLegacyActivityRecognitionConflict, lockTrainingPolicyOccurrences, readTrainingPolicyEntitlements } from './TrainingEvidenceOccurrence.ts';
import { fingerprint } from './Function7PreviewService.ts';
import { evaluateSavedParticipation, participationEvidenceKey } from './ParticipationProposal.ts';
import { readActivityEligibility, type ActivityEligibilitySource } from './ActivityEligibilityEvidence.ts';

type ConfirmationPolicySource = ActivityPolicySource | 'approved_binding';

async function reviewBaseScores(db:PoolClient, config:DeclarativeActivityConfiguration, participants:VersionParticipant[],
	sessions:{ sessionId:string }[], previous:VersionSnapshot | undefined, lock:boolean) {
	const { binding, semesterId, bound } = config;
	const activityId = binding.activityId;
	const ruleKey = binding.baseRuleKey;
	const proposed = { participants, sessions };
	const decisions:BaseScoreDecision[] = [];
	const comparisons:unknown[] = [];
	const affected = [];
	const active = new Set(participants.map(item => item.student.studentNumber));
	const subjects = [...new Set([...active, ...(previous?.participants.map(item => item.student.studentNumber) ?? []),
		...(previous?.confirmation?.baseScores?.map(item => item.studentId) ?? [])])].sort();
	if (lock) await lockTrainingPolicyOccurrences(db,subjects.flatMap(studentId => [
		JSON.stringify([studentId,'declarative-evidence']), JSON.stringify([studentId,semesterId,'declarative-evidence']),
	]));
	for (const studentId of subjects) {
		const proof = ruleKey ? await readActivityBasePolicyProof(db,activityId,studentId,semesterId,bound,ruleKey,proposed) : null;
		if (ruleKey && active.has(studentId) && usesOfficialBase(bound.compiled.interpretation) && proof?.kind !== 'verified') {
			throw new Function7Error(409,'INVALID_STATE','Official Base binding or registration is unavailable');
		}
		const native = ruleKey && config.legacy && proof?.kind === 'verified' ? {
			id:'native-proposal',sourceRef:'native-proposal:' + activityId,sourceRevision:proof.revision,ruleKey:proof.proof.ruleKey,
			activityId,achievementRef:proof.proof.achievementRef,context:proof.context,
		} : undefined;
		const prior = previous?.confirmation?.baseScores?.find(item => item.studentId === studentId);
		const priorProof = prior?.state === 'effective' && (prior.officialBase || prior.recordId && prior.eventRevision) ? await readActivityBasePolicyProof(db,activityId,
			studentId,semesterId,bound,prior.ruleKey,previous,prior) : null;
		if (prior?.state === 'effective' && usesOfficialBase(bound.compiled.interpretation) && priorProof?.kind !== 'verified') {
			throw new Function7Error(409,'INVALID_STATE','Official Base lineage is unavailable');
		}
		const priorNative = priorProof?.kind === 'verified' ? { id:'native-prior',sourceRef:'native-prior:' + activityId,
			sourceRevision:priorProof.revision,ruleKey:priorProof.proof.ruleKey,activityId,
			achievementRef:priorProof.proof.achievementRef,context:priorProof.context } : undefined;
		const result = await readTrainingPolicyEntitlements(db,bound,studentId,{ kind:'read',semesterId },[],{ activityId,proposed,native,priorNative });
		comparisons.push([studentId,result.kind,result.comparison]);
		if ('affected' in result && result.affected?.length) affected.push({ studentId,outcomes:result.affected });
		if (!ruleKey) continue;
		const outcome = result.outcomes.find(item => item.id === native?.id);
		const lineage = proof?.kind === 'verified' ? proof.lineage : {};
		const { state, points, reason } = !active.has(studentId) ? { state:'ineligible' as const,points:null,reason:'OFFICIAL_PARTICIPATION_REQUIRED' } :
			outcome ?? { state:'held' as const,points:null,reason:!config.legacy ? 'CONFIGURATION_UNAVAILABLE' :
				!native ? 'FACT_REQUIRED' : 'COMPARISON_UNAVAILABLE' };
		decisions.push({ studentId,ruleKey:proof?.kind === 'verified' ? proof.proof.ruleKey : ruleKey,state,points,...lineage,...(reason && { reason }) });
	}
	return { decisions, affected, fence:fingerprint([bound.binding,config.legacy,decisions,comparisons]) };
}

async function confirmationStorage(db: PoolClient) {
	const { rows: [storage] } = await db.query<{ available: boolean }>(`SELECT
		coalesce(has_table_privilege(to_regclass('"ParticipationConfirmationReplay"'),'SELECT'),false) AND
		coalesce(has_table_privilege(to_regclass('"ParticipationConfirmationReplay"'),'INSERT'),false) AND
		coalesce(has_table_privilege(to_regclass('"ParticipationListVersion"'),'INSERT'),false) AND
		coalesce(has_table_privilege(to_regclass('"Participation"'),'INSERT'),false) AND
		to_regclass('"ActivityScoreAwardClaim"') IS NOT NULL AND to_regclass('"ActivityAwardCandidate"') IS NOT NULL AS available`);
	return storage.available;
}

async function numericConfirmationStorage(db: PoolClient) {
	const { rows:[storage] } = await db.query<{ available:boolean }>(`
		SELECT bool_and(coalesce(has_table_privilege(to_regclass(format('%I',name)),'INSERT'),false)) AS available
		FROM unnest(ARRAY['TrainingScore','ActivityScoreAwardClaim','TrainingScoreRuleLink']) AS name`);
	return storage.available;
}

export async function readOfficialParticipationReview(db: PoolClient, activityId: string, policySource?: ConfirmationPolicySource,
	awardIntegration = false, lockPolicy = false, eligibilitySource?: ActivityEligibilitySource, unscoredOnly = false, actor?:string) {
	// The HTTP caller has already authorized this Activity in the same transaction.
 if (actor) await bindF7ActivityScoringSubjects(db,actor,activityId);
 let evidence = await savedParticipationEvidence(db, activityId);
	const declarative = policySource === 'approved_binding' ? await readDeclarativeActivityConfiguration(db,evidence.activity,lockPolicy) : null;
	const configured = policySource === 'approved_binding' && !declarative ? await readApprovedActivityBaseConfiguration(db,evidence.activity) : null;
	const base = declarative ? { ...declarative, legacy:!unscoredOnly && await numericConfirmationStorage(db) ? declarative.legacy : null } :
		configured?.mode === 'required_numeric_base'
		? !unscoredOnly && await numericConfirmationStorage(db)
			? lockPolicy ? await readApprovedActivityBaseConfiguration(db,evidence.activity,true) : configured
			: null
		: configured;
	const ownerPolicy = typeof policySource === 'function' && await readActivityPolicy(db, evidence.activity, policySource, lockPolicy);
	const storage = awardIntegration && await confirmationStorage(db);
	if (lockPolicy && storage && (!unscoredOnly || base)) await lockParticipationCredits(db, activityId);
	if (lockPolicy) evidence = await savedParticipationEvidence(db, activityId);
	const storageKey = participationEvidenceKey(evidence);
	const eligibility = eligibilitySource ? await readActivityEligibility(db, evidence, eligibilitySource) : null;
	if (eligibility) evidence.ownerEligibility = eligibility;
	if (ownerPolicy) evidence.policy.ownerEvidence = ownerPolicy.evidence;
	if (base) evidence.policy.activityBinding = base.binding;
	const latest = await readParticipationListVersion(db, activityId);
	const evaluation = evaluateSavedParticipation(evidence);
	const participants = evaluation.evaluated.filter(row => row.eligible).map(({ eligible: _eligible, ...row }) => row);
	const completedAt = evidence.completion.length === 1 ? evidence.completion[0].completedAt : null;
	const scoring = base?.mode === 'declarative_activity' && evaluation.hasProposal && storage
		? await reviewBaseScores(db,base,participants,evidence.sessions,latest?.snapshot,lockPolicy) : undefined;
	if (scoring) evidence.baseScoreFence = scoring.fence;
	const fullKey = participationEvidenceKey(evidence);
	const matchesVersion = evaluation.hasProposal && Boolean(completedAt) && Boolean(latest && (
		latest.snapshot.confirmation && (ownerPolicy || base) ? latest.snapshot.confirmation.evidenceKey === fullKey : latest.evidenceKey === storageKey));
	const revision = fingerprint(['uc21-proposal-v1', fullKey,
		latest && [latest.version, latest.auditId, latest.evidenceKey, latest.reviewToken]]);
	const legacy = ownerPolicy && ownerPolicy.resolution.kind === 'resolved' ? ownerPolicy.resolution.policy : null;
	const candidate = base ?? (legacy && { mode:'legacy_numeric' as const, semesterId:legacy.semesterId, legacy });
	const policy = candidate && !await trainingPolicyRetiredForWrites(db, base?.binding.policyKey) ? candidate : null;
	const awards = evidence.awards.sharedEvidence;
	const knownConflict = policy && policy.mode !== 'declarative_activity' && awards &&
		(awards.conflicts.length > 0 || awards.claims.some(claim => claim.state === 'quarantined'));
	const unknownVersion = awardIntegration && latest && !latest.snapshot.confirmation;
	const eligibilityRequired = eligibilitySource || (base && evidence.sessions.some(session => session.mandatory !== undefined));
	const eligibilityMissing = Boolean(eligibilityRequired && !eligibility);
	const canPlan = evaluation.hasProposal && !eligibilityMissing && completedAt && policy && storage && !knownConflict && !unknownVersion;
	const students = participants.map(row => row.student.studentNumber);
	const occupied = canPlan && (policy.mode === 'required_numeric_base'
		? await findActivityBaseOccurrenceConflicts(db, policy, students,
			latest?.snapshot.participants.map(row => row.student.studentNumber) ?? [], lockPolicy)
		: policy.mode === 'legacy_numeric' && await hasLegacyActivityRecognitionConflict(db,activityId,students,lockPolicy));
	const plan = canPlan && !occupied ? await planParticipationReconciliation(db, activityId, policy, participants, latest?.snapshot.participants ?? [],
		scoring?.decisions, latest?.snapshot.confirmation?.baseScores) : null;
	const issues = knownConflict || unknownVersion || (canPlan && !plan);
	const blockers = [...evaluation.blockers,
		...(eligibilityMissing && !evaluation.blockers.includes('REGISTRATION_EVIDENCE_UNAVAILABLE')
			? ['REGISTRATION_EVIDENCE_UNAVAILABLE'] as const : []),
		...(!completedAt ? ['COMPLETION_UNAVAILABLE'] as const : []),
		...(!policy ? ['SCORING_CONFIGURATION_REQUIRED'] as const : []),
		...(!storage ? ['AWARD_INTEGRATION_UNAVAILABLE'] as const : []),
		...(issues && !evaluation.blockers.includes('DATA_INTEGRITY_VIOLATION') ? ['DATA_INTEGRITY_VIOLATION'] as const : [])];
	return { evidence, latest, evaluation, participants, completedAt, matchesVersion, revision, blockers, policy, plan, storage, scoring };
}

function unmetPrerequisite(blockers: Awaited<ReturnType<typeof readOfficialParticipationReview>>['blockers']): never {
	const code = blockers.includes('DATA_INTEGRITY_VIOLATION') ? 'DATA_INTEGRITY_VIOLATION'
		: blockers.includes('SCORING_CONFIGURATION_REQUIRED') ? 'SCORING_CONFIGURATION_REQUIRED'
		: blockers.includes('AWARD_INTEGRATION_UNAVAILABLE') ? 'INVALID_STATE' : 'ATTENDANCE_EVIDENCE_UNAVAILABLE';
	throw new Function7Error(409, code, 'The reviewed participation list cannot be confirmed');
}

const staleReview = () => new Function7Error(412, 'PRECONDITION_FAILED', 'Review the current participation proposal');

/** Construct with the authoritative eligibility source for the target environment. */
export class ParticipationVerificationService {
	constructor(private readonly pool: Pick<Pool, 'connect'>, readonly policySource: ConfirmationPolicySource,
		readonly eligibilitySource?: ActivityEligibilitySource, readonly unscoredOnly = false) {}

	confirm(actor: string, activityId: string, ifMatch: string | undefined, confirmed: true) {
		return withTransaction(this.pool, async db => {
			await db.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
			// Activity precedes the actor/scope locks, policy rows, and the shared award/change writes.
			const head = await attendanceAccess(db, actor, activityId, true);
			if (confirmed !== true) throw new Function7Error(422, 'VALIDATION_FAILED', 'Explicit confirmation is required');
			if (!ifMatch) throw new Function7Error(428, 'PRECONDITION_REQUIRED', 'If-Match is required');
			const token = /^"([A-Za-z0-9_-]{43})"$/.exec(ifMatch)?.[1];
			if (!token) throw staleReview();
			const requestKey = fingerprint(['uc21-confirmation-v1', activityId, actor, token, { confirmed }]);
			const replay = await confirmationStorage(db) && await readConfirmationReplay(db, activityId, actor, token);
			if (replay) {
				const original = replay.requestKey === requestKey && await readParticipationListVersion(db, activityId, replay.version);
				if (!original) throw new Function7Error(409, 'DATA_INTEGRITY_VIOLATION', 'The confirmation receipt is unavailable');
				return confirmationReceipt(original, replay.unchanged);
			}
			if (head.status !== 'completed') throw staleReview();
			const review = await readOfficialParticipationReview(db, activityId, this.policySource, true, true,
				this.eligibilitySource,this.unscoredOnly,actor);
			if (review.revision !== token) throw staleReview();
			if (review.blockers.length || !review.policy || !review.plan || !review.completedAt || review.evidence.activity.minimum === null) {
				return unmetPrerequisite(review.blockers);
			}
			if (review.latest && review.matchesVersion) {
				await recordConfirmationReplay(db, activityId, actor, token, requestKey, review.latest.version, true);
				return confirmationReceipt(review.latest, true);
			}

			const { rows: [clock] } = await db.query<{ confirmedAt: string; valid: boolean }>(`SELECT
				now::text AS "confirmedAt", now >= $1::timestamptz AS valid FROM (SELECT clock_timestamp() AS now) capture`, [review.completedAt]);
			if (!clock.valid) throw new Function7Error(409, 'INVALID_STATE', 'The completion timestamp is in the future');
			const sessions = (await attendanceSessionCards(db, activityId)).map(card => ({
				sessionId: card.sessionId, startsAt: card.startsAt.toISOString(), endsAt: card.endsAt.toISOString(), location: card.location,
				registeredCount: card.registeredCount!, attendedCount: card.attendedCount!,
			}));
			const { counts, credits } = await applyParticipationReconciliation(db, activityId, actor, clock.confirmedAt, review.policy, review.plan);
			const committed = await savedParticipationEvidence(db, activityId);
			const evidenceKey = participationEvidenceKey(committed);
			committed.policy.ownerEvidence = review.evidence.policy.ownerEvidence;
			if (review.evidence.policy.activityBinding) committed.policy.activityBinding = review.evidence.policy.activityBinding;
			if (review.evidence.ownerEligibility) committed.ownerEligibility = review.evidence.ownerEligibility;
			if (review.scoring) committed.baseScoreFence = review.scoring.fence;
			const version = (review.latest?.version ?? 0) + 1;
			const correctedRegistrationIds = new Set(review.latest?.snapshot.confirmation?.correctedRegistrationIds);
			if (review.latest) for (const row of review.plan) {
				if (row.previous !== row.eligible) correctedRegistrationIds.add(row.registrationId);
			}
			const snapshot: VersionSnapshot = { schemaVersion: 1, evidence: review.evidence, sessions, participants: review.participants,
				confirmation: { evidenceKey: participationEvidenceKey(committed), counts, credits,
					correctedRegistrationIds: [...correctedRegistrationIds].sort(),
					...(review.scoring && { baseScores: review.scoring.decisions }) } };
			const awardEligibilityChanges = [];
			if (review.latest && review.policy.mode !== 'legacy_numeric' && review.policy.mode !== 'declarative_activity') {
				const historical = await readHistoricalTrainingPolicy(db,review.policy.semesterId);
				if (historical.kind !== 'resolved') throw new Function7Error(409,'SCORING_CONFIGURATION_REQUIRED','Historical award policy is unavailable');
				const awards = await readActivityTrainingEvidence(db,activityId,review.policy.semesterId);
				for (const award of awards) {
					const rule = historical.policy.rules.get(award.ruleKey ?? '');
					if (award.status !== 'confirmed' || !rule?.requiresSessions) continue;
					const before = activityAwardEligible(rule,award.studentId,review.latest.snapshot);
					const after = activityAwardEligible(rule,award.studentId,snapshot);
					if (before !== after) awardEligibilityChanges.push({ recordId:award.recordId,revision:award.revision,before,after });
				}
			}
			const auditId = await writeAudit(db, { actorUserId: actor, entityType: 'ParticipationListVersion', entityId: activityId,
				action: 'participation.list.confirm', after: { version, previousVersion: review.latest?.version ?? null,
					confirmedAt: clock.confirmedAt, ...counts,
					...(awardEligibilityChanges.length && { awardEligibilityChanges }),
					...(review.scoring && { baseScores:review.scoring.decisions, affectedReviewedAwards:review.scoring.affected }),
					...(review.policy.mode !== 'legacy_numeric' && { activityBinding:review.policy.binding }) } }, true);
			const stored = await recordParticipationListVersion(db, { activityId, actor, version, confirmedAt: clock.confirmedAt,
				completedAt: review.completedAt, evidenceKey, reviewToken: token, auditId, scoringSemesterId: review.policy.semesterId,
				minimum: review.evidence.activity.minimum, snapshot });
			await recordConfirmationReplay(db, activityId, actor, token, requestKey, version, false);
			return confirmationReceipt(stored, false);
		});
	}
}
