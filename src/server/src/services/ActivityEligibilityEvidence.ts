import type { PoolClient } from 'pg';
import type { ProposalEvidence } from '../repositories/ParticipationReviewRepository.ts';
import { evaluateSavedParticipation } from './ParticipationProposal.ts';

/** The owner certifies a complete required set per Confirmed registration and the actual cutoff. */
type RegistrationEvidence = Pick<ProposalEvidence, 'activity' | 'completion' | 'sessions' | 'registrations'>;
export type ActivityEligibilitySource = (db: PoolClient, evidence: Readonly<RegistrationEvidence>) => Promise<{
	revision: string;
	cancellationCutoffVerified: boolean;
	requiredSessions: Readonly<Record<string, readonly string[]>>;
} | null>;

export async function readActivityEligibility(db: PoolClient, evidence: ProposalEvidence, source: ActivityEligibilitySource) {
	const evaluated = evaluateSavedParticipation(evidence);
	const completedAt = evidence.completion.length === 1 ? evidence.completion[0].completedAt : null;
	if (!completedAt || !Number.isFinite(Date.parse(completedAt)) || !evaluated.hasProposal) return null;
	const { rows: [clock] } = await db.query<{ valid: boolean }>(`
		WITH cutoff AS (SELECT min(starts_at) AS starts, max(ends_at) AS ends FROM "ActivitySchedule" WHERE activity_id=$2)
		SELECT ($1::timestamptz BETWEEN cutoff.ends AND statement_timestamp()) AND NOT EXISTS (
			SELECT 1 FROM "Registration" r WHERE r.activity_id=$2 AND r.status='cancelled'
				AND r.decided_by_user_id IS NOT NULL AND (NOT isfinite(r.decided_at) OR r.decided_at>=cutoff.starts)
		) AS valid FROM cutoff`, [completedAt, evidence.activity.activityId]);
	if (!clock.valid || evidence.registrations.some(row => Date.parse(row.confirmedAt!) > Date.parse(completedAt))) return null;
	const { activity, completion, sessions, registrations } = evidence;
	const proof = await source(db, { activity, completion, sessions, registrations });
	if (!proof?.revision.trim() || !proof.cancellationCutoffVerified ||
		Object.keys(proof.requiredSessions).length !== evidence.registrations.length) return null;
	const required = [];
	for (const [index, registration] of evidence.registrations.entries()) {
		if (!Object.hasOwn(proof.requiredSessions, registration.registrationId)) return null;
		const ids = proof.requiredSessions[registration.registrationId];
		if (new Set(ids).size !== ids.length || ids.some(id => !registration.sessionIds.includes(id))) return null;
		const attendance = new Set(evaluated.evaluated[index].attendedSessionIds);
		required.push({ registrationId: registration.registrationId, sessionIds: [...ids].sort(),
			met: ids.every(id => attendance.has(id)) });
	}
	return { revision: proof.revision, required };
}
