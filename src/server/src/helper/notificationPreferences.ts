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

const on = { inApp: true, email: true, push: true };
export const DEFAULT_MATRIX: Record<PreferenceType, ChannelPreference> = {
	registration_result: { ...on },
	activity_reminder: { inApp: true, email: false, push: true },
	activity_change: { ...on },
	activity_availability: { inApp: true, email: false, push: false },
	activity_new: { inApp: true, email: false, push: false },
	announcement: { inApp: true, email: true, push: false }
};

/** In-app cells that can never be turned off: important notices always reach the app. */
export const LOCKED_IN_APP: ReadonlySet<PreferenceType> = new Set(['registration_result', 'activity_change', 'announcement']);

export function defaultPreferences(): NotificationPreferences {
	return {
		matrix: Object.fromEntries(PREFERENCE_TYPES.map(type => [type, { ...DEFAULT_MATRIX[type] }])) as Record<PreferenceType, ChannelPreference>,
		markReadOnOpen: true
	};
}

/** Saved cells over the defaults; locked cells are forced on, whatever was stored. */
export function withDefaults(stored: { matrix?: unknown; markReadOnOpen?: boolean } | null | undefined): NotificationPreferences {
	const result = defaultPreferences();
	const matrix = (stored?.matrix && typeof stored.matrix === 'object' ? stored.matrix : {}) as Record<string, Partial<ChannelPreference>>;
	for (const type of PREFERENCE_TYPES) {
		for (const channel of CHANNELS) {
			const value = matrix[type]?.[channel];
			if (typeof value === 'boolean') result.matrix[type][channel] = value;
		}
		if (LOCKED_IN_APP.has(type)) result.matrix[type].inApp = true;
	}
	if (typeof stored?.markReadOnOpen === 'boolean') result.markReadOnOpen = stored.markReadOnOpen;
	return result;
}

export type PatchResult = { ok: true; patch: NotificationPreferencesPatch } | { ok: false; code: 'INVALID_PREFERENCES' | 'LOCKED_PREFERENCE'; message: string };

export function validatePatch(body: unknown): PatchResult {
	const invalid = (message: string): PatchResult => ({ ok: false, code: 'INVALID_PREFERENCES', message });
	if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid('Send an object with matrix and/or markReadOnOpen');
	const input = body as Record<string, unknown>;
	const patch: NotificationPreferencesPatch = {};
	for (const key of Object.keys(input)) if (key !== 'matrix' && key !== 'markReadOnOpen') return invalid(`Unknown field ${key}`);
	if ('markReadOnOpen' in input) {
		if (typeof input.markReadOnOpen !== 'boolean') return invalid('markReadOnOpen must be true or false');
		patch.markReadOnOpen = input.markReadOnOpen;
	}
	if ('matrix' in input) {
		const matrix = input.matrix;
		if (!matrix || typeof matrix !== 'object' || Array.isArray(matrix)) return invalid('matrix must be an object');
		patch.matrix = {};
		for (const [type, cells] of Object.entries(matrix as Record<string, unknown>)) {
			if (!(PREFERENCE_TYPES as readonly string[]).includes(type)) return invalid(`Unknown notification type ${type}`);
			if (!cells || typeof cells !== 'object' || Array.isArray(cells)) return invalid(`${type} must be an object`);
			const out: Partial<ChannelPreference> = {};
			for (const [channel, value] of Object.entries(cells as Record<string, unknown>)) {
				if (!(CHANNELS as readonly string[]).includes(channel)) return invalid(`Unknown channel ${channel}`);
				if (typeof value !== 'boolean') return invalid(`${type}.${channel} must be true or false`);
				if (channel === 'inApp' && value === false && LOCKED_IN_APP.has(type as PreferenceType)) {
					return { ok: false, code: 'LOCKED_PREFERENCE', message: 'Important notifications are always shown in the app' };
				}
				out[channel as Channel] = value;
			}
			patch.matrix[type as PreferenceType] = out;
		}
	}
	if (patch.matrix === undefined && patch.markReadOnOpen === undefined) return invalid('Send matrix and/or markReadOnOpen');
	return { ok: true, patch };
}

export function applyPatch(current: NotificationPreferences, patch: NotificationPreferencesPatch): NotificationPreferences {
	const next = withDefaults(current);
	for (const [type, cells] of Object.entries(patch.matrix ?? {})) Object.assign(next.matrix[type as PreferenceType], cells);
	if (patch.markReadOnOpen !== undefined) next.markReadOnOpen = patch.markReadOnOpen;
	return withDefaults(next);
}

const TYPE_TO_PREFERENCE: Record<string, PreferenceType> = {
	registration_confirmed: 'registration_result',
	registration_cancelled: 'registration_result',
	registration_rejected: 'registration_result',
	activity_capacity_cancelled: 'registration_result',
	activity_capacity_waitlisted: 'registration_result',
	activity_reminder: 'activity_reminder',
	activity_schedule_changed: 'activity_change',
	activity_cancelled: 'activity_change',
	activity_announcement: 'announcement'
};

/** The preference row a notification type belongs to; null for types the user cannot configure (requests, verification). */
export function preferenceTypeOf(notificationType: string): PreferenceType | null {
	return TYPE_TO_PREFERENCE[notificationType] ?? null;
}
