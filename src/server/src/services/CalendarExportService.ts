import type { CalendarSourceEntry, CalendarExportFile } from '../types/Calendar.ts';

function escapeText(value: string): string {
	return value
		.replace(/\\/g, '\\\\')
		.replace(/\r\n|\r|\n/g, '\\n')
		.replace(/;/g, '\\;')
		.replace(/,/g, '\\,');
}

function utcTimestamp(value: string | Date): string {
	const date = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(date.getTime())) throw new RangeError('Calendar event contains an invalid date');
	return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function foldLine(line: string): string {
	const folded: string[] = [];
	let current = '';
	let bytes = 0;

	for (const character of line) {
		const characterBytes = Buffer.byteLength(character, 'utf8');
		if (bytes + characterBytes > 75) {
			folded.push(current);
			current = ` ${character}`;
			bytes = 1 + characterBytes;
		} else {
			current += character;
			bytes += characterBytes;
		}
	}

	folded.push(current);
	return folded.join('\r\n');
}

function eventLocation(entry: CalendarSourceEntry): string | null {
	if (entry.accessMode === 'online' && entry.accessLink) return entry.accessLink;
	return entry.location ?? entry.accessLink;
}

function eventLines(entry: CalendarSourceEntry, dtstamp: string): string[] {
	const lines = [
		'BEGIN:VEVENT',
		`UID:${encodeURIComponent(entry.id)}@myhcmus`,
		`DTSTAMP:${dtstamp}`,
		`DTSTART:${utcTimestamp(entry.startsAt)}`,
		`DTEND:${utcTimestamp(entry.endsAt)}`,
		`SUMMARY:${escapeText(entry.activityTitle)}`
	];
	const location = eventLocation(entry);
	if (location) lines.push(`LOCATION:${escapeText(location)}`);
	if (entry.accessLink && entry.accessMode !== 'online') {
		lines.push(`DESCRIPTION:${escapeText(`Access: ${entry.accessLink}`)}`);
	}
	lines.push('END:VEVENT');
	return lines;
}

/** Generates an RFC 5545 iCalendar file from the current Confirmed schedule entries. */
export class CalendarExportService {
	generate(entries: CalendarSourceEntry[]): CalendarExportFile {
		const dtstamp = utcTimestamp(new Date());
		const lines = [
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//myHCMUS//Calendar Management//EN',
			'CALSCALE:GREGORIAN',
			...entries
				.filter((entry) => entry.status === 'Confirmed')
				.flatMap((entry) => eventLines(entry, dtstamp)),
			'END:VCALENDAR'
		];
		const body = `${lines.map(foldLine).join('\r\n')}\r\n`;
		return {
			buffer: Buffer.from(body, 'utf8'),
			contentType: 'text/calendar; charset=utf-8',
			fileName: 'myHCMUS-calendar.ics'
		};
	}
}
