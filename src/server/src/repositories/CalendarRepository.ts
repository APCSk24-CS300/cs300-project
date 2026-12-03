import type { Pool } from 'pg';
import type { CalendarEntryStatus, CalendarEntryType, CalendarSourceEntry, CalendarStore } from '../types/Calendar.ts';

type RegistrationStatus = 'confirmed' | 'waitlisted';

interface CalendarRow {
	id: string;
	activity_id: string;
	activity_title: string;
	status: RegistrationStatus;
	entry_type: CalendarEntryType;
	starts_at: Date;
	ends_at: Date;
	location: string | null;
	access_mode: CalendarSourceEntry['accessMode'];
	access_link: string | null;
}

interface FollowedCalendarRow extends Omit<CalendarRow, 'status' | 'entry_type'> {
	status: 'Followed';
	entry_type: 'ParticipationWindow';
}

const REGISTRATION_SELECT = `
	SELECT 'registration:' || r.registration_id::text || ':schedule:' || s.schedule_id::text AS id,
	       a.activity_id, a.title AS activity_title, r.status, 'SelectedSession' AS entry_type,
	       s.starts_at, s.ends_at, s.location, s.access_mode, s.access_link
	FROM "Registration" r
	JOIN "Activity" a ON a.activity_id = r.activity_id
	JOIN "ActivitySchedule" s ON s.activity_id = r.activity_id
	WHERE r.user_id = $1
	  AND r.status = ANY($2::text[])
	  AND a.status IN ('published', 'ongoing', 'completed')
	  AND (r.status <> 'confirmed' OR NOT EXISTS (
	      SELECT 1 FROM "RegistrationParticipationWindow" pw
	      WHERE pw.registration_id = r.registration_id))
	  AND (
	      EXISTS (SELECT 1 FROM "RegistrationSession" rs
	              WHERE rs.registration_id = r.registration_id AND rs.schedule_id = s.schedule_id)
	      OR NOT EXISTS (SELECT 1 FROM "RegistrationSession" rs WHERE rs.registration_id = r.registration_id)
	  )
	ORDER BY s.starts_at, a.activity_id, r.registration_id, s.schedule_id`;

const FOLLOWED_SELECT = `
	SELECT 'follow:' || f.user_id || ':activity:' || a.activity_id || ':schedule:' || s.schedule_id::text AS id,
	       a.activity_id, a.title AS activity_title, 'Followed' AS status, 'ParticipationWindow' AS entry_type,
	       s.starts_at, s.ends_at, s.location, s.access_mode, s.access_link
	FROM "ActivityFollow" f
	JOIN "Activity" a ON a.activity_id = f.activity_id
	JOIN "ActivitySchedule" s ON s.activity_id = a.activity_id
	WHERE f.user_id = $1
	  AND a.status IN ('published', 'ongoing', 'completed')
	ORDER BY s.starts_at, a.activity_id, s.schedule_id`;

const PARTICIPATION_WINDOW_SELECT = `
	SELECT 'registration:' || r.registration_id::text || ':window:' || pw.participation_window_id::text AS id,
	       a.activity_id, a.title AS activity_title, 'confirmed' AS status, 'ParticipationWindow' AS entry_type,
	       pw.starts_at, pw.ends_at, pw.location, pw.access_mode, pw.access_link
	FROM "RegistrationParticipationWindow" pw
	JOIN "Registration" r ON r.registration_id = pw.registration_id
	JOIN "Activity" a ON a.activity_id = r.activity_id
	WHERE r.user_id = $1
	  AND r.status = 'confirmed'
	  AND a.status IN ('published', 'ongoing', 'completed')
	ORDER BY pw.starts_at, a.activity_id, r.registration_id, pw.participation_window_id`;

function mapCalendarRow(row: CalendarRow): CalendarSourceEntry {
	const status: CalendarEntryStatus = row.status === 'confirmed' ? 'Confirmed' : 'Waitlisted';
	return {
		id: row.id,
		activityId: row.activity_id,
		activityTitle: row.activity_title,
		status,
		entryType: row.entry_type,
		startsAt: row.starts_at.toISOString(),
		endsAt: row.ends_at.toISOString(),
		location: row.location,
		accessMode: row.access_mode,
		accessLink: row.access_link
	};
}

function mapFollowedRow(row: FollowedCalendarRow): CalendarSourceEntry {
	return {
		id: row.id,
		activityId: row.activity_id,
		activityTitle: row.activity_title,
		status: row.status,
		entryType: row.entry_type,
		startsAt: row.starts_at.toISOString(),
		endsAt: row.ends_at.toISOString(),
		location: row.location,
		accessMode: row.access_mode,
		accessLink: row.access_link
	};
}

/** Reads only the authenticated student's current registration and followed schedules. */
export class CalendarRepository implements CalendarStore {
	private readonly pool: Pool;

	constructor(pool: Pool) {
		this.pool = pool;
	}

	async listForStudent(userId: string): Promise<CalendarSourceEntry[]> {
		const [registrations, followed, windows] = await Promise.all([
			this.pool.query<CalendarRow>(REGISTRATION_SELECT, [userId, ['confirmed', 'waitlisted']]),
			this.pool.query<FollowedCalendarRow>(FOLLOWED_SELECT, [userId]),
			this.pool.query<CalendarRow>(PARTICIPATION_WINDOW_SELECT, [userId])
		]);

		return [
			...registrations.rows.map(mapCalendarRow),
			...followed.rows.map(mapFollowedRow),
			...windows.rows.map(mapCalendarRow)
		].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));
	}

	async listConfirmedForExport(userId: string): Promise<CalendarSourceEntry[]> {
		const [registrations, windows] = await Promise.all([
			this.pool.query<CalendarRow>(REGISTRATION_SELECT, [userId, ['confirmed']]),
			this.pool.query<CalendarRow>(PARTICIPATION_WINDOW_SELECT, [userId])
		]);
		return [
			...registrations.rows.map(mapCalendarRow),
			...windows.rows.map(mapCalendarRow)
		].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));
	}
}
