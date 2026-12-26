import type { Pool } from 'pg';
import { paged, type PageParams } from '../helper/adminResponses.ts';
import { readParticipationHistory, type HistoryEvidence } from '../repositories/ParticipationHistoryRepository.ts';
import { missing } from './Function7Access.ts';
import { missingParticipation, reportFunction7Integrity } from './Function7IntegrityService.ts';
import { attendedThreshold, unverifiedOutcome, verificationDeadline } from './ParticipationReviewService.ts';

function outcomeFor(row: HistoryEvidence, deadline: Date | null, minimum: number | null, now: Date) {
	if (row.official) {
		if (!row.official.evaluated) return { outcome: null, integrityIssue: null, dependencyCode: 'ATTENDANCE_EVIDENCE_UNAVAILABLE' };
		if (!row.official.eligible) return { outcome: 'not_eligible' as const, integrityIssue: null };
		if (!row.verifiedAt || row.invalidatedAt) return { outcome: null, integrityIssue: missingParticipation };
		return { outcome: 'verified' as const, integrityIssue: null };
	}
	if (row.verificationAuditId && !row.verifiedAt) return { outcome: null, integrityIssue: missingParticipation };
	if (row.verifiedAt && !row.invalidatedAt) return { outcome: 'verified' as const, integrityIssue: null };
	if (!deadline) return { outcome: null, integrityIssue: null, dependencyCode: 'COMPLETION_ANCHOR_UNAVAILABLE' };
	if (!row.associated || minimum === null) return { outcome: null, integrityIssue: null, dependencyCode: 'ATTENDANCE_EVIDENCE_UNAVAILABLE' };
	if (row.revisedAttendance) return { outcome: unverifiedOutcome(deadline, now), integrityIssue: null };
	return { outcome: row.attended < minimum ? 'not_eligible' as const : unverifiedOutcome(deadline, now), integrityIssue: null };
}

export function historyView(row: HistoryEvidence, now: Date) {
	const completed = row.completedAt ? new Date(row.completedAt) : null;
	const deadline = verificationDeadline(completed);
	const minimum = attendedThreshold(row.minimum, row.sessions);
	const status = outcomeFor(row, deadline, minimum, now);
	return {
		registrationId: row.registrationId,
		activity: { activityId: row.activityId, title: row.title, completedAt: completed?.toISOString() ?? null,
			scoringSemesterId: row.scoringSemesterId },
		scheduleTimes: row.scheduleTimes ?? [],
		semesterIds: row.semesterIds.filter((id): id is string => id !== null),
		...status, corrected: row.corrected,
		officialVersion: row.officialVersion ? {
			...row.officialVersion, confirmedAt: new Date(row.officialVersion.confirmedAt).toISOString(),
		} : null,
		verifiedAt: status.outcome === 'verified' && row.verifiedAt ? new Date(row.verifiedAt).toISOString() : null,
		deadlineAt: deadline?.toISOString() ?? null,
		attendance: { countedSessions: row.official ? (row.official.evaluated ? row.official.attended : null) :
			(row.associated && !row.revisedAttendance ? row.attended : null), minimumAttendedSessions: minimum },
	};
}

export class ParticipationHistoryService {
	private readonly pool: Pool;
	private readonly clock: () => Date;

	constructor(pool: Pool, clock = () => new Date()) {
		this.pool = pool;
		this.clock = clock;
	}

	private async present(subject: string, row: HistoryEvidence, now: Date) {
		const detail = historyView(row, now);
		if (detail.integrityIssue === missingParticipation && row.verificationAuditId) {
			await reportFunction7Integrity(this.pool, subject, {
				kind: missingParticipation, studentId: subject, activityId: row.activityId,
				subjectRef: row.registrationId, evidenceRefs: [`audit:${row.verificationAuditId}`],
			});
		}
		return detail;
	}

	async list(subject: string, filter: { semesterId?: string; activityId?: string; semesterIds?: string[]; q?: string }, paging: PageParams) {
		const { rows, total } = await readParticipationHistory(this.pool, subject, filter, paging);
		const now = this.clock();
		const items = [];
		for (const row of rows) {
			const { attendance: _attendance, ...item } = await this.present(subject, row, now);
			items.push(item);
		}
		return paged(items, paging.page, paging.limit, total);
	}

	async detail(subject: string, registrationId: string) {
		const { rows } = await readParticipationHistory(this.pool, subject, { registrationId }, { page: 1, limit: 1 });
		if (!rows[0]) return missing();
		return this.present(subject, rows[0], this.clock());
	}
}
