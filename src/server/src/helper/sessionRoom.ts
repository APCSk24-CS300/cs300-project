import { localizedName } from './localizedName.ts';
import type { NameLocale } from './localizedName.ts';
import type { SessionRoom } from '../types/ReferenceData.ts';

/**
 * Joins and columns that read the room of an <code>"ActivitySchedule"</code> row aliased <code>s</code> (specs/011).
 * Use both in one query: <code>SELECT …, ${SESSION_ROOM_COLUMNS} FROM "ActivitySchedule" s ${SESSION_ROOM_JOINS}</code>.
 */
export const SESSION_ROOM_JOINS = `LEFT JOIN "Room" srm ON srm.room_id = s.room_id
	LEFT JOIN "Building" sbd ON sbd.building_id = srm.building_id
	LEFT JOIN "Campus" scp ON scp.campus_id = sbd.campus_id`;
export const SESSION_ROOM_COLUMNS = `s.room_id::text AS room_id, srm.code AS room_code, srm.name_vi AS room_name_vi, srm.name_en AS room_name_en,
	srm.is_active AS room_active, sbd.building_id::text AS building_id, sbd.code AS building_code, sbd.name_vi AS building_name_vi,
	sbd.name_en AS building_name_en, scp.campus_id::text AS campus_id, scp.code AS campus_code, scp.name_vi AS campus_name_vi,
	scp.name_en AS campus_name_en, scp.map_url AS campus_map_url`;

export interface SessionRoomRow {
	room_id: string | null, room_code: string | null, room_name_vi: string | null, room_name_en: string | null, room_active: boolean | null,
	building_id: string | null, building_code: string | null, building_name_vi: string | null, building_name_en: string | null,
	campus_id: string | null, campus_code: string | null, campus_name_vi: string | null, campus_name_en: string | null, campus_map_url: string | null
}

/** The contract <code>SessionRoom</code> of a row read with the columns above, or null when the session has no room. */
export function sessionRoom(row: SessionRoomRow, locale: NameLocale): SessionRoom | null {
	if (!row.room_id || !row.building_id || !row.campus_id) return null;
	return {
		roomId: row.room_id, code: row.room_code!, name: localizedName({ vi: row.room_name_vi, en: row.room_name_en }, locale, row.room_code),
		buildingId: row.building_id, buildingCode: row.building_code!, buildingName: localizedName({ vi: row.building_name_vi, en: row.building_name_en }, locale, row.building_code),
		campusId: row.campus_id, campusCode: row.campus_code!, campusName: localizedName({ vi: row.campus_name_vi, en: row.campus_name_en }, locale, row.campus_code),
		mapUrl: row.campus_map_url, isActive: row.room_active !== false
	};
}

/**
 * The label written to <code>"ActivitySchedule".location</code> for a room (room · building · campus, in Vietnamese,
 * the primary language of the data), so the ICS export, the calendar and the AI tools keep a readable place.
 * @example <caption>Usage</caption>
 * composeRoomLabel({ room: 'Phòng A01', building: 'Tòa nhà A', campus: 'Cơ sở Nguyễn Văn Cừ' }); // 'Phòng A01 · Tòa nhà A · Cơ sở Nguyễn Văn Cừ'
 */
export function composeRoomLabel(parts: { room: string, building: string, campus: string }): string {
	return [parts.room, parts.building, parts.campus].map(p => p.trim()).filter(Boolean).join(' · ');
}
