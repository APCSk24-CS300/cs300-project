import type { Pool } from 'pg';
import { paged, type PageParams } from '../helper/adminResponses.ts';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { participationEvidence } from '../repositories/ParticipationReviewRepository.ts';
import { attendanceAccess, Function7Error } from './Function7Access.ts';
import { fingerprint } from './Function7PreviewService.ts';

export const verificationDeadline = (completedAt: Date | null) =>
	completedAt ? new Date(completedAt.getTime() + 120 * 60 * 60 * 1000) : null;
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
	const eligible = threshold === null ? [] : rows.filter(row => row.associated > 0 && row.attended >= threshold);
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

	constructor(pool: Pool, clock = () => new Date()) {
		this.pool = pool;
		this.clock = clock;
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
