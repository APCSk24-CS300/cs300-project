// One audit row of an activity as the history shows it (spec 007 FR-057, D-100).
import type { HistoryChange, HistoryEntry } from '../types/ManagerActivity.ts';

export interface HistoryRow {
	entryId: string,
	occurredAt: string,
	action: string,
	reason: string,
	actorName: string | null,
	before: Record<string, unknown> | null,
	after: Record<string, unknown> | null
}

/** Keys of the stored values that describe the row itself, not a changed field. Ids are not shown. */
const NOT_FIELDS = new Set(['actorScope', 'actorOrganizationId', 'actorOrganizationName', 'owningOrganizationId', 'owningOrganizationName', 'activityId', 'attachmentId']);

const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** `office-override` is the value written before D-099. */
function scopeOf(v: unknown): HistoryEntry['actorScope'] {
	if (v === 'faculty') return 'faculty';
	return v === 'office' || v === 'office-override' ? 'office' : null;
}

export function toHistoryEntry(row: HistoryRow): HistoryEntry {
	const before = row.before ?? {};
	const after = row.after ?? {};
	// the marker is in the after values; rows written before D-099 kept it with the before values of a deletion
	const marker = (key: string): unknown => after[key] ?? before[key];
	const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => !NOT_FIELDS.has(k));
	const changes: HistoryChange[] = fields.map(field => ({ field, before: before[field] ?? null, after: after[field] ?? null }));
	return {
		entryId: row.entryId, occurredAt: row.occurredAt, action: row.action, reason: row.reason, actorName: row.actorName,
		actorOrganizationName: text(marker('actorOrganizationName')), owningOrganizationName: text(marker('owningOrganizationName')),
		actorScope: scopeOf(marker('actorScope')),
		changes: changes.filter(c => c.before !== null || c.after !== null)
	};
}
