import type { PoolClient } from 'pg';
import { claimActivityAward, inspectActivityAwards, type ActivityAward } from './ActivityAwardRepository.ts';
import type { BaseScoreDecision, VersionParticipant } from './ParticipationListVersionRepository.ts';
import type { PublishedActivityPolicy } from '../services/Function7Policy.ts';
import { hasActivityBaseRuleLink, recordActivityBaseRuleLink, type ActivityBaseConfiguration, type DeclarativeActivityConfiguration } from './ActivityTrainingPolicyRepository.ts';
import { participationCreditEffect } from '../services/ParticipationCredit.ts';

type ConfirmationScoring = ActivityBaseConfiguration | DeclarativeActivityConfiguration |
	{ mode: 'legacy_numeric'; semesterId: string; legacy: PublishedActivityPolicy };
type Participation = { id: string; registrationId: string; studentId: string; invalidated: boolean };
export type CreditDisposition = { participationId: string; scoreId: string; origin: 'participation' | 'internal_appeal';
	effect: 'awarded' | 'retain' | 'invalidate' | 'reactivate' };
type Reconciliation = {
	studentId: string;
	registrationId: string;
	participation: Participation | undefined;
	previous: boolean;
	eligible: boolean;
	scoreEligible: boolean;
	award: ActivityAward;
	credit: ReturnType<typeof participationCreditEffect>;
};

export async function hasConsistentAdjustments(db: Pick<PoolClient,'query'>, awardId: string, activityId: string | null, studentId: string, fixedPoints?: string) {
	const { rows: [result] } = await db.query<{ valid: boolean }>(`WITH chain AS (
		SELECT c.*, lag(c.new_points, 1, coalesce($4::numeric, (SELECT base_points FROM "TrainingScore" WHERE score_id=$1))) OVER (ORDER BY c.changed_at,c.change_id) AS prior_points
		FROM "ScoreChange" c WHERE c.score_id=$1
	) SELECT NOT EXISTS (
		SELECT FROM chain c LEFT JOIN "ScoreAdjustment" d USING (change_id,score_id)
		LEFT JOIN "Appeal" ap ON ap.appeal_id=c.appeal_id
		WHERE d.adjustment_id IS NULL OR d.delta <> c.new_points - c.old_points OR c.old_points <> c.prior_points
			OR d.approved_at < c.changed_at OR d.appeal_id IS DISTINCT FROM c.appeal_id
			OR (c.appeal_id IS NOT NULL AND (ap.status='approved' AND ap.submitted_by_user_id=$3
				AND (ap.activity_id=$2 OR (ap.activity_id IS NULL AND ap.score_id=$1))) IS DISTINCT FROM true)
	) AND (SELECT points_awarded FROM "TrainingScore" WHERE score_id=$1) =
		(SELECT new_points FROM chain ORDER BY changed_at DESC,change_id DESC LIMIT 1) AS valid`,
	[awardId, activityId, studentId, fixedPoints]);
	return result.valid;
}

export async function planParticipationReconciliation(db: PoolClient, activityId: string, scoring: ConfirmationScoring,
	eligible: VersionParticipant[], previous: VersionParticipant[], scores?: BaseScoreDecision[], priorScores?: BaseScoreDecision[]): Promise<Reconciliation[] | null> {
	const { rows } = await db.query<Participation>(`SELECT p.participation_id::text AS id,
		p.registration_id::text AS "registrationId", r.user_id AS "studentId", p.invalidated_at IS NOT NULL AS invalidated
		FROM "Participation" p JOIN "Registration" r USING (registration_id) WHERE r.activity_id=$1`, [activityId]);
	const byRegistration = new Map(rows.map(row => [row.registrationId, row]));
	const activeByStudent = new Map<string, Participation[]>();
	for (const row of rows) {
		if (row.invalidated) continue;
		const active = activeByStudent.get(row.studentId) ?? [];
		active.push(row);
		activeByStudent.set(row.studentId, active);
	}
	const eligibleByStudent = new Map(eligible.map(row => [row.student.studentNumber, row.student.registrationId]));
	const previousByStudent = new Map(previous.map(row => [row.student.studentNumber, row.student.registrationId]));
	const studentIds = [...new Set([...eligibleByStudent.keys(), ...previousByStudent.keys(), ...activeByStudent.keys()])].sort();
	const policy = scoring.legacy;
	const declarative = scoring.mode === 'declarative_activity';
	const effective = new Set(scores?.filter(item => item.state === 'effective' && Number(item.points) > 0).map(item => item.studentId));
	const previouslyEffective = new Set(priorScores?.filter(item => item.state === 'effective' && Number(item.points) > 0).map(item => item.studentId));
	const awards = await inspectActivityAwards(db, activityId, studentIds, policy ?? undefined);
	const plan: Reconciliation[] = [];
	for (const studentId of studentIds) {
		const next = eligibleByStudent.get(studentId);
		const prior = previousByStudent.get(studentId);
		const award = awards.get(studentId)!;
		const opaque = award.kind === 'unattributed' || award.kind === 'quarantined';
		if (!declarative && opaque) return null;
		const registrationId = next ?? prior;
		const active = activeByStudent.get(studentId) ?? [];
		// An active legacy participation outside the official version needs independent provenance.
		if (!registrationId) {
			if (declarative && opaque) continue;
			if (award.kind !== 'claimed' || award.origin !== 'internal_appeal' || active.some(row => row.registrationId !== award.registrationId)) return null;
			continue;
		}
		const participation = byRegistration.get(registrationId);
		if ((prior && (prior !== registrationId || !participation || participation.invalidated || (!declarative && policy && award.kind !== 'claimed'))) ||
			(award.kind === 'unclaimed' && participation && (!declarative && policy || (!prior && !participation.invalidated))) ||
			(award.kind === 'claimed' && award.origin === 'participation' && award.registrationId !== registrationId) ||
			active.some(row => row.registrationId !== registrationId &&
				(award.kind !== 'claimed' || award.origin !== 'internal_appeal' || row.registrationId !== award.registrationId))) return null;
		if (!declarative && !policy && award.kind === 'claimed' && award.origin === 'participation') return null;
		if (scoring.mode === 'required_numeric_base' && award.kind === 'claimed' && award.origin === 'participation' &&
			!await hasActivityBaseRuleLink(db, award.scoreId, scoring)) return null;
		const scoreEligible = next !== undefined && (!declarative || effective.has(studentId));
		let credit = participationCreditEffect(award,scoreEligible,declarative ? previouslyEffective.has(studentId) : undefined);
		if (credit.kind === 'blocked' || (award.kind === 'claimed' && award.hasScoreChanges &&
			!await hasConsistentAdjustments(db, award.scoreId, activityId, studentId, policy?.fixedPoints))) {
			if (!declarative || scoreEligible) return null;
			credit = { kind:'none' };
		}
		plan.push({ studentId, registrationId, participation, previous: prior !== undefined, eligible: next !== undefined, scoreEligible, award, credit });
	}
	return plan;
}

export async function applyParticipationReconciliation(db: PoolClient, activityId: string, actor: string, confirmedAt: string,
	scoring: ConfirmationScoring, plan: Reconciliation[]) {
	const policy = scoring.legacy;
	const counts = { addedParticipants: 0, removedParticipants: 0, unchangedParticipants: 0,
		awardedCredits: 0, reactivatedCredits: 0, excludedDependentCredits: 0, retainedIndependentCredits: 0 };
	const credits: CreditDisposition[] = [];
	for (const { studentId, registrationId, participation, previous, eligible, scoreEligible, award, credit } of plan) {
		if (award.kind === 'claimed' && award.origin === 'internal_appeal') counts.retainedIndependentCredits++;
		if (credit.kind === 'reactivate') counts.reactivatedCredits++;
		if (!eligible) {
			if (!participation || (credit.kind !== 'invalidate' && credit.kind !== 'retain' &&
				(scoring.mode !== 'declarative_activity' && policy || credit.kind !== 'none'))) {
				throw new Error('The official participant or credit is missing');
			}
			await db.query(`UPDATE "Participation" SET invalidated_at=$2 WHERE participation_id=$1`, [participation.id, confirmedAt]);
			if (award.kind === 'claimed' && (credit.kind === 'invalidate' || credit.kind === 'retain')) {
				credits.push({ participationId: participation.id, scoreId: award.scoreId, origin: award.origin, effect: credit.kind });
			}
			counts.removedParticipants++;
			if (credit.kind === 'invalidate') counts.excludedDependentCredits++;
			continue;
		}
		if (previous) counts.unchangedParticipants++;
		else counts.addedParticipants++;
		let participationId = participation?.id;
		if (participation?.invalidated) {
			await db.query(`UPDATE "Participation" SET invalidated_at=NULL WHERE participation_id=$1`, [participation.id]);
		} else if (!participationId) {
			const { rows: [created] } = await db.query<{ id: string }>(`INSERT INTO "Participation" (registration_id,verified_at,verified_by_user_id)
				VALUES ($1,$2,$3) RETURNING participation_id::text AS id`, [registrationId, confirmedAt, actor]);
			participationId = created.id;
		}
		if (!participationId) throw new Error('The planned participation was not stored');
		if (award.kind === 'claimed' && (credit.kind === 'retain' || credit.kind === 'reactivate' || credit.kind === 'invalidate')) {
			credits.push({ participationId, scoreId: award.scoreId, origin: award.origin, effect: credit.kind });
			if (credit.kind === 'invalidate') counts.excludedDependentCredits++;
			continue;
		}
		if (!policy || !scoreEligible) continue;
		if (award.kind !== 'unclaimed') throw new Error('The planned credit effect is unavailable');
		const claimed = await claimActivityAward(db, { activityId, studentId }, policy, { origin: 'participation' }, async client => {
			const { rows: [score] } = await client.query<{ id: string }>(`INSERT INTO "TrainingScore" (participation_id,
				policy_version_id,criterion_id,semester_id,base_points,weighted_points,points_awarded,awarded_at,awarded_by_user_id)
				VALUES ($1,$2,$3,$4,$5,$5,$5,$6,$7) RETURNING score_id::text AS id`,
			[participationId, policy.policyVersionId, policy.criterionId, policy.semesterId, policy.fixedPoints, confirmedAt, actor]);
			return score.id;
		});
		if (claimed.kind !== 'claimed' || claimed.origin !== 'participation' || claimed.registrationId !== registrationId) {
			throw new Error('The planned activity credit could not be claimed');
		}
		if (scoring.mode === 'required_numeric_base' || scoring.mode === 'declarative_activity') await recordActivityBaseRuleLink(db, claimed.scoreId, scoring);
		credits.push({ participationId, scoreId: claimed.scoreId, origin: claimed.origin, effect: 'awarded' });
		counts.awardedCredits++;
	}
	return { counts, credits };
}

/** Pin existing life-cycle and credit rows after the Activity lock and before taking the reviewed digest. */
export async function lockParticipationCredits(db: PoolClient, activityId: string) {
	await db.query(`SELECT FROM "Participation" p JOIN "Registration" r USING (registration_id)
		WHERE r.activity_id=$1 ORDER BY p.participation_id FOR UPDATE OF p`, [activityId]);
	await db.query(`SELECT FROM "TrainingScore" t WHERE EXISTS (
		SELECT FROM "ActivityAwardCandidate" c WHERE c.score_id=t.score_id AND c.activity_id=$1
	) ORDER BY t.score_id FOR UPDATE OF t`, [activityId]);
	await db.query(`SELECT FROM "ScoreChange" sc WHERE EXISTS (
		SELECT FROM "ActivityAwardCandidate" c WHERE c.score_id=sc.score_id AND c.activity_id=$1
	) ORDER BY sc.change_id FOR SHARE OF sc`, [activityId]);
	await db.query(`SELECT FROM "ScoreAdjustment" sa WHERE EXISTS (
		SELECT FROM "ActivityAwardCandidate" c WHERE c.score_id=sa.score_id AND c.activity_id=$1
	) ORDER BY sa.adjustment_id FOR SHARE OF sa`, [activityId]);
	await db.query(`WITH scores AS (SELECT score_id FROM "ActivityAwardCandidate" WHERE activity_id=$1)
		SELECT FROM "Appeal" a WHERE a.activity_id=$1 OR a.score_id IN (SELECT score_id FROM scores)
			OR a.registration_id IN (SELECT registration_id FROM "Registration" WHERE activity_id=$1)
			OR a.appeal_id IN (SELECT sc.appeal_id FROM "ScoreChange" sc JOIN scores USING (score_id))
			OR a.appeal_id IN (SELECT sa.appeal_id FROM "ScoreAdjustment" sa JOIN scores USING (score_id))
		ORDER BY a.appeal_id FOR SHARE OF a`, [activityId]);
}
