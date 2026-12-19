import test from 'node:test';
import assert from 'node:assert/strict';
import {
	applyPatch,
	defaultPreferences,
	preferenceTypeOf,
	validatePatch,
	withDefaults
} from '../../src/helper/notificationPreferences.ts';
import { NotificationService } from '../../src/services/NotificationService.ts';
import { NotificationFakeStore, NotificationPreferenceFakeStore } from '../helpers/notificationFakes.ts';

test('a user with no saved row gets the documented defaults', () => {
	const { matrix, markReadOnOpen } = defaultPreferences();
	assert.equal(markReadOnOpen, true);
	assert.deepEqual(matrix.registration_result, { inApp: true, email: true, push: true });
	assert.deepEqual(matrix.activity_reminder, { inApp: true, email: false, push: true });
	assert.deepEqual(matrix.activity_change, { inApp: true, email: true, push: true });
	assert.deepEqual(matrix.activity_availability, { inApp: true, email: false, push: false });
	assert.deepEqual(matrix.activity_new, { inApp: true, email: false, push: false });
	assert.deepEqual(matrix.announcement, { inApp: true, email: true, push: false });
});

test('a locked in-app cell can never be turned off', () => {
	for (const type of ['registration_result', 'activity_change', 'announcement']) {
		const result = validatePatch({ matrix: { [type]: { inApp: false } } });
		assert.equal(result.ok, false);
		assert.equal(!result.ok && result.code, 'LOCKED_PREFERENCE');
	}
	assert.equal(validatePatch({ matrix: { registration_result: { inApp: true } } }).ok, true);
	// whatever was stored, a locked cell reads as on
	assert.equal(withDefaults({ matrix: { announcement: { inApp: false } } }).matrix.announcement.inApp, true);
});

test('unknown types, channels and values are rejected', () => {
	for (const body of [null, [], {}, { x: 1 }, { matrix: [] }, { matrix: { nope: { email: true } } },
		{ matrix: { announcement: { sms: true } } }, { matrix: { announcement: { email: 'yes' } } }, { markReadOnOpen: 1 }]) {
		const result = validatePatch(body);
		assert.equal(result.ok, false, JSON.stringify(body));
		assert.equal(!result.ok && result.code, 'INVALID_PREFERENCES');
	}
});

test('a patch changes only the cells it names', () => {
	const next = applyPatch(defaultPreferences(), { matrix: { activity_reminder: { email: true } }, markReadOnOpen: false });
	assert.deepEqual(next.matrix.activity_reminder, { inApp: true, email: true, push: true });
	assert.deepEqual(next.matrix.activity_new, defaultPreferences().matrix.activity_new);
	assert.equal(next.markReadOnOpen, false);
});

test('notification types map to a preference row; request types are not configurable', () => {
	assert.equal(preferenceTypeOf('registration_confirmed'), 'registration_result');
	assert.equal(preferenceTypeOf('activity_reminder'), 'activity_reminder');
	assert.equal(preferenceTypeOf('activity_schedule_changed'), 'activity_change');
	assert.equal(preferenceTypeOf('request_decision'), null);
});

test('service: saved preferences decide whether a notification and its email are created', async () => {
	const store = new NotificationFakeStore();
	const preferences = new NotificationPreferenceFakeStore();
	const service = new NotificationService(store, undefined, preferences);
	await service.updatePreferences('MUTED', { matrix: { activity_reminder: { inApp: false } } });
	await service.updatePreferences('NO-EMAIL', { matrix: { announcement: { email: false } } });
	const base = { eventKey: '', message: 'm' };
	await service.queueMany([
		{ ...base, recipientUserId: 'MUTED', eventKey: 'a', type: 'activity_reminder' },
		{ ...base, recipientUserId: 'OTHER', eventKey: 'b', type: 'activity_reminder' },
		{ ...base, recipientUserId: 'MUTED', eventKey: 'c', type: 'request_decision' },
		{ ...base, recipientUserId: 'NO-EMAIL', eventKey: 'd', type: 'activity_announcement' }
	]);
	const byKey = (key: string) => store.items.find(item => item.eventKey === key);
	assert.equal(byKey('a'), undefined, 'muted in-app reminder is not created');
	assert.ok(byKey('b'), 'default user still gets it');
	assert.ok(byKey('c'), 'a request notice is never filtered');
	assert.ok(byKey('d') && byKey('d')!.delivery === null, 'announcement kept in-app, no email queued');
	assert.equal(byKey('b')!.delivery, null, 'reminder email is off by default');
});

test('service: delivers everything when preferences cannot be read', async () => {
	const store = new NotificationFakeStore();
	const preferences = new NotificationPreferenceFakeStore();
	preferences.failReads = true;
	const service = new NotificationService(store, undefined, preferences);
	assert.equal(await service.queue({ recipientUserId: 'U', eventKey: 'x', type: 'activity_reminder', message: 'm' }), true);
});
