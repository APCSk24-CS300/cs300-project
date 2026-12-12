import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ActivityDiscoveryService } from '../../src/services/ActivityDiscoveryService.ts';
import type { ActivityDiscoveryDetail, ActivityDiscoveryStore } from '../../src/types/ActivityDiscovery.ts';

function detail(overrides: Partial<ActivityDiscoveryDetail> = {}): ActivityDiscoveryDetail {
	return {
		id: 'ACT-1',
		title: 'Campus Cleanup',
		category: 'Volunteer',
		organization: 'Green Club',
		startsAt: '2026-12-10T02:00:00.000Z',
		endsAt: '2026-12-10T05:00:00.000Z',
		location: 'Campus',
		sessionCount: 1,
		capacity: 20,
		confirmedCount: 5,
		availableSeats: 15,
		waitlistEnabled: false,
		waitlistCount: 0,
		registrationOpensAt: '2026-12-01T00:00:00.000Z',
		registrationClosesAt: '2026-12-09T00:00:00.000Z',
		registrationState: 'open',
		myRegistration: null,
		isFollowed: false,
		activityStatus: 'published',
		semester: { id: 1, name: '2026-2027/1', startsAt: '2026-09-01', endsAt: '2027-01-15' },
		topic: 'a',
		score: null,
		description: 'Details',
		eligibilityNotes: null,
		eligibleFaculties: [],
		eligible: true,
		sessions: [],
		minAttendedSessions: null,
		cancellationDeadline: null,
		waitlistAvailable: false,
		announcements: [],
		...overrides,
	};
}

test('follow handles open, upcoming, full, closed, missing, and storage-rejected activities', async () => {
	let currentDetail: ActivityDiscoveryDetail | null = detail({ registrationState: 'open' });
	let setFollowResult = true;
	const calls: [string, string, boolean][] = [];
	const store = {
		get: async () => currentDetail,
		setFollow: async (userId: string, activityId: string, followed: boolean) => {
			calls.push([userId, activityId, followed]);
			return setFollowResult;
		},
	} as unknown as ActivityDiscoveryStore;

	const service = new ActivityDiscoveryService(store);

	for (const registrationState of ['open', 'upcoming', 'full'] as const) {
		currentDetail = detail({ registrationState });
		assert.equal(await service.follow('u1', 'ACT-1'), 'ok', registrationState);
	}
	assert.equal(calls.length, 3);

	currentDetail = detail({ registrationState: 'closed' });
	assert.equal(await service.follow('u1', 'ACT-1'), 'closed');
	assert.equal(calls.length, 3, 'closed activity must not invoke setFollow');

	currentDetail = null;
	assert.equal(await service.follow('u1', 'ACT-404'), 'not_found');

	currentDetail = detail({ registrationState: 'open' });
	setFollowResult = false;
	assert.equal(await service.follow('u1', 'ACT-1'), 'not_found');
});

test('unfollow and followerIds delegate directly to the store', async () => {
	const unfollowed: [string, string, boolean][] = [];
	const store = {
		setFollow: async (userId: string, activityId: string, followed: boolean) => {
			unfollowed.push([userId, activityId, followed]);
			return true;
		},
		followerIds: async (activityId: string) => (activityId === 'ACT-1' ? ['s1', 's2'] : []),
	} as unknown as ActivityDiscoveryStore;

	const service = new ActivityDiscoveryService(store);
	await service.unfollow('s1', 'ACT-1');
	assert.deepEqual(unfollowed, [['s1', 'ACT-1', false]]);
	assert.deepEqual(await service.followerIds('ACT-1'), ['s1', 's2']);
	assert.deepEqual(await service.followerIds('ACT-2'), []);
});

test('publishFollowerUpdate deduplicates followers, short-circuits when empty, and propagates publisher errors', async () => {
	let followers = ['s1', 's2', 's1'];
	const store = { followerIds: async () => followers } as unknown as ActivityDiscoveryStore;
	const service = new ActivityDiscoveryService(store);

	const published: unknown[] = [];
	await service.publishFollowerUpdate(
		{
			kind: 'activity.announcement',
			activityId: 'ACT-1',
			eventId: 'evt-1',
			type: 'activity.announcement',
			message: 'Room updated',
		},
		{ publish: async (intents) => { published.push(intents); } },
	);
	assert.deepEqual(published, [[
		{ recipientUserId: 's1', activityId: 'ACT-1', eventId: 'evt-1', type: 'activity.announcement', message: 'Room updated' },
		{ recipientUserId: 's2', activityId: 'ACT-1', eventId: 'evt-1', type: 'activity.announcement', message: 'Room updated' },
	]]);

	followers = [];
	let called = false;
	await service.publishFollowerUpdate(
		{ kind: 'activity.changed', activityId: 'ACT-1', eventId: 'evt-2', type: 'activity.changed', message: 'Changed' },
		{ publish: async () => { called = true; } },
	);
	assert.equal(called, false);

	followers = ['s1'];
	await assert.rejects(
		service.publishFollowerUpdate(
			{ kind: 'activity.deadline', activityId: 'ACT-1', eventId: 'evt-3', type: 'activity.deadline', message: 'Soon' },
			{ publish: async () => { throw new Error('queue unavailable'); } },
		),
		/queue unavailable/,
	);
});
