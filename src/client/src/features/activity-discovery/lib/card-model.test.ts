import { describe, expect, it } from 'vitest';
import { activityShowcase } from '@/mocks/data/activity-card-showcase';
import { categoryTheme } from '../config/categoryTheme';
import { capacityInfo, compareActivities, deriveActivityStatus, getRelativeTime, isThisWeek, selectFeaturedActivity, toActivityCardModel, type ActivityCardModel } from './card-model';

const now = new Date('2026-12-07T03:00:00.000Z'); // Monday 10:00 in Ho Chi Minh City
const models = activityShowcase(now).map(toActivityCardModel);
const get = (id: string) => models.find(model => model.id === `SHOW-${id}`)!;
const make = (over: Partial<ActivityCardModel>): ActivityCardModel => ({ ...get('open'), ...over });
const inDays = (days: number) => new Date(now.getTime() + days * 86_400_000);

describe('toActivityCardModel', () => {
	it('maps the API row, and reads null capacity and null dates', () => {
		expect(get('open')).toMatchObject({ organizer: 'Student Affairs Office', term: 'Current semester', capacity: 100, registeredCount: 10, canFollow: true, isFollowing: false, isRegistered: false });
		expect(get('unlimited')).toMatchObject({ capacity: null, isFollowing: true });
		expect(get('undated')).toMatchObject({ start: null, end: null, location: null });
		expect(get('viewer').canFollow).toBe(false);
	});

	it('knows the three registration states and ignores others', () => {
		expect(['registered', 'waitlisted', 'pending'].map(id => get(id).myRegistration)).toEqual(['confirmed', 'waitlisted', 'pending_approval']);
		const cancelled = toActivityCardModel({ ...activityShowcase(now)[0]!, myRegistration: { id: 'r', status: 'cancelled', queuePosition: null } });
		expect(cancelled).toMatchObject({ myRegistration: null, isRegistered: false });
	});

	it('maps hasMandatorySessions defaulting to false', () => {
		expect(toActivityCardModel({ ...activityShowcase(now)[0]!, hasMandatorySessions: true }).hasMandatorySessions).toBe(true);
		expect(toActivityCardModel({ ...activityShowcase(now)[0]!, hasMandatorySessions: false }).hasMandatorySessions).toBe(false);
		expect(toActivityCardModel({ ...activityShowcase(now)[0]!, hasMandatorySessions: undefined }).hasMandatorySessions).toBe(false);
	});

	it('offers a waiting list only for a full activity that has one', () => {
		expect(get('waitlisted').waitlistOpen).toBe(true);
		expect(get('full').waitlistOpen).toBe(false);
	});
});

describe('deriveActivityStatus', () => {
	it('gives every showcase state', () => {
		const expected = { open: 'open', few: 'few', registered: 'registered', waitlisted: 'waitlisted', pending: 'pending_approval', full: 'full', closed: 'closed', past: 'past', unlimited: 'open', undated: 'open', sessions: 'open' };
		for (const [id, status] of Object.entries(expected)) expect(deriveActivityStatus(get(id), now), id).toBe(status);
	});

	it('puts past first, and never calls an undated activity past', () => {
		expect(deriveActivityStatus(make({ end: inDays(-1), myRegistration: 'confirmed' }), now)).toBe('past');
		expect(deriveActivityStatus(make({ start: inDays(-1), end: null }), now)).toBe('past');
		expect(deriveActivityStatus(make({ start: null, end: null, registrationOpen: false }), now)).toBe('closed');
	});

	it('treats few as 3 places or 10 percent, and never for no limit', () => {
		expect(deriveActivityStatus(make({ capacity: 100, registeredCount: 90 }), now)).toBe('few');
		expect(deriveActivityStatus(make({ capacity: 100, registeredCount: 89 }), now)).toBe('open');
		expect(deriveActivityStatus(make({ capacity: 10, registeredCount: 7 }), now)).toBe('few');
		expect(deriveActivityStatus(make({ capacity: null, registeredCount: 5000 }), now)).toBe('open');
	});
});

describe('getRelativeTime', () => {
	it('names today, tomorrow, days ahead, running and ended', () => {
		expect(getRelativeTime({ start: new Date('2026-12-07T10:00:00.000Z'), end: null }, now)).toMatchObject({ key: 'today', tone: 'soon' });
		expect(getRelativeTime({ start: inDays(1), end: null }, now)).toMatchObject({ key: 'tomorrow' });
		expect(getRelativeTime({ start: inDays(3), end: null }, now)).toMatchObject({ key: 'inDays', days: 3, tone: 'soon' });
		expect(getRelativeTime({ start: inDays(4), end: null }, now)).toMatchObject({ days: 4, tone: 'normal' });
		expect(getRelativeTime({ start: inDays(-2), end: inDays(2) }, now)).toMatchObject({ key: 'ongoing' });
		expect(getRelativeTime({ start: inDays(-2), end: inDays(-1) }, now)).toMatchObject({ key: 'ended', tone: 'past' });
		expect(getRelativeTime({ start: null, end: null }, now)).toBeNull();
	});
});

describe('capacityInfo', () => {
	it('words and bar for each state', () => {
		expect(capacityInfo(get('open'), now)).toMatchObject({ text: 'available', tone: 'primary', left: 90, percent: 10 });
		expect(capacityInfo(get('few'), now)).toMatchObject({ text: 'few', tone: 'warning', left: 1, percent: 95 });
		expect(capacityInfo(get('full'), now)).toMatchObject({ text: 'full', tone: 'neutral', percent: 100 });
		expect(capacityInfo(get('registered'), now)).toMatchObject({ text: 'confirmed', tone: 'success' });
		expect(capacityInfo(get('waitlisted'), now).text).toBe('waitlisted');
		expect(capacityInfo(get('pending'), now).text).toBe('pending');
		expect(capacityInfo(get('past'), now)).toMatchObject({ text: 'completed', registered: 24, capacity: 30 });
		expect(capacityInfo(get('unlimited'), now)).toMatchObject({ text: 'noLimit', percent: null });
	});
});

describe('selectFeaturedActivity', () => {
	const a = make({ id: 'a', start: inDays(2), capacity: 50, registeredCount: 10 });
	const b = make({ id: 'b', start: inDays(5), capacity: 20, registeredCount: 18 });
	const unlimited = make({ id: 'u', start: inDays(1), capacity: null });
	const far = make({ id: 'far', start: inDays(30), capacity: 5, registeredCount: 4 });

	it('prefers the fewest places within 7 days, counting no limit as the most', () => {
		expect(selectFeaturedActivity([unlimited, a, b, far], now)?.id).toBe('b');
		expect(selectFeaturedActivity([unlimited, far], now)?.id).toBe('u');
	});

	it('falls back to the soonest open one, else nothing', () => {
		expect(selectFeaturedActivity([make({ id: 'later', start: inDays(40) }), far], now)?.id).toBe('far');
		expect(selectFeaturedActivity([get('full'), get('closed'), get('past'), get('undated'), get('registered')], now)).toBeNull();
	});
});

describe('order, week and category', () => {
	it('sorts required non-past first, then dated by start, then undated, then past', () => {
		const requiredLater = make({ id: 'REQ-later', start: inDays(30), hasMandatorySessions: true });
		const requiredPast = make({ id: 'REQ-past', start: inDays(-5), end: inDays(-4), hasMandatorySessions: true });
		const order = [get('past'), requiredPast, get('undated'), get('open'), requiredLater, get('registered')].sort(compareActivities(now)).map(model => model.id);
		expect(order).toEqual(['REQ-later', 'SHOW-registered', 'SHOW-open', 'SHOW-undated', 'SHOW-past', 'REQ-past']);
	});

	it('puts the nearest upcoming activity first whatever its registration state, and the most recent past one first', () => {
		const at = (id: string, days: number, over: Partial<ActivityCardModel> = {}) => make({ id, start: inDays(days), end: inDays(days + 0.1), ...over });
		const order = [at('old', -30), at('later', 9), at('recent', -2), at('full', 4, { capacity: 1, registeredCount: 1, registrationOpen: false }), at('closed', 2, { registrationOpen: false })].sort(compareActivities(now)).map(model => model.id);
		expect(order).toEqual(['closed', 'full', 'later', 'recent', 'old']);
	});

	it('knows this week (Monday to Sunday)', () => {
		expect(isThisWeek({ start: inDays(6) }, now)).toBe(true);
		expect(isThisWeek({ start: inDays(7) }, now)).toBe(false);
	});

	it('never crashes on an unknown category', () => {
		expect(categoryTheme('Something new')).toBe(categoryTheme(''));
		expect(categoryTheme('Leadership And Personal Development').ink).toBe('text-cat-leadership-ink');
	});
});
