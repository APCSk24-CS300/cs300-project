import type { Pool, PoolClient } from 'pg';
import { readRequestActor, type RequestReviewScopeProvider } from '../middleware/RequireRequestAccess.ts';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { currentRequestAssignment, publicRequestId, type ManagedRequest } from '../repositories/RequestWorkflowRepository.ts';

export type RequestNoticeAccess = (
	notificationId: string, recipient: string, purpose: 'target' | 'email'
) => Promise<{ href: string } | null>;

/** The owner supplies current review scope and an authoritative email preference. */
export function createRequestNoticeAccess(pool: Pick<Pool,'connect'>, reviewScope: RequestReviewScopeProvider,
	emailAllowed: (db: PoolClient, recipient: string) => Promise<boolean | null>): RequestNoticeAccess {
	return (notificationId,recipient,purpose) => withTransaction(pool,async db => {
		const actor = await readRequestActor(db,recipient);
		if (!actor?.active || actor.mustChangePassword || actor.roles.length !== 1) return null;
		const { rows:[head] } = await db.query<Pick<ManagedRequest, 'id' | 'ownerId' | 'appealId' | 'kind' | 'semesterId' | 'activityId'>>(`
			SELECT h.request_id::text AS id,h.owner_id AS "ownerId",h.appeal_id::text AS "appealId",
				h.kind,h.semester_id AS "semesterId",h.activity_id AS "activityId"
			FROM "RequestNoticeCorrelation" c
			JOIN "Notification" n USING (notification_id)
			JOIN "ManagedRequest" h ON h.request_id=c.request_id
			WHERE c.notification_id::text=$1 AND c.recipient_user_id=$2 AND n.recipient_user_id=$2
				AND n.event_key='request:'||c.stable_change_id||':'||c.notice_kind
			FOR SHARE OF h`,[notificationId,recipient]);
		if (!head) return null;
		const role = actor.roles[0];
		if (role === 'student') {
			if (head.ownerId !== recipient || !actor.permissions.includes('appeal.submit')) return null;
		} else if (role === 'manager' && actor.permissions.includes('appeal.review')) {
			const assignment = await currentRequestAssignment(db,head.id);
			if (assignment?.managerId !== recipient || await reviewScope(db,recipient,assignment.scope,head) !== 'allowed') return null;
		} else return null;
		if (purpose === 'email' && await emailAllowed(db,recipient) !== true) return null;
		const prefix = role === 'student' ? '/student/requests/' : '/manager/appeals/';
		return { href:prefix+encodeURIComponent(publicRequestId(head)) };
	});
}
