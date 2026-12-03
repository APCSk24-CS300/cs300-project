'use client';

import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { isApiError } from '@/libs/api-client';
import { toUserMessage } from '@/libs/error-messages';
import { notificationService } from './notification.service';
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
