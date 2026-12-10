import type { PoolClient } from 'pg';
import type { ProposalEvidence } from '../repositories/ParticipationReviewRepository.ts';
import { evaluateSavedParticipation } from './ParticipationProposal.ts';

/** The source certifies the cutoff and supplies unresolved legacy session obligations. */
type RegistrationEvidence = Pick<ProposalEvidence, 'activity' | 'completion' | 'sessions' | 'registrations'>;
export type ActivityEligibilitySource = (db: PoolClient, evidence: Readonly<RegistrationEvidence>) => Promise<{
	revision: string;
	cancellationCutoffVerified: boolean;
	requiredSessions?: Readonly<Record<string, readonly string[]>>;
} | null>;

/** Until R25 is verified upstream, require direct timing and session evidence for every case. */
export const normalActivityEligibility: ActivityEligibilitySource = async (db, evidence) => {
	if (evidence.sessions.some(session => session.mandatory === undefined)) return null;
	const { rows:[check] } = await db.query<{ valid:boolean }>(`
		SELECT NOT EXISTS (
			SELECT FROM "Registration" r WHERE r.activity_id=$1 AND r.status='cancelled'
			AND (r.decided_at IS NULL OR NOT isfinite(r.decided_at) OR
				r.decided_at >= (SELECT min(starts_at) FROM "ActivitySchedule" WHERE activity_id=$1))
		) AS valid`,[evidence.activity.activityId]);
	return check.valid ? { revision:'configured-sessions-and-recorded-cancellations-v1',cancellationCutoffVerified:true } : null;
};

export async function readActivityEligibility(db: PoolClient, evidence: ProposalEvidence, source: ActivityEligibilitySource) {
	const evaluated = evaluateSavedParticipation(evidence);
	const completedAt = evidence.completion.length === 1 ? evidence.completion[0].completedAt : null;
	if (!completedAt || !Number.isFinite(Date.parse(completedAt)) || !evaluated.hasProposal) return null;
	const { rows: [clock] } = await db.query<{ valid: boolean }>(`
		WITH cutoff AS (SELECT min(starts_at) AS starts, max(ends_at) AS ends FROM "ActivitySchedule" WHERE activity_id=$2)
		SELECT ($1::timestamptz BETWEEN cutoff.ends AND statement_timestamp()) AND NOT EXISTS (
			SELECT 1 FROM "Registration" r WHERE r.activity_id=$2 AND r.status='cancelled'
				AND r.decided_by_user_id IS NOT NULL AND (r.decided_at IS NULL OR NOT isfinite(r.decided_at) OR r.decided_at>=cutoff.starts)
		) AS valid FROM cutoff`, [completedAt, evidence.activity.activityId]);
	if (!clock.valid || evidence.registrations.some(row => Date.parse(row.confirmedAt!) > Date.parse(completedAt))) return null;
	const { activity, completion, sessions, registrations } = evidence;
	const proof = await source(db, { activity, completion, sessions, registrations });
	if (!proof?.revision.trim() || !proof.cancellationCutoffVerified) return null;
	const mandatory = sessions.filter(session => session.mandatory).map(session => session.sessionId);
	const unresolved = new Set(sessions.filter(session => session.mandatory === undefined).map(session => session.sessionId));
	const legacy = proof.requiredSessions;
	if (unresolved.size && (!legacy || Object.keys(legacy).length !== registrations.length)) return null;
	const required = [];
	for (const [index, registration] of evidence.registrations.entries()) {
		if (unresolved.size && !Object.hasOwn(legacy!, registration.registrationId)) return null;
		const legacyIds = unresolved.size ? legacy![registration.registrationId] : [];
		if (new Set(legacyIds).size !== legacyIds.length ||
			legacyIds.some(id => !unresolved.has(id) || !registration.sessionIds.includes(id))) return null;
		const ids = [...mandatory, ...legacyIds];
		const attendance = new Set(evaluated.evaluated[index].attendedSessionIds);
		required.push({ registrationId: registration.registrationId, sessionIds: [...ids].sort(),
			met: ids.every(id => attendance.has(id)) });
	}
	return { revision: proof.revision, required };
}
