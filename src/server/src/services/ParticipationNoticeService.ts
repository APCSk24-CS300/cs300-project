import type { Pool, PoolClient } from 'pg';
import { verificationTime } from '../helper/verificationTime.ts';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { existingVerificationNotice, initialVerificationNoticeWindow, queueVerificationNotice, unconfirmedCompletedActivities,
	type VerificationNoticeKind } from '../repositories/ParticipationNoticeRepository.ts';
import { attendanceAccess, Function7Error } from './Function7Access.ts';

type NoticeRecipient = { userId: string; language?: 'vi' | 'en' };
/** The Activity Management owner must resolve a single accountable assignee under the Activity lock. */
export type VerificationNoticeRecipientSource = (db: PoolClient, activityId: string) => Promise<NoticeRecipient | null>;

function message(kind: VerificationNoticeKind, title: string, deadlineAt: Date, language: NoticeRecipient['language']) {
	const deadline = verificationTime(deadlineAt);
	if (language === 'en') return kind === 'reminder'
		? `Initial participation verification for “${title}” is due by ${deadline}.`
		: `Initial participation verification for “${title}” is overdue. The deadline was ${deadline}.`;
	return kind === 'reminder'
		? `Hạn xác minh kết quả tham gia lần đầu cho hoạt động “${title}” là ${deadline}.`
		: `Hoạt động “${title}” đã quá hạn xác minh kết quả tham gia lần đầu. Hạn xác minh là ${deadline}.`;
}

/** UC-21 / UC-17. Called by an isolated runner or an owner-integrated scheduler. */
export class ParticipationNoticeService {
	constructor(private readonly pool: Pool, private readonly recipient?: VerificationNoticeRecipientSource,
		private readonly clock = () => new Date()) {}

	evaluate(activityId: string) {
		return withTransaction(this.pool, async db => {
			await db.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
			const { rows: [activity] } = await db.query<{ status: string; title: string }>(
				'SELECT status, title FROM "Activity" WHERE activity_id = $1 FOR UPDATE', [activityId]);
			if (activity?.status !== 'completed') return { state: 'inapplicable' } as const;
			const confirmed = await db.query('SELECT 1 FROM "ParticipationListVersion" WHERE activity_id = $1 LIMIT 1', [activityId]);
			if (confirmed.rowCount) return { state: 'confirmed' } as const;
			const window = await initialVerificationNoticeWindow(db, activityId, this.clock());
			if (!window) return { state: 'completion_unavailable' } as const;
			const { kind, auditId, deadlineAt, dueAt } = window;
			if (!kind) return { state: 'not_due', deadlineAt } as const;
			const existing = await existingVerificationNotice(db, auditId, kind);
			if (existing) return { state: 'already_queued', kind, notificationId: existing } as const;
			const recipient = await this.recipient?.(db, activityId);
			if (!recipient || !await this.authorizedAssignee(db, activityId, recipient.userId)) {
				return { state: 'recipient_unavailable', kind } as const;
			}
			const notificationId = await queueVerificationNotice(db, { activityId, auditId, kind, recipient: recipient.userId,
				message: message(kind, activity.title, deadlineAt, recipient.language), dueAt });
			return { state: 'queued', kind, notificationId } as const;
		});
	}

	async runBatch(after: string | null = null, limit = 100) {
		if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Expected a batch size from 1 to 100');
		const activities = await unconfirmedCompletedActivities(this.pool, after, limit + 1);
		const results = [];
		for (const activityId of activities.slice(0, limit)) {
			try {
				results.push({ activityId, ...await this.evaluate(activityId) });
			} catch (error) {
				results.push({ activityId, state: 'failed' as const, error });
			}
		}
		return { results, next: activities.length > limit ? activities[limit - 1] : null };
	}

	private async authorizedAssignee(db: PoolClient, activityId: string, userId: string) {
		try {
			return !(await attendanceAccess(db, userId, activityId, true)).officeOverride;
		} catch (error) {
			if (error instanceof Function7Error && [401, 403, 404].includes(error.status)) return false;
			throw error;
		}
	}
}
