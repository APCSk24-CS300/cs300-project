import type { Response } from 'express';

export { parseIfMatch } from './validateServiceLinkRequest.ts';

/** A field problem in an `ErrorResponse.errors[]` entry (openapi.yaml). */
export interface FieldError {
	field: string,
	code?: string,
	message: string
}

/** Contract success envelope `{ success: true, data }` (openapi.yaml), as `SessionController` sends it. */
export function ok(res: Response, data: unknown, status = 200): void {
	res.status(status).json({ success: true, data });
}

/** Contract error envelope `ErrorResponse { success: false, code, message, errors? }`. */
export function fail(res: Response, status: number, code: string, message: string, errors?: FieldError[]): void {
	if (status === 401) res.set('WWW-Authenticate', 'Bearer realm="api"');
	res.status(status).json({ success: false, code, message, ...(errors && errors.length > 0 ? { errors } : {}) });
}

/** Sets `ETag: "<version>"`, the quoted `version` of a single resource (openapi.yaml conventions). */
export function withEtag(res: Response, version: number): void {
	res.set('ETag', `"${version}"`);
}

export interface PageParams {
	page: number,
	limit: number
}

/**
 * Reads the contract `page` (min 1, default 1) and `limit` (1 to 100, default 10) query parameters.
 * @returns The page parameters, or the field errors to return as `400 VALIDATION_FAILED`.
 */
export function pageParams(query: Record<string, unknown>): PageParams | { errors: FieldError[] } {
	const errors: FieldError[] = [];
	const read = (name: string, fallback: number, min: number, max: number): number => {
		const raw = query[name];
		if (raw === undefined || raw === '') return fallback;
		const n = typeof raw === 'string' && /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
		if (!Number.isInteger(n) || n < min || n > max) {
			errors.push({ field: name, code: 'INVALID_VALUE', message: `Use a whole number from ${min} to ${max}` });
			return fallback;
		}
		return n;
	};
	const page = read('page', 1, 1, 1_000_000);
	const limit = read('limit', 10, 1, 100);
	return errors.length > 0 ? { errors } : { page, limit };
}

/** `data` of a paginated list: `{ items, pagination }` with the contract `Pagination` fields. */
export function paged<T>(items: T[], page: number, limit: number, totalItems: number): { items: T[], pagination: { page: number, limit: number, totalItems: number, totalPages: number } } {
	return { items, pagination: { page, limit, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / limit)) } };
}
