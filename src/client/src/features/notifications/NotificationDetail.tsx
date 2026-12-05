'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { isApiError } from '@/libs/api-client';
import { toUserMessage } from '@/libs/error-messages';
import { notificationService } from './notification.service';
import type { NotificationTargetResolution } from './notification.service';
import type { NotificationItem } from './types';

export function NotificationDetail({
	item,
	onChanged
}: {
	item: NotificationItem;
	onChanged: (item: NotificationItem) => void;
}) {
	const [retryPending, setRetryPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [target, setTarget] = useState<{ key: string; status: 'ready' | 'error'; resolution: NotificationTargetResolution | null }>({ key: '', status: 'ready', resolution: null });
	const [targetAttempt, setTargetAttempt] = useState(0);
	const targetKey = `${item.notificationId}:${item.targetType ?? ''}:${item.targetId ?? ''}:${targetAttempt}`;

	useEffect(() => {
		let active = true;
		if (!item.targetType || !item.targetId) return () => { active = false; };
		void notificationService.resolveTarget(item.notificationId)
			.then(resolution => { if (active) setTarget({ key: targetKey, status: 'ready', resolution }); })
			.catch(() => { if (active) setTarget({ key: targetKey, status: 'error', resolution: null }); });
		return () => { active = false; };
	}, [item.notificationId, item.targetId, item.targetType, targetAttempt, targetKey]);

	const targetStatus = !item.targetType || !item.targetId
		? 'ready'
		: target.key === targetKey ? target.status : 'loading';
	const targetResolution = !item.targetType || !item.targetId
		? { available: false, href: null }
		: target.key === targetKey ? target.resolution : null;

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
		<article className="rounded-card border border-divider bg-surface p-5">
			<p className="text-base font-medium text-heading">{item.message}</p>
			{item.targetType && item.targetId ? (
				<p className="mt-2 text-sm text-text-muted">
					Related context: {item.targetType.replace('_', ' ')} #{item.targetId}
				</p>
			) : null}
			{targetStatus === 'loading' ? <p className="mt-3 text-sm text-text-muted" role="status">Checking related context…</p> : null}
			{targetStatus === 'ready' && targetResolution?.available && targetResolution.href ? (
				<Link className="mt-3 inline-flex min-h-11 items-center font-semibold text-primary underline" href={targetResolution.href}>Open related context</Link>
			) : null}
			{targetStatus === 'ready' && !targetResolution?.available ? (
				<Alert variant="info" className="mt-4">Related context is no longer available.</Alert>
			) : null}
			{targetStatus === 'error' ? <Alert variant="error" className="mt-4">Related context could not be checked. <button className="underline" type="button" onClick={() => setTargetAttempt(value => value + 1)}>Retry</button></Alert> : null}
			{error ? <Alert variant="error" className="mt-4">{error}</Alert> : null}
			{item.delivery && item.delivery.status !== 'sent' ? (
				<Button
					type="button"
					className="mt-4"
					isLoading={retryPending}
					disabled={retryPending || item.delivery.status === 'exhausted'}
					onClick={() => void retryDelivery()}
				>
					Retry email delivery
				</Button>
			) : null}
		</article>
	);
}
