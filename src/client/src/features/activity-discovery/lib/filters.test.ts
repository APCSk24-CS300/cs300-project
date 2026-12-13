import { describe, expect, it } from 'vitest';
import { categoryTheme } from '../config/categoryTheme';
import type { DiscoverySummary } from '../types';
import { DEFAULT_VIEW, categoriesOf, hasActiveFilters, matchesView, scopeCounts, scopesFor, toggleCategory } from './filters';

const NOW = new Date('2026-12-10T03:00:00Z');
const row = (id: string, over: Partial<DiscoverySummary> = {}): DiscoverySummary => ({
	id, title: id, category: 'Community Service', organization: 'Org', startsAt: '2026-12-11T03:00:00Z', endsAt: '2026-12-11T05:00:00Z', location: null,
	sessionCount: 1, capacity: 10, confirmedCount: 0, availableSeats: 10, waitlistEnabled: false, waitlistCount: 0,
	registrationOpensAt: '2026-12-01T00:00:00Z', registrationClosesAt: '2026-12-09T00:00:00Z', registrationState: 'open',
	myRegistration: null, isFollowed: false, activityStatus: 'published', semester: { id: 1, name: 'Q1' }, topic: 'neither', score: null, ...over,
});
const rows = [
	row('a'),
	row('b', { category: 'Academic Workshop', isFollowed: true }),
	row('c', { registrationState: 'closed', myRegistration: { id: 'r', status: 'confirmed', queuePosition: null } }),
	row('d', { category: 'Academic Workshop', startsAt: '2027-01-20T03:00:00Z', endsAt: '2027-01-20T05:00:00Z' }),
];
const ids = (view = DEFAULT_VIEW) => rows.filter((r) => matchesView(r, view, NOW)).map((r) => r.id);

describe('activity filters', () => {
	it('combine scope AND category AND hide closed', () => {
		expect(ids()).toEqual(['a', 'b', 'c', 'd']);
		expect(ids({ ...DEFAULT_VIEW, category: 'Academic Workshop' })).toEqual(['b', 'd']);
		expect(ids({ ...DEFAULT_VIEW, scope: 'week', category: 'Academic Workshop' })).toEqual(['b']);
		expect(ids({ ...DEFAULT_VIEW, scope: 'open' })).toEqual(['a', 'b', 'd']);
		expect(ids({ ...DEFAULT_VIEW, scope: 'registered' })).toEqual(['c']);
		expect(ids({ ...DEFAULT_VIEW, scope: 'registered', hideClosed: true })).toEqual([]);
		expect(ids({ ...DEFAULT_VIEW, scope: 'following', category: 'Community Service' })).toEqual([]);
	});

	it('clears the category when its chip is tapped again, and knows when anything differs from the defaults', () => {
		expect(toggleCategory('', 'X')).toBe('X');
		expect(toggleCategory('X', 'X')).toBe('');
		expect(toggleCategory('X', 'Y')).toBe('Y');
		expect(hasActiveFilters(DEFAULT_VIEW, {})).toBe(false);
		expect(hasActiveFilters({ ...DEFAULT_VIEW, scope: 'week' }, {})).toBe(true);
		expect(hasActiveFilters({ ...DEFAULT_VIEW, category: 'X' }, {})).toBe(true);
		expect(hasActiveFilters({ ...DEFAULT_VIEW, hideClosed: true }, {})).toBe(true);
		expect(hasActiveFilters(DEFAULT_VIEW, { q: 'x' })).toBe(true);
	});

	it('counts each scope only when every row is loaded and Open now is not the server filter', () => {
		expect(scopeCounts(rows, DEFAULT_VIEW, NOW, true)).toEqual({ '': 4, open: 3, week: 3, following: 1, registered: 1 });
		expect(scopeCounts(rows, { ...DEFAULT_VIEW, category: 'Academic Workshop' }, NOW, true)).toEqual({ '': 2, open: 2, week: 1, following: 1, registered: 0 });
		expect(scopeCounts(rows, DEFAULT_VIEW, NOW, false)).toBeNull();
		expect(scopeCounts(rows, { ...DEFAULT_VIEW, scope: 'open' }, NOW, true)).toBeNull();
	});

	it('offers Following and Registered to students only, and lists categories from the data without repeats', () => {
		expect(scopesFor(false)).toEqual(['', 'open', 'week']);
		expect(scopesFor(true)).toHaveLength(5);
		expect(categoriesOf(['Arts'], rows)).toEqual(['Arts', 'Community Service', 'Academic Workshop']);
	});

	it('gives every category, known or not, a chip tint from tokens', () => {
		expect(categoryTheme('Something new')).toBe(categoryTheme(''));
		expect(categoryTheme('Academic Workshop').tint).toBe('border-cat-academic-ink bg-cat-academic-ink/10');
		expect(JSON.stringify(categoryTheme('Something new'))).not.toMatch(/#[0-9a-f]{3,6}\b/i);
	});
});
