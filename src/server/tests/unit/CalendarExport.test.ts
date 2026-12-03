import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalendarRepository } from '../../src/repositories/CalendarRepository.ts';
import { CalendarExportService } from '../../src/services/CalendarExportService.ts';
import type { CalendarSourceEntry } from '../../src/types/Calendar.ts';

const confirmedSession: CalendarSourceEntry = {
	id: 'registration-1-session-1',
	activityId: 'activity-1',
	activityTitle: 'Campus Volunteer, Orientation',
	status: 'Confirmed',
	entryType: 'SelectedSession',
	startsAt: '2026-12-10T10:00:00+07:00',
	endsAt: '2026-12-10T11:30:00+07:00',
	location: 'Science Building, Room 12',
	accessMode: 'offline',
	accessLink: null
};

const confirmedWindow: CalendarSourceEntry = {
	id: 'follow-2-window-1',
	activityId: 'activity-2',
	activityTitle: 'Remote Mentoring',
	status: 'Confirmed',
	entryType: 'ParticipationWindow',
	startsAt: '2026-12-15T10:00:00+07:00',
	endsAt: '2026-12-17T12:00:00+07:00',
	location: null,
	accessMode: 'online',
	accessLink: 'https://meet.example.edu/mentoring'
};

function entryWithStatus(status: CalendarSourceEntry['status'], id: string): CalendarSourceEntry {
	return { ...confirmedSession, id, status };
}

function parseCalendar(text: string): string[] {
	assert.ok(text.endsWith('\r\n'));
	assert.doesNotMatch(text.replace(/\r\n/g, ''), /[\r\n]/);
	const physicalLines = text.slice(0, -2).split('\r\n');
	for (const line of physicalLines) {
		assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `folded content line exceeds 75 octets: ${line}`);
	}

	const logicalLines: string[] = [];
	for (const line of physicalLines) {
		if (/^[ \t]/.test(line)) {
			assert.ok(logicalLines.length > 0, 'a continuation line must follow a content line');
			logicalLines[logicalLines.length - 1] += line.slice(1);
		} else {
			logicalLines.push(line);
		}
	}

	assert.equal(logicalLines[0], 'BEGIN:VCALENDAR');
	assert.ok(logicalLines.includes('VERSION:2.0'));
	assert.equal(logicalLines[logicalLines.length - 1], 'END:VCALENDAR');
	assert.equal(logicalLines.filter((line) => line === 'BEGIN:VEVENT').length, logicalLines.filter((line) => line === 'END:VEVENT').length);
	for (const line of logicalLines) {
		if (!line.startsWith('BEGIN:') && !line.startsWith('END:')) {
			assert.match(line, /^[A-Z0-9-]+:/, `invalid content line: ${line}`);
		}
	}
	return logicalLines;
}

test('calendar export creates separate VEVENTs for Confirmed sessions and participation windows only', () => {
	const sources = [
		confirmedSession,
		confirmedWindow,
		entryWithStatus('Waitlisted', 'waitlisted-session'),
		entryWithStatus('Followed', 'followed-session')
	];
	const sourceSnapshot = sources.map((item) => ({ ...item }));
	const file = new CalendarExportService().generate(sources);
	const text = file.buffer.toString('utf8');

	assert.equal(file.contentType, 'text/calendar; charset=utf-8');
	assert.equal(file.fileName, 'myHCMUS-calendar.ics');
	assert.equal((text.match(/BEGIN:VEVENT/g) ?? []).length, 2);
	assert.equal((text.match(/END:VEVENT/g) ?? []).length, 2);
	assert.match(text, /SUMMARY:Campus Volunteer\\, Orientation/);
	assert.match(text, /LOCATION:Science Building\\, Room 12/);
	assert.match(text, /LOCATION:https:\/\/meet\.example\.edu\/mentoring/);
	assert.doesNotMatch(text, /waitlisted-session|followed-session/);
	assert.deepEqual(sources, sourceSnapshot, 'export generation must not mutate source records');
});

test('calendar export escapes RFC 5545 text values and parses as a complete calendar', () => {
	const entry: CalendarSourceEntry = {
		...confirmedSession,
		activityTitle: 'Campus, Team; A\\B\nSecond line',
		location: 'Room, 12; Wing\\West'
	};
	const text = new CalendarExportService().generate([entry]).buffer.toString('utf8');
	const logicalLines = parseCalendar(text);

	assert.ok(logicalLines.includes('SUMMARY:Campus\\, Team\\; A\\\\B\\nSecond line'));
	assert.ok(logicalLines.includes('LOCATION:Room\\, 12\\; Wing\\\\West'));
	assert.equal(logicalLines.filter((line) => line.startsWith('UID:')).length, 1);
	assert.equal(logicalLines.filter((line) => line.startsWith('DTSTART:')).length, 1);
	assert.equal(logicalLines.filter((line) => line.startsWith('DTEND:')).length, 1);
});

test('calendar export folds long UTF-8 lines at 75 octets without splitting code points', () => {
	const title = '活動'.repeat(45);
	const text = new CalendarExportService().generate([{
		...confirmedSession,
		activityTitle: title
	}]).buffer.toString('utf8');
	const decoded = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(text, 'utf8'));
	const physicalLines = decoded.slice(0, -2).split('\r\n');
	const logicalLines = parseCalendar(decoded);

	assert.ok(physicalLines.some((line) => line.startsWith(' ')), 'long content lines must be folded');
	assert.equal(logicalLines.find((line) => line.startsWith('SUMMARY:')), `SUMMARY:${title}`);
});

test('calendar export serializes schedule instants as UTC and retains complete multi-date ranges', () => {
	const text = new CalendarExportService().generate([confirmedSession, confirmedWindow]).buffer.toString('utf8');

	assert.match(text, /DTSTART:20261210T030000Z/);
	assert.match(text, /DTEND:20261210T043000Z/);
	assert.match(text, /DTSTART:20261215T030000Z/);
	assert.match(text, /DTEND:20261217T050000Z/);
	assert.match(text, /DTSTAMP:\d{8}T\d{6}Z/);
});

test('calendar export returns a valid empty calendar without VEVENTs', () => {
	const text = new CalendarExportService().generate([]).buffer.toString('utf8');

	assert.match(text, /^BEGIN:VCALENDAR\r\n/);
	assert.match(text, /VERSION:2\.0/);
	assert.doesNotMatch(text, /BEGIN:VEVENT/);
	assert.match(text, /END:VCALENDAR\r\n$/);
});

test('export source restricts registrations to Confirmed and excludes unavailable activities and missing schedules', async () => {
	const calls: { sql: string, params?: unknown[] }[] = [];
	const pool = {
		async query(sql: string, params?: unknown[]) {
			calls.push({ sql, params });
			return { rows: [] };
		}
	} as any;

	assert.deepEqual(await new CalendarRepository(pool).listConfirmedForExport('student-1'), []);
	assert.deepEqual(calls[0]?.params, ['student-1', ['confirmed']]);
	assert.match(calls[0]!.sql, /r\.status = ANY\(\$2::text\[\]\)/);
	assert.match(calls[0]!.sql, /a\.status IN \('published', 'ongoing', 'completed'\)/);
	assert.match(calls[0]!.sql, /JOIN "ActivitySchedule" s ON s\.activity_id = r\.activity_id/);
});
