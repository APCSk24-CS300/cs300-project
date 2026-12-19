import { computeCancellationDeadline } from '../helper/activityRules.ts';
import type { ActivityDraft, ManagerImportRow, ManagerImportSession, ManagerImportStore } from '../types/ManagerActivity.ts';
import { ACTIVITY_COLUMNS, REQUIRED_COLUMNS, validateActivityRows } from './import/validators/activities.ts';
import { parseUpload, type ParseLimits } from './import/parsers.ts';
import { toCsv } from './export/csvWriter.ts';

export interface ImportOptions {
	limits: ParseLimits,
	ttlMinutes: number,
	now?: () => number
}

export type ValidateOutcome = { kind: 'ok', session: ManagerImportSession } | { kind: 'unsupported', message: string };
export type ConfirmResult = Awaited<ReturnType<ManagerImportStore['confirm']>>;

const EXAMPLE_ROW = ['Open Day', '1', '1', 'neither', '20261', '', '20261', '2026-12-01 08:00', '2026-12-10 08:00', '30', 'false', '2026-12-15 09:00', '2026-12-15 12:00', 'offline', 'Hall A', '', 'Campus open day', '2024;2025', '', ''];

/** The downloadable column template (UC-18 A11): the header row and one example row, as CSV with a byte order mark. */
export function activitiesTemplate(): Buffer {
	return toCsv([...ACTIVITY_COLUMNS], [EXAMPLE_ROW]);
}

/**
 * Manager activity import (UC-18 A11, D-012, D-013, D-014, D-015): upload and validate, review, confirm. A thin adapter over the shared
 * file parsers and the row validator; sessions are the manager's own and nothing here touches the administration import code. Nothing is
 * created until confirm, and confirm creates every still-valid row as a draft in one transaction. Imports never publish.
 */
export class ManagerImportService {
	private readonly store: ManagerImportStore;
	private readonly options: ImportOptions;

	constructor(store: ManagerImportStore, options: ImportOptions) {
		this.store = store;
		this.options = options;
	}

	async validate(fileName: string, buffer: Buffer, managerId: string): Promise<ValidateOutcome> {
		const parsed = await parseUpload(fileName, buffer, this.options.limits);
		if (parsed.kind === 'unsupported') return parsed;
		const missing = REQUIRED_COLUMNS.filter(h => !parsed.headers.includes(h));
		if (missing.length > 0) return { kind: 'unsupported', message: `The file needs these columns: ${REQUIRED_COLUMNS.join(', ')}. Download the template for the full list.` };
		const lookups = await this.store.lookups(managerId);
		const rows = validateActivityRows(parsed.records, lookups);
		const now = (this.options.now ?? Date.now)();
		const session = await this.store.create({ fileName, rows, createdByUserId: managerId, expiresAt: new Date(now + this.options.ttlMinutes * 60_000) });
		return { kind: 'ok', session };
	}

	get(id: string, managerId: string): Promise<ManagerImportSession | null> {
		return this.store.get(id, managerId);
	}

	cancel(id: string, managerId: string) {
		return this.store.cancel(id, managerId);
	}

	/**
	 * Creates the valid rows. Each row is checked once more against today's data (membership, category, semesters): a row that no longer
	 * applies is skipped and counted, never created. A repeated confirm creates nothing (the store answers `already_confirmed`).
	 */
	async confirm(id: string, managerId: string): Promise<ConfirmResult> {
		const session = await this.store.get(id, managerId);
		if (!session) return { kind: 'not_found' };
		if (session.status === 'confirmed') return { kind: 'already_confirmed' };
		const lookups = await this.store.lookups(managerId);
		const drafts: { rowNumber: number, draft: ActivityDraft, deadline: string | null }[] = [];
		for (const row of session.rows as ManagerImportRow[]) {
			if (row.status !== 'valid') continue;
			const { cancellationDeadline: _ignored, ...draft } = row.proposedValues as ActivityDraft & { cancellationDeadline?: string | null };
			const stillOk = lookups.memberOrganizationIds.includes(String(draft.organizationId))
				&& (!draft.categoryId || lookups.categoryIds.includes(draft.categoryId))
				&& [draft.semesterId, draft.secondSemesterId, draft.scoringSemesterId].every(s => !s || lookups.semesters.some(x => x.id === s));
			if (stillOk) drafts.push({ rowNumber: row.rowNumber, draft, deadline: computeCancellationDeadline(draft.sessions ?? []) });
		}
		return this.store.confirm(id, managerId, drafts);
	}
}
