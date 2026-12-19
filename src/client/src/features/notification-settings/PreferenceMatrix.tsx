'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { LockIcon } from '@/components/icons/LockIcon';
import { ComingSoonBadge } from '@/components/ui/ComingSoonBadge';
import { PreferenceRow } from './PreferenceRow';
import { PREFERENCE_ROWS, UNAVAILABLE_CHANNELS } from './preference-rows';
import { CHANNELS, type Channel, type NotificationPreferences, type PreferenceType } from './types';

/** Notification type by channel. Each cell is a switch named "<type>, <channel>". */
export function PreferenceMatrix({ preferences, onToggle }: { preferences: NotificationPreferences; onToggle: (type: PreferenceType, channel: Channel, value: boolean) => void }) {
	const t = useTranslations('notificationSettings');
	const ids = useId();
	const lockedHelpId = `${ids}-locked`;
	const unavailableHelpId = `${ids}-unavailable`;

	return (
		<div>
			<table className="w-full border-collapse text-left">
				<caption className="sr-only">{t('matrixCaption')}</caption>
				<thead className="max-sm:sr-only">
					<tr>
						<th scope="col" className="pb-2 pr-4 text-xs font-bold uppercase tracking-wider text-text-muted">{t('typeColumn')}</th>
						{CHANNELS.map(channel => (
							<th key={channel} scope="col" className="px-2 pb-2 text-center text-xs font-bold uppercase tracking-wider text-text-muted">
								<span className="flex flex-col items-center gap-1">
									{t(`channels.${channel}`)}
									{UNAVAILABLE_CHANNELS.includes(channel) ? <ComingSoonBadge /> : null}
								</span>
							</th>
						))}
					</tr>
				</thead>
				<tbody className="max-sm:flex max-sm:flex-col max-sm:gap-3">
					{PREFERENCE_ROWS.map(row => (
						<PreferenceRow
							key={row.type}
							row={row}
							value={preferences.matrix[row.type]}
							onToggle={(channel, value) => onToggle(row.type, channel, value)}
							lockedHelpId={lockedHelpId}
							unavailableHelpId={unavailableHelpId}
						/>
					))}
				</tbody>
			</table>
			<p id={lockedHelpId} className="mt-4 flex items-center gap-2 text-[0.8125rem] text-text-muted">
				<LockIcon aria-hidden="true" className="size-3.5 shrink-0" />
				{t('lockedHelp')}
			</p>
			<p id={unavailableHelpId} className="mt-1.5 text-[0.8125rem] text-text-muted">{t('pushHelp')}</p>
		</div>
	);
}
