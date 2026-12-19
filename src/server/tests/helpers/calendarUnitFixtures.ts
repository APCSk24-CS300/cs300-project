import type { CalendarEntryStatus, CalendarEntryType, CalendarSourceEntry } from '../../src/types/Calendar.ts';

export type CalendarFixtureStatus = CalendarEntryStatus | 'Cancelled';

export interface CalendarUnitFixture extends Omit<CalendarSourceEntry, 'status'> {
	ownerUserId: string,
	source: 'registration' | 'follow',
	status: CalendarFixtureStatus,
	scheduleAvailable: boolean
}

const common = {
	activityTitle: 'Calendar Unit Fixture',
	location: 'Room 101',
	accessMode: 'offline' as const,
	accessLink: null,
	entryType: 'SelectedSession' as CalendarEntryType,
	ownerUserId: 'student-1',
	scheduleAvailable: true
};

export const calendarUnitFixtures = {
	confirmed: {
		...common,
		id: 'confirmed-session',
		activityId: 'activity-confirmed',
		source: 'registration',
		status: 'Confirmed',
		startsAt: '2026-12-10T03:00:00.000Z',
		endsAt: '2026-12-10T04:00:00.000Z'
	},
	waitlisted: {
		...common,
		id: 'waitlisted-session',
		activityId: 'activity-waitlisted',
		source: 'registration',
		status: 'Waitlisted',
		startsAt: '2026-12-11T03:00:00.000Z',
		endsAt: '2026-12-11T04:00:00.000Z'
	},
	followed: {
		...common,
		id: 'followed-session',
		activityId: 'activity-followed',
		source: 'follow',
		status: 'Followed',
		startsAt: '2026-12-12T03:00:00.000Z',
		endsAt: '2026-12-12T04:00:00.000Z'
	},
	cancelled: {
		...common,
		id: 'cancelled-registration',
		activityId: 'activity-cancelled',
		source: 'registration',
		status: 'Cancelled',
		startsAt: '2026-12-13T03:00:00.000Z',
		endsAt: '2026-12-13T04:00:00.000Z'
	},
	unavailable: {
		...common,
		id: 'unavailable-follow',
		activityId: 'activity-unavailable',
		source: 'follow',
		status: 'Followed',
		scheduleAvailable: false,
		startsAt: '2026-12-14T03:00:00.000Z',
		endsAt: '2026-12-14T04:00:00.000Z'
	},
	multiDate: {
		...common,
		id: 'multi-date-window',
		activityId: 'activity-multi-date',
		source: 'registration',
		status: 'Confirmed',
		entryType: 'ParticipationWindow',
		startsAt: '2026-12-10T03:00:00.000Z',
		endsAt: '2026-12-12T05:00:00.000Z'
	}
} satisfies Record<string, CalendarUnitFixture>;
