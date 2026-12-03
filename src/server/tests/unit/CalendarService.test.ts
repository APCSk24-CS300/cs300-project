import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalendarService } from '../../src/services/CalendarService.ts';
import type { CalendarSourceEntry, CalendarStore } from '../../src/types/Calendar.ts';

const source: CalendarSourceEntry = {
	id: 'follow-1-session-1',
	activityId: 'activity-1',
	activityTitle: 'Campus Volunteer Day',
	status: 'Followed',
	entryType: 'ParticipationWindow',
	startsAt: '2026-12-10T10:00:00+07:00',
	endsAt: '2026-12-12T12:00:00+07:00',
	location: 'Science Building',
	accessMode: 'hybrid',
	accessLink: 'https://meet.example.edu/calendar-test'
};

test('calendar service maps entry contract fields and preserves the schedule instants', async () => {
	const readUsers: string[] = [];
	const store: CalendarStore = {
		async listForStudent(userId) {
			readUsers.push(userId);
			return [source];
		},
		async listConfirmedForExport() {
			return [];
		}
	};

	const result = await new CalendarService(store).getCalendar('student-1');

	assert.deepEqual(readUsers, ['student-1']);
	assert.equal(result.timezone, 'Asia/Ho_Chi_Minh');
	assert.deepEqual(result.entries, [{
		id: 'follow-1-session-1',
		activityId: 'activity-1',
		activityTitle: 'Campus Volunteer Day',
		status: 'Followed',
		entryType: 'ParticipationWindow',
		startsAt: '2026-12-10T03:00:00.000Z',
		endsAt: '2026-12-12T05:00:00.000Z',
		location: 'Science Building',
		accessMode: 'hybrid',
		accessLink: 'https://meet.example.edu/calendar-test',
		conflict: false
	}]);
});

test('calendar service propagates source failures instead of returning an empty calendar', async () => {
	const store: CalendarStore = {
		async listForStudent() {
			throw new Error('calendar store unavailable');
		},
		async listConfirmedForExport() {
			return [];
		}
	};

	await assert.rejects(new CalendarService(store).getCalendar('student-1'), /calendar store unavailable/);
});
