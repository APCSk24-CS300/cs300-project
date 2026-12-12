'use client';

import { useTranslations } from 'next-intl';
import { BellIcon, CheckCircleIcon } from '@/components/icons/NotificationIcons';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';

/** Nothing to show: either no notifications at all, or none unread. */
export function NotificationEmptyState({ variant, browseHref }: { variant: 'all' | 'unread'; browseHref: string }) {
	const t = useTranslations('notifications');
	const Icon = variant === 'all' ? BellIcon : CheckCircleIcon;
	return (
		<EmptyState
			className="min-h-[320px]"
			icon={
				<span className="flex size-[4.5rem] items-center justify-center rounded-full bg-info-surface text-primary">
					<Icon className="size-8" />
				</span>
			}
			title={variant === 'all' ? t('empty.title') : t('empty.unreadTitle')}
			description={variant === 'all' ? t('empty.description') : t('empty.unreadDescription')}
			action={<Button href={browseHref} variant="primary">{t('empty.browse')}</Button>}
		/>
	);
}
