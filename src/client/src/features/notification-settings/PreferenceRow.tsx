'use client';

import { useTranslations } from 'next-intl';
import { LockIcon } from '@/components/icons/LockIcon';
import { SwitchControl } from '@/components/ui/Switch';
import { NOTIFICATION_KINDS } from '@/features/notifications/notification-kind';
import { cn } from '@/libs/cn';
import { UNAVAILABLE_CHANNELS, type PreferenceRowConfig } from './preference-rows';
import { CHANNELS, type Channel, type ChannelPreference } from './types';

type Props = {
	row: PreferenceRowConfig;
	value: ChannelPreference;
	onToggle: (channel: Channel, value: boolean) => void;
	/** Ids of the help texts that the locked and unavailable cells point to. */
	lockedHelpId: string;
	unavailableHelpId: string;
};

/** One notification type: a table row from sm up, a stacked card below it. */
export function PreferenceRow({ row, value, onToggle, lockedHelpId, unavailableHelpId }: Props) {
	const t = useTranslations('notificationSettings');
	const { Icon, tint } = NOTIFICATION_KINDS[row.kind];
	const name = t(`types.${row.type}.label`);

	return (
		<tr className="max-sm:flex max-sm:flex-col max-sm:gap-1 max-sm:rounded-xl max-sm:border max-sm:border-divider max-sm:p-4 sm:border-t sm:border-divider">
			<th scope="row" className="py-3.5 pr-4 text-left align-middle font-normal max-sm:p-0 max-sm:pb-2">
				<span className="flex items-start gap-3">
					<span aria-hidden="true" className={cn('mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full', tint)}>
						<Icon className="size-5" />
					</span>
					<span className="min-w-0">
						<span className="block text-[0.9375rem] font-semibold text-heading">{name}</span>
						<span className="mt-0.5 block text-[0.8125rem] leading-snug text-text-muted">{t(`types.${row.type}.description`)}</span>
					</span>
				</span>
			</th>
			{CHANNELS.map(channel => {
				const locked = row.locked.includes(channel);
				const unavailable = UNAVAILABLE_CHANNELS.includes(channel);
				const channelName = t(`channels.${channel}`);
				return (
					<td key={channel} className="px-2 py-1.5 text-center align-middle max-sm:flex max-sm:items-center max-sm:justify-between max-sm:p-0">
						<span aria-hidden="true" className="text-sm font-semibold text-heading sm:hidden">{channelName}</span>
						<span className="inline-flex items-center justify-center gap-1">
							{locked ? <LockIcon aria-hidden="true" className="size-3.5 text-text-muted" /> : null}
							<SwitchControl
								label={t('cellLabel', { type: name, channel: channelName })}
								checked={value[channel]}
								onChange={next => onToggle(channel, next)}
								locked={locked}
								disabled={unavailable}
								describedBy={locked ? lockedHelpId : unavailable ? unavailableHelpId : undefined}
							/>
						</span>
					</td>
				);
			})}
		</tr>
	);
}

