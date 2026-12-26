'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { isApiError } from '@/libs/api-client';
import { cn } from '@/libs/cn';
import { toUserMessage } from '@/libs/error-messages';
import { notificationService } from './notification.service';
import type { NotificationTargetResolution } from './notification.service';
import { NOTIFICATION_KINDS, activityTitleOf, fullStamp, kindOf, splitReason } from './notification-kind';
import { useNotificationText } from './use-notification-text';
import type { NotificationItem } from './types';

/** `Notification.type` of the notice administrators get when the AI assistant saves a blocked question (specs/003 design 7.3). */
export const AI_FLAG_NOTICE_TYPE = 'ai_flag_created';
const AI_FLAGS_HREF = '/admin/ai-flags';

export function NotificationDetail({
	item,
	onChanged,
	registrationsHref,
	onMarkRead
}: {
	item: NotificationItem;
	onChanged: (item: NotificationItem) => void;
	/** "My Registrations" for a student; omitted for other roles. */
	registrationsHref?: string;
	/** Shown for an unread item when opening does not mark it read (the user's setting). */
	onMarkRead?: () => void;
}) {
	const t = useTranslations('notifications');
	const text = useNotificationText();
	const [retryPending, setRetryPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [target, setTarget] = useState<{ key: string; status: 'ready' | 'error'; resolution: NotificationTargetResolution | null }>({ key: '', status: 'ready', resolution: null });
	const [targetAttempt, setTargetAttempt] = useState(0);
	const targetKey = `${item.notificationId}:${item.targetType ?? ''}:${item.targetId ?? ''}:${targetAttempt}`;
	const kind = kindOf(item);
	const { Icon, tint } = NOTIFICATION_KINDS[kind];
	const { body, reason } = splitReason(item.message);
	const hasTarget = Boolean(item.targetType && item.targetId);
	const requestNotice = ["request_submitted","request_decision","request_assigned","request_updated"].includes(item.type);
	const verificationNotice = ["participation_verification_reminder","participation_verification_overdue"].includes(item.type);
	const relatedActivityTitle = activityTitleOf(body);

	useEffect(() => {
		let active = true;
		if (!item.targetType || !item.targetId) return () => { active = false; };
		void notificationService.resolveTarget(item.notificationId)
			.then(resolution => { if (active) setTarget({ key: targetKey, status: 'ready', resolution }); })
			.catch(() => { if (active) setTarget({ key: targetKey, status: 'error', resolution: null }); });
		return () => { active = false; };
	}, [item.notificationId, item.targetId, item.targetType, targetAttempt, targetKey]);

	const targetStatus = !hasTarget ? 'ready' : target.key === targetKey ? target.status : 'loading';
	const targetResolution = !hasTarget ? { available: false, href: null } : target.key === targetKey ? target.resolution : null;

	async function retryDelivery() {
		setRetryPending(true);
		setError(null);
		try {
			const delivery = await notificationService.retryDelivery(item.notificationId);
			onChanged({ ...item, delivery });
		} catch (caught) {
			setError(isApiError(caught) ? caught.message : toUserMessage(caught, 'load'));
		} finally {
			setRetryPending(false);
		}
	}

	return (
		<article aria-label={text.title(item)} className="rounded-[1.25rem] border border-divider bg-surface p-6 shadow-card">
			<div className="flex items-start gap-4">
				<span aria-hidden="true" className={cn('flex size-14 shrink-0 items-center justify-center rounded-full', tint)}>
					<Icon className="size-7" />
				</span>
				<div className="min-w-0">
					<span className={cn('inline-flex rounded-pill px-2.5 py-0.5 text-xs font-semibold', tint)}>{text.kindLabel(item)}</span>
					<p className="mt-1 text-xs text-text-muted">{fullStamp(item.createdAt, text.locale)}</p>
				</div>
			</div>
			<h2 className="mt-4 text-xl font-extrabold leading-snug text-heading">{text.title(item)}</h2>
			<p className="mt-2 text-[0.9375rem] leading-relaxed text-text">{body}</p>

			{reason ? (
				<div className="mt-4 rounded-xl bg-warning/10 p-3.5">
					<p className="text-xs font-bold uppercase tracking-wider text-warning">{t('detail.reason')}</p>
					<p className="mt-1 text-sm text-text">{reason}</p>
				</div>
			) : null}

			{hasTarget && (requestNotice || (item.activityId && relatedActivityTitle)) ? (
				<div className="mt-5 rounded-xl border border-divider bg-surface-muted/60 p-3.5">
					<p className="text-xs font-bold uppercase tracking-wider text-text-muted">{requestNotice ? (text.locale === "vi" ? "Yêu cầu liên quan" : "Related request") : t('detail.relatedActivity')}</p>
					<div className="mt-1.5 flex items-center justify-between gap-3">
						<p className="min-w-0 truncate text-sm font-semibold text-heading">
							{requestNotice ? text.title(item) : relatedActivityTitle}
						</p>
						<span className={cn('shrink-0 rounded-pill px-2.5 py-0.5 text-xs font-semibold', tint)}>{text.kindLabel(item)}</span>
					</div>
				</div>
			) : null}

			{targetStatus === 'loading' ? <p className="mt-3 text-sm text-text-muted" role="status">{t('detail.checking')}</p> : null}
			{targetStatus === 'ready' && !targetResolution?.available ? <Alert variant="info" className="mt-4">{t('detail.unavailable')}</Alert> : null}
			{targetStatus === 'error' ? (
				<Alert variant="error" className="mt-4">
					{t('detail.checkFailed')} <button className="underline" type="button" onClick={() => setTargetAttempt(value => value + 1)}>{t('detail.retry')}</button>
				</Alert>
			) : null}
			{error ? <Alert variant="error" className="mt-4">{error}</Alert> : null}

			<div className="mt-5 flex flex-wrap gap-2.5">
				{targetStatus === 'ready' && targetResolution?.available && targetResolution.href ? (
					<Button href={targetResolution.href} variant="primary">{requestNotice ? (text.locale === "vi" ? "Xem yêu cầu" : "View request") : verificationNotice ? (text.locale === "vi" ? "Xem điểm danh và kết quả" : "View attendance and results") : t('detail.viewActivity')}</Button>
				) : null}
				{item.type === AI_FLAG_NOTICE_TYPE ? <Button href={AI_FLAGS_HREF} variant="primary">{t('detail.openAiFlags')}</Button> : null}
				{registrationsHref ? <Button href={registrationsHref} variant="outline">{t('detail.myRegistrations')}</Button> : null}
				{onMarkRead && item.readAt === null ? <Button type="button" variant="ghost" onClick={onMarkRead}>{t('detail.markRead')}</Button> : null}
			</div>

			{item.delivery && item.delivery.status !== 'sent' ? (
				<Button
					type="button"
					className="mt-4"
					isLoading={retryPending}
					disabled={retryPending || item.delivery.status === 'exhausted'}
					onClick={() => void retryDelivery()}
				>
					{t('detail.retryEmail')}
				</Button>
			) : null}
		</article>
	);
}
