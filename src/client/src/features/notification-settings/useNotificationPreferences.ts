'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { defaultPreferences, isLocked, PREFERENCE_ROWS } from './preference-rows';
import { notificationPreferencesService } from './preferences.service';
import type { Channel, NotificationPreferences, PreferenceType } from './types';

export type PreferencesStatus = 'loading' | 'error' | 'ready';

interface Options {
	/** Called after a save succeeds or fails, so the page can announce it. */
	onResult?: (result: 'saved' | 'failed') => void;
	/** Called with the saved "mark as read when I open" value, so open screens follow it. */
	onMarkReadOnOpen?: (value: boolean) => void;
}

/**
 * Loads the preferences and changes them as the user toggles: each change shows at once and is sent
 * on its own; if the request fails, only that change is put back.
 */
export function useNotificationPreferences({ onResult, onMarkReadOnOpen }: Options = {}) {
	const [status, setStatus] = useState<PreferencesStatus>('loading');
	const [preferences, setPreferencesState] = useState<NotificationPreferences>(defaultPreferences);
	// The latest value, readable at once: a rollback needs what was shown before the change.
	const latest = useRef(preferences);
	const setPreferences = useCallback((next: (current: NotificationPreferences) => NotificationPreferences) => {
		latest.current = next(latest.current);
		setPreferencesState(latest.current);
	}, []);
	const [attempt, setAttempt] = useState(0);
	const callbacks = useRef({ onResult, onMarkReadOnOpen });
	useEffect(() => { callbacks.current = { onResult, onMarkReadOnOpen }; });

	useEffect(() => {
		let active = true;
		notificationPreferencesService.get()
			.then(loaded => { if (active) { setPreferences(() => loaded); setStatus('ready'); callbacks.current.onMarkReadOnOpen?.(loaded.markReadOnOpen); } })
			.catch(() => { if (active) setStatus('error'); });
		return () => { active = false; };
	}, [attempt, setPreferences]);

	const retry = useCallback(() => { setStatus('loading'); setAttempt(value => value + 1); }, []);

	const toggle = useCallback(async (type: PreferenceType, channel: Channel, value: boolean) => {
		if (isLocked(type, channel)) return;
		const previous = latest.current.matrix[type][channel];
		setPreferences(current => ({ ...current, matrix: { ...current.matrix, [type]: { ...current.matrix[type], [channel]: value } } }));
		try {
			await notificationPreferencesService.update({ matrix: { [type]: { [channel]: value } } });
			callbacks.current.onResult?.('saved');
		} catch {
			setPreferences(current => ({ ...current, matrix: { ...current.matrix, [type]: { ...current.matrix[type], [channel]: previous } } }));
			callbacks.current.onResult?.('failed');
		}
	}, [setPreferences]);

	const setMarkReadOnOpen = useCallback(async (value: boolean) => {
		const previous = latest.current.markReadOnOpen;
		setPreferences(current => ({ ...current, markReadOnOpen: value }));
		callbacks.current.onMarkReadOnOpen?.(value);
		try {
			await notificationPreferencesService.update({ markReadOnOpen: value });
			callbacks.current.onResult?.('saved');
		} catch {
			setPreferences(current => ({ ...current, markReadOnOpen: previous }));
			callbacks.current.onMarkReadOnOpen?.(previous);
			callbacks.current.onResult?.('failed');
		}
	}, [setPreferences]);

	const reset = useCallback(async () => {
		const defaults = defaultPreferences();
		const before = latest.current;
		setPreferences(() => defaults);
		callbacks.current.onMarkReadOnOpen?.(true);
		try {
			await notificationPreferencesService.update({
				matrix: Object.fromEntries(PREFERENCE_ROWS.map(row => [row.type, { ...row.defaults }])),
				markReadOnOpen: true
			});
			callbacks.current.onResult?.('saved');
		} catch {
			setPreferences(() => before);
			callbacks.current.onMarkReadOnOpen?.(before.markReadOnOpen);
			callbacks.current.onResult?.('failed');
		}
	}, [setPreferences]);

	return { status, preferences, retry, toggle, setMarkReadOnOpen, reset };
}
