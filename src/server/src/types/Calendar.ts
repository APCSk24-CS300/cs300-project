export type CalendarEntryStatus = 'Confirmed' | 'Waitlisted' | 'Followed';
export type CalendarEntryType = 'SelectedSession' | 'ParticipationWindow';
export type CalendarAccessMode = 'online' | 'offline' | 'hybrid';

export interface CalendarEntry {
	id: string,
	activityId: string,
	activityTitle: string,
	status: CalendarEntryStatus,
	entryType: CalendarEntryType,
	startsAt: string,
	endsAt: string,
	location: string | null,
	accessMode: CalendarAccessMode | null,
	accessLink: string | null,
	conflict: boolean
}

export interface CalendarView {
	timezone: string,
	entries: CalendarEntry[]
}

export interface CalendarExportFile {
	buffer: Buffer,
	contentType: 'text/calendar; charset=utf-8',
	fileName: 'myHCMUS-calendar.ics'
}

export type CalendarSourceEntry = Omit<CalendarEntry, 'conflict'>;

export interface CalendarStore {
	/** Reads current registrations, follows and schedules for the authenticated subject's student. */
	listForStudent(userId: string): Promise<CalendarSourceEntry[]>,
	/** Reads the same current schedule sources, restricted to Confirmed export-eligible entries. */
	listConfirmedForExport(userId: string): Promise<CalendarSourceEntry[]>
}
