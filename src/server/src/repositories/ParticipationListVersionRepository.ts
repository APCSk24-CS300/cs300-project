import type { OfficialBase } from '../services/OfficialBase.ts';
import type { PoolClient } from 'pg';
import { paged, type PageParams } from '../helper/adminResponses.ts';
import { verificationDeadlineInterval } from '../helper/verificationTime.ts';
import type { ProposalEvidence } from './ParticipationReviewRepository.ts';
import type { CreditDisposition } from './ParticipationRepository.ts';

type Student = Pick<ProposalEvidence['registrations'][number], 'registrationId' | 'studentNumber' | 'studentName'>;
export interface VersionParticipant {
	student: Student;
	attendedSessionIds: string[];
	attendedCount: number;
}
export interface BaseScoreDecision {
	studentId: string;
	ruleKey: string;
	state: 'effective' | 'held' | 'ineligible' | 'not_applicable' | 'suppressed' | 'duplicate';
	points: number | null;
	reason?: string;
	officialBase?: OfficialBase;
	recordId?: string;
	eventRevision?: number;
}
export interface VersionSnapshot {
	schemaVersion: 1;
	evidence: ProposalEvidence;
	sessions: { sessionId: string; startsAt: string; endsAt: string; location: string | null; registeredCount: number; attendedCount: number }[];
	participants: VersionParticipant[];
	confirmation?: { evidenceKey: string; counts: ConfirmationCounts; correctedRegistrationIds: string[]; credits: CreditDisposition[];
		baseScores?: BaseScoreDecision[] };
}

export interface ConfirmationCounts {
	addedParticipants: number;
	removedParticipants: number;
	unchangedParticipants: number;
	awardedCredits: number;
	reactivatedCredits: number;
	excludedDependentCredits: number;
	retainedIndependentCredits: number;
}

interface VersionSummaryRow {
	version: number;
	confirmedAt: Date;
	confirmedByUserId: string;
	confirmedByName: string;
	participantCount: number;
	initialLate: boolean | null;
}

const summaryColumns = `version, confirmed_at AS "confirmedAt", confirmed_by_user_id AS "confirmedByUserId",
	confirmed_by_name AS "confirmedByName", initial_late AS "initialLate",
	jsonb_array_length(snapshot->'participants') AS "participantCount"`;

export async function readParticipationListVersion(db: PoolClient, activityId: string, version?: number) {
	const { rows } = await db.query<VersionSummaryRow & {
		activityId: string; auditId: string; evidenceKey: string; reviewToken: string;
		title: string; completedAt: Date; initialDeadlineAt: Date; scoringSemesterId: string;
		minimumAttendedSessions: number; snapshot: VersionSnapshot;
	}>(`SELECT ${summaryColumns}, activity_id AS "activityId", audit_id::text AS "auditId",
		evidence_key AS "evidenceKey", review_token AS "reviewToken", activity_title AS title,
		completed_at AS "completedAt", completed_at + ${verificationDeadlineInterval} AS "initialDeadlineAt",
		scoring_semester_id::text AS "scoringSemesterId", minimum_attended_sessions AS "minimumAttendedSessions", snapshot
		FROM "ParticipationListVersion" WHERE activity_id = $1 AND ($2::integer IS NULL OR version = $2)
		ORDER BY version DESC LIMIT 1`, [activityId, version ?? null]);
	return rows[0] ?? null;
}

export async function listParticipationListVersions(db: PoolClient, activityId: string, { page, limit }: PageParams) {
	const { rows: [head] } = await db.query<{ count: number }>(
		'SELECT max(version)::int AS count FROM "ParticipationListVersion" WHERE activity_id = $1', [activityId]);
	const { rows } = await db.query<VersionSummaryRow>(`SELECT ${summaryColumns} FROM "ParticipationListVersion"
		WHERE activity_id = $1 ORDER BY version DESC LIMIT $2 OFFSET $3`, [activityId, limit, (page - 1) * limit]);
	return paged(rows, page, limit, head.count ?? 0);
}

export type StoredVersion = NonNullable<Awaited<ReturnType<typeof readParticipationListVersion>>>;

export async function recordParticipationListVersion(db: PoolClient, publication: {
	activityId: string; actor: string; version: number; confirmedAt: string; completedAt: string; evidenceKey: string; reviewToken: string;
	auditId: string; scoringSemesterId: string; minimum: number; snapshot: VersionSnapshot;
}) {
	const { activityId, actor, version, confirmedAt, completedAt, evidenceKey, reviewToken, auditId, scoringSemesterId, minimum, snapshot } = publication;
	await db.query(`INSERT INTO "ParticipationListVersion" (activity_id,version,confirmed_at,confirmed_by_user_id,
		confirmed_by_name,initial_late,evidence_key,review_token,audit_id,activity_title,completed_at,
		scoring_semester_id,minimum_attended_sessions,snapshot)
		SELECT a.activity_id,$3,$4,u.user_id,u.full_name,
			CASE WHEN $3 = 1 THEN $4::timestamptz > $5::timestamptz + ${verificationDeadlineInterval} END,
			$6,$7,$8,a.title,$5,$9,$10,$11 FROM "Activity" a CROSS JOIN "User" u
		WHERE a.activity_id = $1 AND u.user_id = $2`,
	[activityId, actor, version, confirmedAt, completedAt, evidenceKey, reviewToken, auditId, scoringSemesterId, minimum, snapshot]);
	const stored = await readParticipationListVersion(db, activityId, version);
	if (!stored) throw new Error('The confirmed version was not stored');
	return stored;
}

export async function readConfirmationReplay(db: PoolClient, activityId: string, actor: string, reviewToken: string) {
	const { rows: [replay] } = await db.query<{ requestKey: string; version: number; unchanged: boolean }>(`
		SELECT request_key AS "requestKey", version, unchanged FROM "ParticipationConfirmationReplay"
		WHERE activity_id=$1 AND actor_user_id=$2 AND review_token=$3`, [activityId, actor, reviewToken]);
	return replay ?? null;
}

export async function recordConfirmationReplay(db: PoolClient, activityId: string, actor: string, reviewToken: string,
	requestKey: string, version: number, unchanged: boolean) {
	await db.query(`INSERT INTO "ParticipationConfirmationReplay" (activity_id,actor_user_id,review_token,request_key,version,unchanged)
		VALUES ($1,$2,$3,$4,$5,$6)`, [activityId, actor, reviewToken, requestKey, version, unchanged]);
}

export function confirmationReceipt(stored: StoredVersion, unchanged: boolean) {
	const { activityId, version, confirmedAt, confirmedByUserId, confirmedByName, participantCount, initialLate, auditId } = stored;
	const counts = stored.snapshot.confirmation?.counts;
	if (!counts) throw new Error('The stored confirmation receipt is unavailable');
	return { activityId, summary: { version, confirmedAt, confirmedByUserId, confirmedByName, participantCount, initialLate },
		previousVersion: version === 1 ? null : version - 1, auditId,
		...(unchanged ? { addedParticipants: 0, removedParticipants: 0, unchangedParticipants: participantCount,
			awardedCredits: 0, reactivatedCredits: 0, excludedDependentCredits: 0, retainedIndependentCredits: 0 } : counts) };
}
