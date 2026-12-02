import { NOTICE_TYPES, noticeMessage } from '../helper/activityNotices.ts';
import { pageParams } from '../helper/adminResponses.ts';
import { readRichField } from '../helper/richText.ts';
import type { RichDocument } from '../helper/richDocument.ts';
import type { Activity, ActorScope, Announcement, FieldError, ManagerActivityStore, NotificationOutcome } from '../types/ManagerActivity.ts';
import type { ActorContext } from './ManagerActivityService.ts';

export const TITLE_MAX = 200;
export const MESSAGE_MAX = 5000;

export type AnnouncementResult =
	| { kind: 'ok', announcement: Announcement, notifications: NotificationOutcome }
	| { kind: 'invalid', errors: FieldError[] }
	| { kind: 'not_found' }
	| { kind: 'forbidden' }
	| { kind: 'unavailable', status: string };

export type AnnouncementListResult =
	| { kind: 'ok', items: Announcement[], total: number, page: number, limit: number }
	| { kind: 'invalid', errors: FieldError[] }
	| { kind: 'not_found' };

export type RetryResult = { kind: 'ok', notifications: NotificationOutcome } | { kind: 'not_found' } | { kind: 'forbidden' };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Announcements of an activity (UC-19). Order after the middleware chain: scope (404 outside the manager's organizations, 403 for a member
 * who is not linked through ActivityManage, BR-ACT-11), validation (UC-19 A2), state (UC-19 A4), then the announcement is committed with its
 * audit entry and, only after that, the notifications are created: a failure there is reported and can be retried, and never undoes the
 * announcement (UC-19 A6, D-008). Announcements cannot be edited (D-004).
 */
export class ManagerAnnouncementService {
	private readonly store: ManagerActivityStore;

	constructor(store: ManagerActivityStore) {
		this.store = store;
	}

	/**
	 * Loads the activity and applies the scope rules (D-055). Reads need the owning organization in scope; writes also need the ActivityManage
	 * link, except for an office manager, whose write is marked `office-override` in the audit row (D-057, D-062).
	 */
	private async scoped(activityId: string, actor: ActorContext, write: boolean, action: string): Promise<{ kind: 'ok', activity: Activity, actorScope?: ActorScope } | { kind: 'not_found' } | { kind: 'forbidden' }> {
		const activity = await this.store.find(activityId, actor.actorUserId);
		if (!activity) return { kind: 'not_found' };
		const scope = await this.store.scopeFor(actor.actorUserId);
		if (!scope.organizationIds.includes(activity.organizationId)) {
			await this.store.recordDenied(actor.actorUserId, 'Activity', activityId, action);
			return { kind: 'not_found' };
		}
		if (write && !activity.canManage && !scope.office) {
			await this.store.recordDenied(actor.actorUserId, 'Activity', activityId, action);
			return { kind: 'forbidden' };
		}
		const actorScope: ActorScope | undefined = write && !activity.canManage && scope.office ? 'office-override' : undefined;
		return { kind: 'ok', activity: { ...activity, canManage: activity.canManage || scope.office }, actorScope };
	}

	async list(activityId: string, query: Record<string, unknown>, actor: ActorContext): Promise<AnnouncementListResult> {
		const scope = await this.scoped(activityId, actor, false, 'announcement.list');
		if (scope.kind !== 'ok') return { kind: 'not_found' };
		const paging = pageParams(query);
		if ('errors' in paging) return { kind: 'invalid', errors: paging.errors };
		const out = await this.store.listAnnouncements(activityId, paging.page, paging.limit);
		return { kind: 'ok', items: out.items, total: out.total, page: paging.page, limit: paging.limit };
	}

	async create(activityId: string, body: unknown, actor: ActorContext): Promise<AnnouncementResult> {
		const scope = await this.scoped(activityId, actor, true, 'announcement.publish');
		if (scope.kind !== 'ok') return scope;
		const input = isRecord(body) ? body : {};
		const errors: FieldError[] = [];
		for (const key of Object.keys(input)) if (key !== 'title' && key !== 'message' && key !== 'bodyDoc') errors.push({ field: key, code: 'INVALID_VALUE', message: `${key} cannot be set` });
		const rich = { ...input } as Record<string, unknown>;
		errors.push(...readRichField(rich, 'message', 'bodyDoc', { imageIds: (await this.store.inlineImageIds?.(activityId)) ?? new Set() }, false));
		const field = rich.bodyDoc !== undefined && input.bodyDoc !== undefined ? 'bodyDoc' : 'message';
		const title = typeof input.title === 'string' ? input.title.trim() : '';
		const message = typeof rich.message === 'string' ? rich.message.trim() : '';
		if (title === '') errors.push({ field: 'title', code: 'REQUIRED', message: 'Enter a title' });
		else if (title.length > TITLE_MAX) errors.push({ field: 'title', code: 'TOO_LONG', message: `Use at most ${TITLE_MAX} characters` });
		if (errors.some(e => e.field === 'bodyDoc' || e.field.startsWith('bodyDoc.'))) { /* the document was refused: say why, not that it is blank */ }
		else if (message === '') errors.push({ field, code: 'REQUIRED', message: 'Enter the message' });
		else if (message.length > MESSAGE_MAX) errors.push({ field, code: 'TOO_LONG', message: `Use at most ${MESSAGE_MAX} characters` });
		if (errors.length > 0) return { kind: 'invalid', errors };
		const status = scope.activity.status;
		if (status !== 'published' && status !== 'ongoing') return { kind: 'unavailable', status };
		const announcement = await this.store.createAnnouncement({ activityId, actorUserId: actor.actorUserId, title, message, bodyDoc: (rich.bodyDoc as RichDocument | null | undefined) ?? undefined, actorScope: scope.actorScope });
		return { kind: 'ok', announcement, notifications: await this.notify(scope.activity, announcement) };
	}

	/** Repeats the notice step for an announcement. Idempotent: a person who already has the notification is skipped (UC-19 A6). */
	async retry(activityId: string, announcementId: string, actor: ActorContext): Promise<RetryResult> {
		const scope = await this.scoped(activityId, actor, true, 'announcement.retry');
		if (scope.kind !== 'ok') return scope;
		const announcement = await this.store.announcement(activityId, announcementId);
		if (!announcement) return { kind: 'not_found' };
		return { kind: 'ok', notifications: await this.notify(scope.activity, announcement) };
	}

	private async notify(activity: Activity, announcement: Announcement): Promise<NotificationOutcome> {
		try {
			const count = await this.store.queueNotices({
				activityId: activity.activityId, type: NOTICE_TYPES.announcement, message: noticeMessage(NOTICE_TYPES.announcement, activity.title, announcement.title), announcementId: announcement.announcementId
			});
			return { status: 'queued', recipientCount: count };
		} catch (err) {
			console.error(`[MANAGER] ${new Date().toISOString()} announcement=${announcement.announcementId} kind=notice_failed`, err);
			return { status: 'failed', recipientCount: 0, failedReason: 'Notifications could not be created; the announcement itself is published' };
		}
	}
}
