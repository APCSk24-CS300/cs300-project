'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Skeleton } from '@/components/ui/Skeleton';
import { Switch } from '@/components/ui/Switch';
import { useNotifications } from '@/features/notifications/NotificationsProvider';
import { SettingsSection } from '@/features/settings/components/SettingsSection';
import { PreferenceMatrix } from './PreferenceMatrix';
import { useNotificationPreferences } from './useNotificationPreferences';

/** Settings -> Notifications: what is sent, and where. Every change is saved as it is made. */
export function NotificationSettingsSection({ onResult }: { onResult: (result: 'saved' | 'failed') => void }) {
	const t = useTranslations('notificationSettings');
	const inbox = useNotifications();
	const [confirmingReset, setConfirmingReset] = useState(false);
	const { status, preferences, retry, toggle, setMarkReadOnOpen, reset } = useNotificationPreferences({
		onResult,
		onMarkReadOnOpen: value => inbox?.setMarkReadOnOpen(value)
	});

	return (
		<SettingsSection id="notifications" title={t('title')} description={t('description')}>
			{status === 'loading' ? (
				<div role="status" aria-label={t('loading')} className="flex flex-col gap-3">
					{Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-16 rounded-xl" />)}
				</div>
			) : null}
			{status === 'error' ? (
				<Alert variant="error">
					{t('loadFailed')}{' '}
					<button type="button" className="font-semibold underline" onClick={retry}>{t('retry')}</button>
				</Alert>
			) : null}
			{status === 'ready' ? (
				<>
					<PreferenceMatrix preferences={preferences} onToggle={(type, channel, value) => void toggle(type, channel, value)} />
					<div className="border-t border-divider pt-5">
						<Switch
							label={t('markReadOnOpen')}
							description={t('markReadOnOpenHelp')}
							checked={preferences.markReadOnOpen}
							onChange={value => void setMarkReadOnOpen(value)}
						/>
					</div>
					<div>
						<Button type="button" variant="ghost" size="sm" onClick={() => setConfirmingReset(true)}>{t('reset')}</Button>
					</div>
					<ConfirmDialog
						open={confirmingReset}
						title={t('resetTitle')}
						confirmLabel={t('resetConfirm')}
						onCancel={() => setConfirmingReset(false)}
						onConfirm={() => { setConfirmingReset(false); void reset(); }}
					>
						<p className="text-sm text-text-muted">{t('resetBody')}</p>
					</ConfirmDialog>
				</>
			) : null}
		</SettingsSection>
	);
}
