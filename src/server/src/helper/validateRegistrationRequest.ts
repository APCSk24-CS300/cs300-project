import type { ManagerRegistrationFilters, RegisterInput } from '../types/Registration.ts';

/** One field problem, sent in `payload.data.details[]`. */
export interface RegistrationFieldError {
	field: string,
	code: string,
	message: string
}

export type Parsed<T> = { ok: true, value: T } | { ok: false, errors: RegistrationFieldError[] };

const ACTIVITY_ID = /^[A-Za-z0-9_-]{1,64}$/;
const NUMERIC_ID = /^[1-9][0-9]{0,17}$/;
const FILTER_STATUSES = ['confirmed', 'waitlisted', 'cancelled'];
export const REASON_MAX = 500;
export const SEARCH_MAX = 100;
export const SESSIONS_MAX = 50;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Request parsing for the registration routes (contracts/registration-api.md). Pure functions: the
 * controller turns a failed parse into 400 (body/query) or 404 (malformed path id).
 */
export const validateRegistrationRequest = {
	/** `Activity.activity_id` is free text in the schema; ids in use are short codes like `ACT001`. Null when malformed. */
	activityId(raw: unknown): string | null {
		return typeof raw === 'string' && ACTIVITY_ID.test(raw) ? raw : null;
	},

	/** Registration ids are positive BIGINTs. Null when malformed. */
	registrationId(raw: unknown): string | null {
		return typeof raw === 'string' && NUMERIC_ID.test(raw) ? raw : null;
	},

	/**
	 * Body of POST /activities/{id}/registrations. Every field is optional; an absent body means `{}`.
	 * `sessionIds` must be distinct numeric ids.
	 */
	register(body: unknown): Parsed<RegisterInput> {
		if (body === undefined || body === null) return { ok: true, value: {} };
		if (!isRecord(body)) return { ok: false, errors: [{ field: 'body', code: 'INVALID_TYPE', message: 'Send a JSON object' }] };
		const errors: RegistrationFieldError[] = [];
		const value: RegisterInput = {};

		if (body.sessionIds !== undefined) {
			const ids = body.sessionIds;
			if (!Array.isArray(ids) || ids.length > SESSIONS_MAX
				|| !ids.every((id) => typeof id === 'string' && NUMERIC_ID.test(id))) {
				errors.push({ field: 'sessionIds', code: 'INVALID_TYPE', message: 'Choose sessions from the list' });
			} else {
				value.sessionIds = [...new Set(ids as string[])];
			}
		}
		for (const flag of ['joinWaitlist', 'acknowledgeConflicts'] as const) {
			if (body[flag] === undefined) continue;
			if (typeof body[flag] !== 'boolean') {
				errors.push({ field: flag, code: 'INVALID_TYPE', message: 'Use true or false' });
			} else {
				value[flag] = body[flag];
			}
		}
		return errors.length ? { ok: false, errors } : { ok: true, value };
	},

	/** Body of POST /manager/registrations/{id}/cancel: a reason of 1-500 characters after trimming. */
	managerCancel(body: unknown): Parsed<{ reason: string }> {
		const raw = isRecord(body) ? body.reason : undefined;
		if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
			return { ok: false, errors: [{ field: 'reason', code: 'REQUIRED', message: 'Enter a reason for the cancellation' }] };
		}
		if (typeof raw !== 'string') {
			return { ok: false, errors: [{ field: 'reason', code: 'INVALID_TYPE', message: 'Enter the reason as text' }] };
		}
		const reason = raw.trim();
		if (reason.length > REASON_MAX) {
			return { ok: false, errors: [{ field: 'reason', code: 'TOO_LONG', message: `Use at most ${REASON_MAX} characters` }] };
		}
		return { ok: true, value: { reason } };
	},

	/** Query of GET /manager/activities/{id}/registrations. Unknown parameters are ignored. */
	managerFilters(query: Record<string, unknown>): Parsed<ManagerRegistrationFilters> {
		const errors: RegistrationFieldError[] = [];
		const value: ManagerRegistrationFilters = {};
		const text = (name: string): string | undefined => {
			const raw = query[name];
			if (raw === undefined || raw === '') return undefined;
			if (typeof raw !== 'string') {
				errors.push({ field: name, code: 'INVALID_TYPE', message: 'Give this filter once' });
				return undefined;
			}
			return raw.trim();
		};

		const status = text('status');
		if (status !== undefined) {
			if (FILTER_STATUSES.includes(status)) value.status = status as ManagerRegistrationFilters['status'];
			else errors.push({ field: 'status', code: 'INVALID_TYPE', message: 'Use confirmed, waitlisted or cancelled' });
		}
		const facultyId = text('facultyId');
		if (facultyId) value.facultyId = facultyId;
		const year = text('enrollmentYear');
		if (year !== undefined) {
			if (/^[0-9]{4}$/.test(year)) value.enrollmentYear = Number(year);
			else errors.push({ field: 'enrollmentYear', code: 'INVALID_TYPE', message: 'Use a 4-digit year' });
		}
		const q = text('q');
		if (q !== undefined && q !== '') {
			if (q.length > SEARCH_MAX) errors.push({ field: 'q', code: 'TOO_LONG', message: `Use at most ${SEARCH_MAX} characters` });
			else value.q = q;
		}
		return errors.length ? { ok: false, errors } : { ok: true, value };
	}
};
