// Two-step CSV/XLSX import for the administrator area (UC-29, UC-30), shaped like openapi.yaml ImportSession.
import type { ChangeContext, CreateUserInput, RoleCode } from './AdminUser.ts';
import type { PreparedCategoryRow, PreparedCriterionRow } from './AdminConfig.ts';

export type ImportResource = 'users' | 'user-role' | 'score-criteria' | 'activity-categories';
export const IMPORT_RESOURCES: readonly ImportResource[] = ['users', 'user-role', 'score-criteria', 'activity-categories'];

/** Permission that authorizes an import, by resource (research R4). */
export const IMPORT_PERMISSION: Record<ImportResource, string> = {
	users: 'users.manage',
	'user-role': 'users.manage',
	'score-criteria': 'criteria.manage',
	'activity-categories': 'criteria.manage'
};

export interface ImportRowError {
	field: string,
	code: string,
	message: string
}

/** openapi.yaml `ImportRowResult`. */
export interface ImportRow {
	rowNumber: number,
	status: 'valid' | 'invalid',
	action: 'create' | 'update' | 'none' | null,
	errors: ImportRowError[],
	proposedValues: Record<string, unknown>
}

export interface ImportImpact {
	affectedSemesters: string[],
	affectedRecords: number
}

export interface ImportCredential {
	rowNumber: number,
	userId: string,
	email: string,
	temporaryPassword: string
}

export interface ImportResult {
	created: number,
	updated: number,
	skipped: number,
	/** Present only in the confirm response that created the accounts, and never stored. */
	credentials?: ImportCredential[]
}

/** openapi.yaml `ImportSession`. */
export interface ImportSession {
	id: string,
	resource: ImportResource,
	status: 'validated' | 'confirmed' | 'cancelled' | 'expired',
	fileName: string,
	totalRows: number,
	validRows: number,
	invalidRows: number,
	rows: ImportRow[],
	result: ImportResult | null,
	impact: ImportImpact,
	createdAt: string,
	expiresAt: string
}

export interface NewImportSession {
	resource: ImportResource,
	fileName: string,
	rows: ImportRow[],
	impact: ImportImpact,
	createdByUserId: string,
	expiresAt: Date
}

/** What a confirm applies, prepared by the service (passwords already hashed). One transaction, all or nothing. */
export type PreparedImport =
	| { kind: 'users', creates: { rowNumber: number, input: CreateUserInput }[] }
	| { kind: 'user-role', changes: { rowNumber: number, userId: string, role: RoleCode }[] }
	| { kind: 'activity-categories', rows: PreparedCategoryRow[] }
	| { kind: 'score-criteria', rows: PreparedCriterionRow[] };

export type ConfirmOutcome =
	/** <code>applied</code> is false when the session was already confirmed and its stored result is returned again. */
	| { kind: 'ok', session: ImportSession, applied: boolean }
	| { kind: 'not_found' }
	| { kind: 'cancelled' }
	| { kind: 'expired' }
	| { kind: 'changed', rowNumbers: number[] };

export type CancelOutcome = { kind: 'ok' } | { kind: 'not_found' } | { kind: 'confirmed' };

export interface AdminImportStore {
	create(input: NewImportSession): Promise<ImportSession>,
	/** The session with its current state (<code>expired</code> is derived from <code>expiresAt</code>), plus who made it. */
	get(id: string): Promise<(ImportSession & { createdByUserId: string }) | null>,
	cancel(id: string): Promise<CancelOutcome>,
	/**
	 * Locks the session, returns the stored result when it is already confirmed (idempotent), refuses a cancelled or
	 * expired one, applies the prepared rows in one transaction with one audit entry per row, and stores the result.
	 * A row that no longer applies (the data changed since validation) rolls everything back and returns <code>changed</code>.
	 */
	confirm(id: string, prepared: PreparedImport, ctx: ChangeContext): Promise<ConfirmOutcome>
}
