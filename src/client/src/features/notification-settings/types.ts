export const PREFERENCE_TYPES = [
	'registration_result',
	'activity_reminder',
	'activity_change',
	'activity_availability',
	'activity_new',
	'announcement'
] as const;
export type PreferenceType = (typeof PREFERENCE_TYPES)[number];

export const CHANNELS = ['inApp', 'email', 'push'] as const;
export type Channel = (typeof CHANNELS)[number];

export type ChannelPreference = Record<Channel, boolean>;

export interface NotificationPreferences {
	matrix: Record<PreferenceType, ChannelPreference>;
	markReadOnOpen: boolean;
}

export type NotificationPreferencesPatch = {
	matrix?: Partial<Record<PreferenceType, Partial<ChannelPreference>>>;
	markReadOnOpen?: boolean;
};
