import type { FieldError } from '../helper/adminResponses.ts';
import type { ChangeContext } from '../types/AdminUser.ts';
import type {
	AdminConfigStore, Category, CategoryChange, Criterion, CriterionChange, NewPolicyVersion, PolicyChange, PolicyPreview, PolicyVersion
} from '../types/AdminConfig.ts';

export type CategoryOutcome = CategoryChange | { kind: 'invalid', errors: FieldError[] };
export type CriterionOutcome = CriterionChange | { kind: 'invalid', errors: FieldError[] };
export type PolicyOutcome = PolicyChange | { kind: 'invalid', errors: FieldError[] };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/;

function unknownFields(body: Record<string, unknown>, allowed: string[]): FieldError[] {
	return Object.keys(body).filter(k => !allowed.includes(k) && k !== 'reason').map(k => ({ field: k, code: 'UNKNOWN_FIELD', message: 'This field is not allowed' }));
}

const bad = (errors: FieldError[]) => ({ kind: 'invalid' as const, errors });
const notObject = () => bad([{ field: 'body', code: 'INVALID', message: 'A JSON object is required' }]);

/** Optional audit reason (the contract does not require one for configuration), at most 500 characters. */
function reasonOf(body: Record<string, unknown>, errors: FieldError[]): string | undefined {
	if (body.reason === undefined) return undefined;
	if (typeof body.reason !== 'string' || body.reason.trim().length > 500) {
		errors.push({ field: 'reason', code: 'INVALID_VALUE', message: 'Use at most 500 characters' });
		return undefined;
	}
	return body.reason.trim() || undefined;
}

/**
 * Number rule shared with the contract: a finite number that is not negative. Returns null when it is not valid.
 */
function nonNegative(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

/** The range rules of a policy version, used by the API and the file import (spec FR-021). */
export function policyRangeErrors(p: { minPoints: number, maxPoints: number, semesterCap: number, weight: number }): FieldError[] {
	const errors: FieldError[] = [];
	if (p.minPoints > p.maxPoints) errors.push({ field: 'minPoints', code: 'RANGE_CONFLICT', message: 'The minimum must not be above the maximum' });
	if (p.semesterCap < 0) errors.push({ field: 'semesterCap', code: 'RANGE_CONFLICT', message: 'The semester cap must not be below zero' });
	if (p.weight < 0) errors.push({ field: 'weight', code: 'RANGE_CONFLICT', message: 'The weight must not be below zero' });
	return errors;
}

/**
 * UC-30 operations: validation and mapping of store results. History is protected by construction: a policy version is
 * only created as a draft and activated, never edited, and activating one never touches awards already made.
 */
export class AdminConfigService {
	private readonly store: AdminConfigStore;

	constructor(store: AdminConfigStore) {
		this.store = store;
	}

	listCategories(includeInactive: boolean): Promise<Category[]> { return this.store.listCategories(includeInactive); }
	listCriteria(includeInactive: boolean, semesterId: string | null): Promise<Criterion[]> { return this.store.listCriteria(includeInactive, semesterId); }
	getCriterion(id: string): Promise<Criterion | null> { return this.store.getCriterion(id); }
	listPolicyVersions(criterionId: string): Promise<PolicyVersion[] | null> { return this.store.listPolicyVersions(criterionId); }
	previewPolicyVersion(criterionId: string, versionId: string): Promise<PolicyPreview | null> { return this.store.previewPolicyVersion(criterionId, versionId); }

	async createCategory(body: unknown, actor: ChangeContext): Promise<CategoryOutcome> {
		if (!isRecord(body)) return notObject();
		const errors = unknownFields(body, ['name', 'description']);
		const name = typeof body.name === 'string' ? body.name.trim() : '';
		if (!name) errors.push({ field: 'name', code: 'REQUIRED', message: 'Enter the category name' });
		else if (name.length > 100) errors.push({ field: 'name', code: 'TOO_LONG', message: 'Use at most 100 characters' });
		const description = this.description(body, errors);
		const reason = reasonOf(body, errors);
		if (errors.length > 0) return bad(errors);
		return this.store.createCategory({ name, description: description ?? null }, { ...actor, reason });
	}

	private description(body: Record<string, unknown>, errors: FieldError[]): string | null | undefined {
		if (body.description === undefined) return undefined;
		if (body.description === null) return null;
		if (typeof body.description !== 'string' || body.description.length > 500) {
			errors.push({ field: 'description', code: 'INVALID_VALUE', message: 'Use at most 500 characters' });
			return undefined;
		}
		return body.description.trim() || null;
	}

	async updateCategory(id: string, body: unknown, version: number | null, actor: ChangeContext): Promise<CategoryOutcome> {
		if (!isRecord(body)) return notObject();
		const errors = unknownFields(body, ['name', 'description', 'isActive']);
		const patch: { name?: string, description?: string | null, isActive?: boolean } = {};
		if (body.name !== undefined) {
			const name = typeof body.name === 'string' ? body.name.trim() : '';
			if (!name) errors.push({ field: 'name', code: 'REQUIRED', message: 'Enter the category name' });
			else if (name.length > 100) errors.push({ field: 'name', code: 'TOO_LONG', message: 'Use at most 100 characters' });
			else patch.name = name;
		}
		const description = this.description(body, errors);
		if (description !== undefined) patch.description = description;
		if (body.isActive !== undefined) {
			if (typeof body.isActive !== 'boolean') errors.push({ field: 'isActive', code: 'INVALID_TYPE', message: 'Use true or false' });
			else patch.isActive = body.isActive;
		}
		if (body.name === undefined && body.description === undefined && body.isActive === undefined) errors.push({ field: 'body', code: 'NO_CHANGE', message: 'Send at least one field to change' });
		const reason = reasonOf(body, errors);
		if (errors.length > 0) return bad(errors);
		return this.store.updateCategory(id, patch, version, { ...actor, reason });
	}

	deactivateCategory(id: string, version: number | null, actor: ChangeContext): Promise<CategoryChange> {
		return this.store.deactivateCategory(id, version, actor);
	}

	async createCriterion(body: unknown, actor: ChangeContext): Promise<CriterionOutcome> {
		if (!isRecord(body)) return notObject();
		const errors = unknownFields(body, ['code', 'name', 'description']);
		const code = typeof body.code === 'string' ? body.code.trim() : '';
		if (!code) errors.push({ field: 'code', code: 'REQUIRED', message: 'Enter the criterion code' });
		else if (!CODE.test(code)) errors.push({ field: 'code', code: 'INVALID_FORMAT', message: 'Use letters, digits, dots, dashes and underscores (up to 50)' });
		const name = typeof body.name === 'string' ? body.name.trim() : '';
		if (!name) errors.push({ field: 'name', code: 'REQUIRED', message: 'Enter the criterion name' });
		else if (name.length > 200) errors.push({ field: 'name', code: 'TOO_LONG', message: 'Use at most 200 characters' });
		const description = this.description(body, errors);
		const reason = reasonOf(body, errors);
		if (errors.length > 0) return bad(errors);
		return this.store.createCriterion({ code, name, description: description ?? null }, { ...actor, reason });
	}

	async updateCriterion(id: string, body: unknown, version: number | null, actor: ChangeContext): Promise<CriterionOutcome> {
		if (!isRecord(body)) return notObject();
		const errors = unknownFields(body, ['name', 'description', 'isActive']);
		const patch: { name?: string, description?: string | null, isActive?: boolean } = {};
		if (body.name !== undefined) {
			const name = typeof body.name === 'string' ? body.name.trim() : '';
			if (!name) errors.push({ field: 'name', code: 'REQUIRED', message: 'Enter the criterion name' });
			else if (name.length > 200) errors.push({ field: 'name', code: 'TOO_LONG', message: 'Use at most 200 characters' });
			else patch.name = name;
		}
		const description = this.description(body, errors);
		if (description !== undefined) patch.description = description;
		if (body.isActive !== undefined) {
			if (typeof body.isActive !== 'boolean') errors.push({ field: 'isActive', code: 'INVALID_TYPE', message: 'Use true or false' });
			else patch.isActive = body.isActive;
		}
		if (body.name === undefined && body.description === undefined && body.isActive === undefined) errors.push({ field: 'body', code: 'NO_CHANGE', message: 'Send at least one field to change' });
		const reason = reasonOf(body, errors);
		if (errors.length > 0) return bad(errors);
		return this.store.updateCriterion(id, patch, version, { ...actor, reason });
	}

	deactivateCriterion(id: string, version: number | null, actor: ChangeContext): Promise<CriterionChange> {
		return this.store.deactivateCriterion(id, version, actor);
	}

	/** Creates a draft version. A range that conflicts (minimum above maximum, cap or weight below zero) is a validation error. */
	async createPolicyVersion(criterionId: string, body: unknown, actor: ChangeContext): Promise<PolicyOutcome> {
		if (!isRecord(body)) return notObject();
		const errors = unknownFields(body, ['semesterId', 'activationAt', 'weight', 'minPoints', 'maxPoints', 'semesterCap']);
		const semesterId = typeof body.semesterId === 'string' ? body.semesterId.trim() : '';
		if (!semesterId) errors.push({ field: 'semesterId', code: 'REQUIRED', message: 'Choose the semester the rule starts in' });
		const at = typeof body.activationAt === 'string' ? new Date(body.activationAt) : null;
		if (!at || Number.isNaN(at.getTime())) errors.push({ field: 'activationAt', code: 'INVALID_FORMAT', message: 'Enter the date and time the rule takes effect' });
		const numbers: Record<string, number> = {};
		for (const field of ['weight', 'minPoints', 'maxPoints', 'semesterCap']) {
			const value = nonNegative(body[field]);
			if (body[field] === undefined) errors.push({ field, code: 'REQUIRED', message: 'Enter a number' });
			else if (value === null) errors.push({ field, code: 'INVALID_VALUE', message: 'Use a number that is zero or more' });
			else numbers[field] = value;
		}
		if (errors.length === 0) errors.push(...policyRangeErrors({ minPoints: numbers.minPoints, maxPoints: numbers.maxPoints, semesterCap: numbers.semesterCap, weight: numbers.weight }));
		const reason = reasonOf(body, errors);
		if (errors.length > 0) return bad(errors);
		const input: NewPolicyVersion = { semesterId, activationAt: at!, weight: numbers.weight, minPoints: numbers.minPoints, maxPoints: numbers.maxPoints, semesterCap: numbers.semesterCap };
		return this.store.createPolicyVersion(criterionId, input, { ...actor, reason });
	}

	async activatePolicyVersion(criterionId: string, versionId: string, body: unknown, version: number | null, actor: ChangeContext): Promise<PolicyOutcome> {
		if (body !== undefined && body !== null && !isRecord(body)) return notObject();
		const errors: FieldError[] = [];
		const reason = isRecord(body) ? reasonOf(body, errors) : undefined;
		if (errors.length > 0) return bad(errors);
		return this.store.activatePolicyVersion(criterionId, versionId, version, { ...actor, reason });
	}
}
