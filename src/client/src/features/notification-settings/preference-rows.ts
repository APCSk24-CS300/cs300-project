import type { NotificationKind } from '@/features/notifications/notification-kind';
import type { Channel, ChannelPreference, NotificationPreferences, PreferenceType } from './types';

/**
 * The one definition of the Notifications settings rows. The server holds the same defaults and locks
 * (src/server/src/helper/notificationPreferences.ts) and is the authority: it refuses a locked cell set to
 * false. `kind` picks the icon and tint shared with the Notifications screens.
 */
export interface PreferenceRowConfig {
	type: PreferenceType;
	kind: NotificationKind;
	defaults: ChannelPreference;
	/** Cells that are on and cannot be changed. */
	locked: ReadonlyArray<Channel>;
}

export const PREFERENCE_ROWS: readonly PreferenceRowConfig[] = [
	{ type: 'registration_result', kind: 'confirmed', defaults: { inApp: true, email: true, push: true }, locked: ['inApp'] },
	{ type: 'activity_reminder', kind: 'reminder', defaults: { inApp: true, email: false, push: true }, locked: [] },
	{ type: 'activity_change', kind: 'update', defaults: { inApp: true, email: true, push: true }, locked: ['inApp'] },
	{ type: 'activity_availability', kind: 'update', defaults: { inApp: true, email: false, push: false }, locked: [] },
	{ type: 'activity_new', kind: 'system', defaults: { inApp: true, email: false, push: false }, locked: [] },
	{ type: 'announcement', kind: 'system', defaults: { inApp: true, email: true, push: false }, locked: ['inApp'] }
];

/** Push has no delivery yet: the column is shown, stored, and cannot be changed. */
export const UNAVAILABLE_CHANNELS: ReadonlyArray<Channel> = ['push'];

export function isLocked(type: PreferenceType, channel: Channel): boolean {
	return PREFERENCE_ROWS.find(row => row.type === type)?.locked.includes(channel) ?? false;
}

export function defaultPreferences(): NotificationPreferences {
	return {
		matrix: Object.fromEntries(PREFERENCE_ROWS.map(row => [row.type, { ...row.defaults }])) as NotificationPreferences['matrix'],
		markReadOnOpen: true
	};
}
