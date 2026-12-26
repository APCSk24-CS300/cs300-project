import { usesOfficialBase } from './OfficialBase.ts';
import type { Pool, PoolClient } from 'pg';
import { paged, type PageParams } from '../helper/adminResponses.ts';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { participationEvidence } from '../repositories/ParticipationReviewRepository.ts';
import { completedActivitySummary, toAttendanceSummary } from '../repositories/AttendanceListRepository.ts';
import { listParticipationListVersions, readParticipationListVersion } from '../repositories/ParticipationListVersionRepository.ts';
import { attendanceAccess, Function7Error, missing } from './Function7Access.ts';
import { fingerprint } from './Function7PreviewService.ts';
import type { ActivityPolicySource } from './Function7Policy.ts';
import { proposalDifferences } from './ParticipationProposal.ts';
import { readOfficialParticipationReview, type ParticipationVerificationService } from './ParticipationVerificationService.ts';
import { verificationDeadline } from '../helper/verificationTime.ts';

export { verificationDeadline };
export const unverifiedOutcome = (deadline: Date, now: Date) =>
	now > deadline ? 'overdue' : 'pending_verification';
export const attendedThreshold = (minimum: number | null, sessionCount: number) =>
	minimum !== null && minimum > 0 && minimum <= sessionCount ? minimum : null;

export function evaluateEligibility(
	evidence: Awaited<ReturnType<typeof participationEvidence>>,
	minimum: number | null, now: Date,
) {
	const { completedAt, rows, sessionCount } = evidence;
	const deadline = verificationDeadline(completedAt);
	const lifecycle = deadline ? unverifiedOutcome(deadline, now) : null;
	const threshold = attendedThreshold(minimum, sessionCount);
	const unsupported = rows.filter(row => !row.associated || threshold === null).length;
	const eligible = threshold === null ? [] : rows.filter(row => row.associated > 0 && row.attended >= threshold && row.mandatoryMet);
	const candidates = eligible.filter(row => !row.verified).map(row => ({
		registrationId: row.registrationId, studentNumber: row.studentNumber, studentName: row.studentName,
		eligibleAttendedCount: row.attended, minimumAttendedCount: threshold!,
		currentOutcome: lifecycle, existingCredit: null,
	}));
	return {
		completedAt: completedAt?.toISOString() ?? null, deadlineAt: deadline?.toISOString() ?? null,
		serverTime: now.toISOString(),
		status: lifecycle && !unsupported && !candidates.length && eligible.some(row => row.verified) ? 'verified' : lifecycle,
		blockers: [
			...(!deadline ? ['COMPLETION_ANCHOR_UNAVAILABLE'] : []),
			...(unsupported || threshold === null ? ['ATTENDANCE_EVIDENCE_UNAVAILABLE'] : []),
			'SCORING_CONFIGURATION_REQUIRED',
		],
		counts: { confirmed: rows.length, eligible: eligible.length, outstanding: candidates.length,
			verified: rows.filter(row => row.verified).length, unavailable: unsupported },
		candidates,
	};
}

export class ParticipationReviewService {
	private readonly pool: Pool;
	private readonly clock: () => Date;
	private readonly policySource?: ActivityPolicySource;
	private readonly verification?: ParticipationVerificationService;

	constructor(pool: Pool, clock = () => new Date(), policySource?: ActivityPolicySource, verification?: ParticipationVerificationService) {
		this.pool = pool;
		this.clock = clock;
		this.policySource = policySource;
		this.verification = verification;
	}

	private scopedRead<T>(actor: string, activityId: string, read: (db: PoolClient) => Promise<T>) {
		return withTransaction(this.pool, async db => {
			await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
			const activity = await attendanceAccess(db, actor, activityId, false);
			if (activity.status !== 'completed') throw new Function7Error(409, 'INVALID_STATE', 'The activity must be completed');
			return read(db);
		});
	}

	proposal(actor: string, activityId: string, { page, limit }: PageParams) {
		return this.scopedRead(actor, activityId, async db => {
			const { latest, evaluation, matchesVersion, revision, blockers, plan, policy, scoring } = await readOfficialParticipationReview(db, activityId,
				this.verification?.policySource ?? this.policySource, Boolean(this.verification), false,
				this.verification?.eligibilitySource,this.verification?.unscoredOnly,actor);
			const activity = toAttendanceSummary(await completedActivitySummary(db, activityId, this.clock(), matchesVersion));
			const { items, ...counts } = evaluation.hasProposal ? proposalDifferences(evaluation.evaluated, latest?.snapshot.participants ?? [])
				: { items: [], participantCount: null, addedCount: null, removedCount: null, unchangedCount: null };
			return { revision, data: { activity, hasProposal: evaluation.hasProposal, canConfirm: Boolean(plan && !blockers.length), blockers,
				...(policy && policy.mode !== 'legacy_numeric' && { scoringMode:policy.binding.mode }),
				...(policy?.mode === 'declarative_activity' && { ruleBoundScoring:true,
					...(policy.legacy && policy.binding.baseRuleKey && usesOfficialBase(policy.bound.compiled.interpretation) &&
						{ officialBaseConfirmation:true }) }),
				...counts, ...paged(items.slice((page - 1) * limit, page * limit).map(item => {
					const score = scoring?.decisions.find(row => row.studentId === item.student.studentNumber);
					return score ? { ...item,score:{ state:score.state,points:score.points,reason:score.reason } } : item;
				}), page, limit, items.length) } };
		});
	}

	versions(actor: string, activityId: string, page: PageParams) {
		return this.scopedRead(actor, activityId, db => listParticipationListVersions(db, activityId, page));
	}

	latestForExport(actor: string, activityId: string) {
		return this.scopedRead(actor, activityId, async db => {
			const stored = await readParticipationListVersion(db, activityId);
			if (!stored) throw new Function7Error(409, 'INVALID_STATE', 'There is no confirmed Participation List');
			return stored;
		});
	}

	version(actor: string, activityId: string, version: number, { page, limit }: PageParams) {
		return this.scopedRead(actor, activityId, async db => {
			const stored = await readParticipationListVersion(db, activityId, version);
			if (!stored) return missing();
			const { snapshot, title, completedAt, initialDeadlineAt, scoringSemesterId, minimumAttendedSessions,
				confirmedAt, confirmedByUserId, confirmedByName, participantCount, initialLate } = stored;
			return { activityId, title, completedAt, initialDeadlineAt, scoringSemesterId, minimumAttendedSessions,
				summary: { version, confirmedAt, confirmedByUserId, confirmedByName, participantCount, initialLate },
				sessions: snapshot.sessions, ...paged(snapshot.participants.slice((page - 1) * limit, page * limit), page, limit, participantCount) };
		});
	}

	read(actor: string, activityId: string, { page, limit }: PageParams, query?: string) {
		return withTransaction(this.pool, async db => {
			const head = await attendanceAccess(db, actor, activityId, true);
			if (head.status !== 'completed') throw new Function7Error(409, 'INVALID_STATE', 'The activity must be completed');
			const evidence = await participationEvidence(db, activityId);
			const { candidates, ...review } = evaluateEligibility(evidence, head.min_attended_sessions, this.clock());
			const revision = fingerprint([activityId, evidence, head.min_attended_sessions, review.blockers]);
			const q = query?.toLocaleLowerCase();
			const items = q ? candidates.filter(row => `${row.studentNumber} ${row.studentName}`.toLocaleLowerCase().includes(q)) : candidates;
			return { activityId, revision, ...review,
				candidates: paged(items.slice((page - 1) * limit, page * limit), page, limit, items.length) };
		});
	}
}
