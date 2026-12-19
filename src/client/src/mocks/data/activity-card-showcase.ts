import type { DiscoverySummary } from '@/features/activity-discovery/types';

/**
 * One catalog row for every card state, relative to `now`. Used by the card tests, and by the local
 * preview: in mock mode run `localStorage.setItem('myhcmus.activityShowcase', '1')` and reload the
 * Activities page. Registering and following do nothing on these rows.
 */
export function activityShowcase(now: Date): DiscoverySummary[] {
	const at = (days: number, hours = 0) => new Date(now.getTime() + days * 86_400_000 + hours * 3_600_000).toISOString();
	const row = (id: string, title: string, over: Partial<DiscoverySummary> & { days?: number | null } = {}): DiscoverySummary => {
		const { days = 10, ...rest } = over;
		return {
			id: `SHOW-${id}`,
			title,
			category: 'Community Service',
			organization: 'Student Affairs Office',
			startsAt: days === null ? null : at(days),
			endsAt: days === null ? null : at(days, 3),
			location: 'HCMUS Nguyễn Văn Cừ Campus, room A01',
			sessionCount: 1,
			capacity: 100,
			confirmedCount: 10,
			availableSeats: 90,
			waitlistEnabled: false,
			waitlistCount: 0,
			registrationOpensAt: at(-30),
			registrationClosesAt: at(30),
			registrationState: 'open',
			myRegistration: null,
			isFollowed: false,
			activityStatus: 'published',
			semester: { id: 1, name: 'Current semester' },
			topic: 'neither',
			score: null,
			...rest,
		};
	};
	const mine = (status: string) => ({ id: `R-${status}`, status, queuePosition: null });
	return [
		row('open', 'Open activity', { days: 12 }),
		row('few', 'Almost full activity', { days: 5, category: 'Academic Workshop', capacity: 20, confirmedCount: 19 }),
		row('registered', 'Registered activity', { days: 3, category: 'Leadership and Personal Development', myRegistration: mine('confirmed') }),
		row('waitlisted', 'Waitlisted activity', { days: 14, capacity: 20, confirmedCount: 20, registrationState: 'full', waitlistEnabled: true, myRegistration: mine('waitlisted') }),
		row('pending', 'Pending approval activity', { days: 15, myRegistration: mine('pending_approval') }),
		row('full', 'Full activity', { days: 16, category: 'Academic Workshop', capacity: 20, confirmedCount: 20, registrationState: 'full' }),
		row('closed', 'Closed activity', { days: 18, category: 'Arts', registrationState: 'closed' }),
		row('past', 'Past activity', { days: -5, capacity: 30, confirmedCount: 24, registrationState: 'closed', activityStatus: 'completed' }),
		row('unlimited', 'Unlimited activity', { days: 20, capacity: null as unknown as number, availableSeats: null as unknown as number, isFollowed: true }),
		row('undated', 'Undated activity', { days: null, location: null }),
		row('sessions', 'Multi-session activity', { days: 9, sessionCount: 4, endsAt: at(30) }),
		row('viewer', 'Activity seen by a non-student', { days: 22, isFollowed: null }),
	];
}
