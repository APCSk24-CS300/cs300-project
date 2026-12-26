'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { cn } from '@/libs/cn';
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
	registrationsHref,
	onMarkRead
}: {
	item: NotificationItem;
	/** "My Registrations" for a student; omitted for other roles. */
	registrationsHref?: string;
	/** Shown for an unread item when opening does not mark it read (the user's setting). */
	onMarkRead?: () => void;
}) {
	const t = useTranslations('notifications');
	const text = useNotificationText();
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

	return (
		<article aria-label={text.title(item)} className="rounded-xl border border-divider bg-surface p-5 shadow-card">
			<div className="flex items-start gap-3">
				<span aria-hidden="true" className={cn('flex size-11 shrink-0 items-center justify-center rounded-full', tint)}>
					<Icon className="size-5" />
				</span>
				<div className="min-w-0">
					<span className={cn('inline-flex rounded-md px-2 py-0.5 text-xs font-semibold', tint)}>{text.kindLabel(item)}</span>
					<p className="mt-1 text-xs text-text-muted">{fullStamp(item.createdAt, text.locale)}</p>
				</div>
			</div>
			<h2 className="mt-3 text-lg font-bold leading-snug text-heading">{text.title(item)}</h2>
			<p className="mt-2 text-sm leading-relaxed text-text">{body}</p>

			{reason ? (
				<div className="mt-3.5 rounded-lg bg-warning/10 p-3">
					<p className="text-xs font-bold uppercase tracking-wider text-warning">{t('detail.reason')}</p>
					<p className="mt-1 text-sm text-text">{reason}</p>
				</div>
			) : null}

			{hasTarget && (requestNotice || (item.activityId && relatedActivityTitle)) ? (
				<div className="mt-4 rounded-lg border border-divider bg-surface-muted/50 px-3.5 py-2.5">
					<p className="text-xs font-bold uppercase tracking-wider text-text-muted">{requestNotice ? (text.locale === "vi" ? "Yêu cầu liên quan" : "Related request") : t('detail.relatedActivity')}</p>
					<div className="mt-1 flex items-center justify-between gap-3">
						{!requestNotice && targetStatus === 'ready' && targetResolution?.available && targetResolution.href ? (
							<Link href={targetResolution.href} className="min-w-0 truncate text-sm font-semibold text-primary hover:underline">
								{relatedActivityTitle}
							</Link>
						) : (
							<p className="min-w-0 truncate text-sm font-semibold text-heading">
								{requestNotice ? text.title(item) : relatedActivityTitle}
							</p>
						)}
						<span className={cn('shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold', tint)}>{text.kindLabel(item)}</span>
					</div>
				</div>
			) : null}

			{targetStatus === 'loading' ? <p className="mt-3 text-sm text-text-muted" role="status">{t('detail.checking')}</p> : null}
			{targetStatus === 'ready' && !targetResolution?.available ? <Alert variant="info" className="mt-3.5">{t('detail.unavailable')}</Alert> : null}
			{targetStatus === 'error' ? (
				<Alert variant="error" className="mt-3.5">
					{t('detail.checkFailed')} <button className="underline" type="button" onClick={() => setTargetAttempt(value => value + 1)}>{t('detail.retry')}</button>
				</Alert>
			) : null}

			<div className="mt-4 flex flex-wrap gap-2">
				{targetStatus === 'ready' && targetResolution?.available && targetResolution.href ? (
					<Button href={targetResolution.href} variant="primary" size="sm">{requestNotice ? (text.locale === 'vi' ? 'Xem yêu cầu' : 'View request') : verificationNotice ? (text.locale === 'vi' ? 'Xem điểm danh và kết quả' : 'View attendance and results') : t('detail.viewActivity')}</Button>
				) : null}
				{item.type === AI_FLAG_NOTICE_TYPE ? <Button href={AI_FLAGS_HREF} variant="primary" size="sm">{t('detail.openAiFlags')}</Button> : null}
				{registrationsHref ? <Button href={registrationsHref} variant="outline" size="sm">{t('detail.myRegistrations')}</Button> : null}
				{onMarkRead && item.readAt === null ? <Button type="button" variant="ghost" size="sm" onClick={onMarkRead}>{t('detail.markRead')}</Button> : null}
			</div>
		</article>
	);
}
