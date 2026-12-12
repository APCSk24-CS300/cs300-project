import { http, HttpResponse } from 'msw';
import { defaultPreferences } from '@/features/notification-settings/preference-rows';
import { PREFERENCE_TYPES, CHANNELS, type NotificationPreferences, type PreferenceType } from '@/features/notification-settings/types';
import { readDb } from '@/mocks/db/store';
import { bearerFrom, verifyToken } from '@/mocks/utils/token';

/** Dev data for mock mode only: saved preferences per user, kept for the session. */
const saved = new Map<string, NotificationPreferences>();
const LOCKED_IN_APP = new Set<PreferenceType>(['registration_result', 'activity_change', 'announcement']);

function recipient(request: Request): { id: string } | Response {
	const claims = verifyToken(bearerFrom(request));
	if (!claims) return HttpResponse.json({ success: false, code: 'UNAUTHORIZED', message: 'Sign in to view notifications' }, { status: 401 });
	const user = readDb().users.find(candidate => candidate.id === claims.sub);
	if (!user || user.status !== 'active' || (user.role !== 'student' && user.role !== 'manager')) {
		return HttpResponse.json({ success: false, code: 'FORBIDDEN', message: 'You do not have permission to view notifications' }, { status: 403 });
	}
	return { id: user.id };
}

function bad(message: string, code = 'INVALID_PREFERENCES') {
	return HttpResponse.json({ success: false, code, message }, { status: 400 });
}

export const notificationPreferenceHandlers = [
	http.get('http://localhost:8080/api/v1/notifications/preferences', ({ request }) => {
		const who = recipient(request);
		if (who instanceof Response) return who;
		return HttpResponse.json({ success: true, data: saved.get(who.id) ?? defaultPreferences() });
	}),
	http.patch('http://localhost:8080/api/v1/notifications/preferences', async ({ request }) => {
		const who = recipient(request);
		if (who instanceof Response) return who;
		const body = (await request.json().catch(() => null)) as { matrix?: Record<string, Record<string, unknown>>; markReadOnOpen?: unknown } | null;
		if (!body || typeof body !== 'object') return bad('Send an object with matrix and/or markReadOnOpen');
		const next = structuredClone(saved.get(who.id) ?? defaultPreferences());
		if (body.markReadOnOpen !== undefined) {
			if (typeof body.markReadOnOpen !== 'boolean') return bad('markReadOnOpen must be true or false');
			next.markReadOnOpen = body.markReadOnOpen;
		}
		for (const [type, cells] of Object.entries(body.matrix ?? {})) {
			if (!(PREFERENCE_TYPES as readonly string[]).includes(type)) return bad(`Unknown notification type ${type}`);
			for (const [channel, value] of Object.entries(cells ?? {})) {
				if (!(CHANNELS as readonly string[]).includes(channel) || typeof value !== 'boolean') return bad(`Invalid ${type}.${channel}`);
				if (channel === 'inApp' && !value && LOCKED_IN_APP.has(type as PreferenceType)) return bad('Important notifications are always shown in the app', 'LOCKED_PREFERENCE');
				next.matrix[type as PreferenceType][channel as 'inApp' | 'email' | 'push'] = value;
			}
		}
		saved.set(who.id, next);
		return HttpResponse.json({ success: true, data: next });
	})
];
