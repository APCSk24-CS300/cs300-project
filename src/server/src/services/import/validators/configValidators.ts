import type { ImportRow, ImportRowError } from '../../../types/AdminImport.ts';
import type { ConfigImportLookups } from '../../../types/AdminConfig.ts';
import type { ParsedRecord } from '../parsers.ts';
import { policyRangeErrors } from '../../AdminConfigService.ts';

const err = (field: string, code: string, message: string): ImportRowError => ({ field, code, message });
const CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/;

function row(rowNumber: number, errors: ImportRowError[], action: ImportRow['action'], proposed: Record<string, unknown>): ImportRow {
	return { rowNumber, status: errors.length === 0 ? 'valid' : 'invalid', action: errors.length === 0 ? action : null, errors, proposedValues: proposed };
}

const FIELD_NAME: Record<string, string> = { semesterid: 'semesterId', activationat: 'activationAt', weight: 'weight', minpoints: 'minPoints', maxpoints: 'maxPoints', semestercap: 'semesterCap' };

const truthy = (v: string) => ['true', 'yes', '1', 'active'].includes(v.trim().toLowerCase());
const falsy = (v: string) => ['false', 'no', '0', 'inactive'].includes(v.trim().toLowerCase());

/**
 * Validates an <code>activity-categories</code> file (columns name, description, isActive). A name that already exists
 * updates that category; deactivating a category that activities use is <code>CATEGORY_IN_USE</code>; a name repeated in
 * the file (ignoring case and outer spaces) is <code>DUPLICATE_VALUE</code> on the later rows.
 *
 * @example <caption>Usage</caption>
 * const rows = validateCategoryRows(records, await store.importLookups());
 */
export function validateCategoryRows(records: ParsedRecord[], lookups: ConfigImportLookups): ImportRow[] {
	const existing = new Map(lookups.categories.map(c => [c.name.trim().toLowerCase(), c]));
	const seen = new Set<string>();
	return records.map((r, index) => {
		const errors: ImportRowError[] = [];
		const name = (r.name ?? '').trim();
		const description = (r.description ?? '').trim();
		const activeText = (r.isactive ?? '').trim();
		const key = name.toLowerCase();
		if (!name) errors.push(err('name', 'REQUIRED', 'Enter the category name'));
		else if (name.length > 100) errors.push(err('name', 'TOO_LONG', 'Use at most 100 characters'));
		else if (seen.has(key)) errors.push(err('name', 'DUPLICATE_VALUE', 'This name is listed more than once'));
		if (description.length > 500) errors.push(err('description', 'TOO_LONG', 'Use at most 500 characters'));
		let isActive = true;
		if (activeText !== '') {
			if (truthy(activeText)) isActive = true;
			else if (falsy(activeText)) isActive = false;
			else errors.push(err('isActive', 'INVALID_VALUE', 'Use true or false'));
		}
		const current = existing.get(key);
		if (current && !isActive && current.isActive && current.activityCount > 0) {
			errors.push(err('isActive', 'CATEGORY_IN_USE', `Activities use this category (${current.activityCount}), so it cannot be deactivated`));
		}
		if (name) seen.add(key);
		return row(index + 1, errors, current ? 'update' : 'create', { name, description: description || null, isActive, existing: current !== undefined });
	});
}

/**
 * Validates a <code>score-criteria</code> file (columns code, name, description, semesterId, activationAt, weight,
 * minPoints, maxPoints, semesterCap). A row creates the criterion when its code is new and, when the policy columns are
 * given, a new <b>draft</b> policy version; a used version is never edited (<code>POLICY_VERSION_IMMUTABLE</code>). A range
 * conflicts when the minimum is above the maximum or the cap or weight is below zero (<code>RANGE_CONFLICT</code>), and a
 * second version for the same criterion, semester and activation time is <code>DUPLICATE_VALUE</code> (spec FR-021).
 */
export function validateCriteriaRows(records: ParsedRecord[], lookups: ConfigImportLookups): ImportRow[] {
	const criteria = new Map(lookups.criteria.map(c => [c.code.toLowerCase(), c]));
	const semesters = new Set(lookups.semesterIds);
	const seenTriples = new Set<string>();
	return records.map((r, index) => {
		const errors: ImportRowError[] = [];
		const code = (r.code ?? '').trim();
		const name = (r.name ?? '').trim();
		const description = (r.description ?? '').trim();
		if (!code) errors.push(err('code', 'REQUIRED', 'Enter the criterion code'));
		else if (!CODE.test(code)) errors.push(err('code', 'INVALID_FORMAT', 'Use letters, digits, dots, dashes and underscores'));
		if (!name) errors.push(err('name', 'REQUIRED', 'Enter the criterion name'));
		else if (name.length > 200) errors.push(err('name', 'TOO_LONG', 'Use at most 200 characters'));

		const fields = ['semesterid', 'activationat', 'weight', 'minpoints', 'maxpoints', 'semestercap'];
		const given = fields.filter(f => (r[f] ?? '').trim() !== '');
		let policy: Record<string, unknown> | null = null;
		if (given.length > 0) {
			for (const f of fields) {
				if ((r[f] ?? '').trim() === '') errors.push(err(FIELD_NAME[f], 'REQUIRED', 'Give every policy column or none of them'));
			}
			const semesterId = (r.semesterid ?? '').trim();
			if (semesterId && !semesters.has(semesterId)) errors.push(err('semesterId', 'UNKNOWN_SEMESTER', 'This semester does not exist'));
			const at = new Date((r.activationat ?? '').trim());
			if ((r.activationat ?? '').trim() && Number.isNaN(at.getTime())) errors.push(err('activationAt', 'INVALID_FORMAT', 'Use a date and time such as 2026-12-01T00:00:00+07:00'));
			const nums: Record<string, number> = {};
			for (const f of ['weight', 'minpoints', 'maxpoints', 'semestercap']) {
				const text = (r[f] ?? '').trim();
				if (!text) continue;
				const n = Number(text);
				if (!Number.isFinite(n)) errors.push(err(FIELD_NAME[f], 'INVALID_VALUE', 'Use a number'));
				else nums[f] = n;
			}
			if (Object.keys(nums).length === 4) {
				const range = policyRangeErrors({ minPoints: nums.minpoints, maxPoints: nums.maxpoints, semesterCap: nums.semestercap, weight: nums.weight });
				for (const e of range) errors.push(err(e.field, e.code ?? 'RANGE_CONFLICT', e.message));
			}
			const criterion = criteria.get(code.toLowerCase());
			if (criterion && semesterId && !Number.isNaN(at.getTime())) {
				const same = lookups.versions.find(v => v.criterionId === criterion.id && v.semesterId === semesterId && new Date(v.activationAt).getTime() === at.getTime());
				if (same) {
					errors.push(same.isUsed
						? err('activationAt', 'POLICY_VERSION_IMMUTABLE', 'A version with this time is already used by awards and cannot be changed')
						: err('activationAt', 'DUPLICATE_VALUE', 'A version for this criterion, semester and time already exists'));
				}
			}
			if (code && semesterId && !Number.isNaN(at.getTime())) {
				const triple = `${code.toLowerCase()}|${semesterId}|${at.getTime()}`;
				if (seenTriples.has(triple)) errors.push(err('activationAt', 'DUPLICATE_VALUE', 'This criterion, semester and time are listed more than once'));
				seenTriples.add(triple);
			}
			policy = { semesterId, activationAt: Number.isNaN(at.getTime()) ? null : at.toISOString(), weight: nums.weight ?? null, minPoints: nums.minpoints ?? null, maxPoints: nums.maxpoints ?? null, semesterCap: nums.semestercap ?? null };
		}
		const existing = criteria.get(code.toLowerCase());
		return row(index + 1, errors, existing && !policy ? 'none' : existing ? 'update' : 'create', { code, name, description: description || null, policy, existing: existing !== undefined });
	});
}
