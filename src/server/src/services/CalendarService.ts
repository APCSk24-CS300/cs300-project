import type { CalendarEntry, CalendarSourceEntry, CalendarStore, CalendarView } from '../types/Calendar.ts';

const CALENDAR_TIMEZONE = 'Asia/Ho_Chi_Minh';

function mapCalendarEntry(source: CalendarSourceEntry): CalendarEntry {
	return {
		id: source.id,
		activityId: source.activityId,
		activityTitle: source.activityTitle,
		status: source.status,
		entryType: source.entryType,
		startsAt: new Date(source.startsAt).toISOString(),
		endsAt: new Date(source.endsAt).toISOString(),
		location: source.location,
		accessMode: source.accessMode,
		accessLink: source.accessLink,
		conflict: false
	};
}

/** Builds the read-only calendar view from the current, owner-scoped schedule sources. */
export class CalendarService {
	private readonly store: CalendarStore;

	constructor(store: CalendarStore) {
		this.store = store;
	}

	async getCalendar(userId: string): Promise<CalendarView> {
		const sources = await this.store.listForStudent(userId);
		return { timezone: CALENDAR_TIMEZONE, entries: sources.map(mapCalendarEntry) };
	}
}
