import { describe, expect, it } from 'vitest';
import { activityTitleOf, ageOf, categoryOf, groupOf, kindOf, splitReason, timeOf } from './notification-kind';

describe('notification kinds', () => {
	it('maps known type codes', () => {
		expect(kindOf({ type: 'registration_confirmed', message: '' })).toBe('confirmed');
		expect(kindOf({ type: 'registration.promoted', message: '' })).toBe('confirmed');
		expect(kindOf({ type: 'activity_cancelled', message: '' })).toBe('cancelled');
		expect(kindOf({ type: 'activity_reminder', message: '' })).toBe('reminder');
		expect(kindOf({ type: 'activity_schedule_changed', message: '' })).toBe('update');
		expect(kindOf({ type: 'x', message: 'Hoạt động “Hội thảo AI” đã bị hủy.' })).toBe('cancelled');
		expect(kindOf({ type: 'training_score_final', message: 'confirmed' })).toBe('system');
		expect(kindOf({ type: 'training_score_preliminary', message: 'confirmed' })).toBe('system');
	});

	it('reads an unknown type from the text, then falls back to system', () => {
		expect(kindOf({ type: 'x', message: 'Your registration was rejected.' })).toBe('cancelled');
		expect(kindOf({ type: 'x', message: 'The talk starts soon' })).toBe('reminder');
		expect(kindOf({ type: 'x', message: 'Hello' })).toBe('system');
		expect(categoryOf({ type: 'activity_announcement', message: '' })).toBe('announcements');
	});

	it('splits a reason off the message', () => {
		expect(splitReason('Cancelled. Reason: Room closed')).toEqual({ body: 'Cancelled.', reason: 'Room closed' });
		expect(splitReason('Plain message')).toEqual({ body: 'Plain message', reason: null });
	});

	it('reads the activity title from the text', () => {
		expect(activityTitleOf('Your registration for the Research Skills Bootcamp is confirmed.')).toBe('Research Skills Bootcamp');
		expect(activityTitleOf('Hoạt động “Coding Challenge 2026” đã thay đổi lịch hoặc địa điểm.')).toBe('Coding Challenge 2026');
		expect(activityTitleOf('Your registration for REG-12345 is confirmed.')).toBeNull();
		expect(activityTitleOf('Hello')).toBeNull();
	});

	it('groups by day in the school time zone', () => {
		const now = new Date('2026-12-07T10:00:00+07:00');
		expect(groupOf('2026-12-07T00:30:00+07:00', now)).toBe('today');
		expect(groupOf('2026-12-06T23:30:00+07:00', now)).toBe('yesterday');
		expect(groupOf('2026-12-01T10:00:00+07:00', now)).toBe('earlier');
		expect(timeOf('2026-12-07T00:05:00+07:00', 'en')).toBe('00:05');
	});

	it('reports a short age', () => {
		const now = new Date('2026-12-07T10:00:00Z');
		expect(ageOf('2026-12-07T09:55:00Z', now)).toEqual({ unit: 'minutes', n: 5 });
		expect(ageOf('2026-12-07T07:00:00Z', now)).toEqual({ unit: 'hours', n: 3 });
		expect(ageOf('2026-12-05T10:00:00Z', now)).toEqual({ unit: 'days', n: 2 });
	});
});
