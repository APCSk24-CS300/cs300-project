import type { CalendarExportFile, CalendarView } from '../../src/types/Calendar.ts';

export const CALENDAR_ICS_FIXTURE = [
	'BEGIN:VCALENDAR',
	'VERSION:2.0',
	'PRODID:-//myHCMUS//Calendar//EN',
	'BEGIN:VEVENT',
	'UID:registration-1-session-1@myhcmus',
	'DTSTAMP:20261203T000000Z',
	'DTSTART:20261210T030000Z',
	'DTEND:20261210T043000Z',
	'SUMMARY:Student Volunteer Orientation',
	'LOCATION:Room 101',
	'END:VEVENT',
	'END:VCALENDAR'
].join('\r\n') + '\r\n';

export const EMPTY_CALENDAR_ICS_FIXTURE = [
	'BEGIN:VCALENDAR',
	'VERSION:2.0',
	'PRODID:-//myHCMUS//Calendar//EN',
	'END:VCALENDAR'
].join('\r\n') + '\r\n';

export const calendarViewFixture: CalendarView = {
	timezone: 'Asia/Ho_Chi_Minh',
	entries: [{
		id: 'registration-1-session-1',
		activityId: 'activity-1',
		activityTitle: 'Student Volunteer Orientation',
		status: 'Confirmed',
		entryType: 'SelectedSession',
		startsAt: '2026-12-10T03:00:00.000Z',
		endsAt: '2026-12-10T04:30:00.000Z',
		location: 'Room 101',
		accessMode: 'offline',
		accessLink: null,
		conflict: false
	}]
};

export function calendarJsonResponseFixture(data: CalendarView = calendarViewFixture) {
	return { success: true as const, data };
}

export function calendarExportFileFixture(ics = CALENDAR_ICS_FIXTURE): CalendarExportFile {
	return {
		buffer: Buffer.from(ics, 'utf8'),
		contentType: 'text/calendar; charset=utf-8',
		fileName: 'myHCMUS-calendar.ics'
	};
}

export const CALENDAR_EXPORT_HEADERS = {
	'Content-Disposition': 'attachment; filename="myHCMUS-calendar.ics"',
	'Cache-Control': 'no-store',
	'X-Content-Type-Options': 'nosniff'
} as const;
