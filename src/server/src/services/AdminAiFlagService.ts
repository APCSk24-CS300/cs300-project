import type { FieldError } from '../helper/adminResponses.ts';
import { FLAG_SEVERITIES, FLAG_STATUSES, REVIEW_STATUSES } from '../repositories/AdminAiFlagRepository.ts';
import type { AdminAiFlagStore, FlagDetail, FlagListQuery, FlagSummary, ReviewOutcome, ReviewStatus } from '../repositories/AdminAiFlagRepository.ts';

export const MAX_REVIEW_NOTE = 1000;
const FLAG_ID = /^[1-9][0-9]{0,17}$/;

export type FlagListResult = { kind: 'ok', items: FlagSummary[], total: number, page: number, limit: number } | { kind: 'invalid', errors: FieldError[] };

/**
 * Business rules of the AI flag review queue (FR-033, contracts/ai-admin-api.md, Flags): filter and page the queue,
 * show one flag, and record one review per flag with a reason. Knows nothing about Express.
 */
export class AdminAiFlagService {
	private readonly store: AdminAiFlagStore;

	constructor(store: AdminAiFlagStore) {
		this.store = store;
	}

	/**
	 * Lists the queue, newest first. <code>status</code> defaults to <code>open</code>; <code>all</code> lists every status.
	 * @param {Record<string, unknown>} query - <code>status</code>, <code>severity</code>, and the already checked <code>page</code> and <code>limit</code>.
	 * @param {{ page: number, limit: number }} paging - From <code>pageParams</code>.
	 * @returns {Promise<FlagListResult>}
	 *
	 * @example <caption>Result (invalid status)</caption>
	 * { "kind": "invalid", "errors": [{ "field": "status", "code": "INVALID_VALUE", "message": "Use open, false_positive, confirmed_abuse, bypass_found or all" }] }
	 */
	async list(query: Record<string, unknown>, paging: { page: number, limit: number }): Promise<FlagListResult> {
		const errors: FieldError[] = [];
		const rawStatus = query.status === undefined || query.status === '' ? 'open' : query.status;
		let status: FlagListQuery['status'] = null;
		if (rawStatus !== 'all') {
			if (typeof rawStatus === 'string' && (FLAG_STATUSES as readonly string[]).includes(rawStatus)) status = rawStatus as FlagListQuery['status'];
			else errors.push({ field: 'status', code: 'INVALID_VALUE', message: `Use ${FLAG_STATUSES.join(', ')} or all` });
		}
		let severity: FlagListQuery['severity'] = null;
		if (query.severity !== undefined && query.severity !== '') {
			if (typeof query.severity === 'string' && (FLAG_SEVERITIES as readonly string[]).includes(query.severity)) severity = query.severity as FlagListQuery['severity'];
			else errors.push({ field: 'severity', code: 'INVALID_VALUE', message: `Use ${FLAG_SEVERITIES.join(', ')}` });
		}
		if (errors.length > 0) return { kind: 'invalid', errors };
		const { items, total } = await this.store.list({ status, severity, page: paging.page, limit: paging.limit });
		return { kind: 'ok', items, total, page: paging.page, limit: paging.limit };
	}

	/**
	 * One flag with its redacted question, reply and chat history, and the request's metadata and tool calls.
	 * @param {string} flagId - From the path.
	 * @returns {Promise<FlagDetail | null>} Null when the id is not a whole number or there is no such flag.
	 */
	async get(flagId: string): Promise<FlagDetail | null> {
		return FLAG_ID.test(flagId) ? this.store.get(flagId) : null;
	}

	/**
	 * Records a review. The body is <code>{ "status": "false_positive" | "confirmed_abuse" | "bypass_found", "note": "…" }</code>; the note (1 to 1000 characters, not blank) is the reason kept in <code>AuditLog</code>.
	 * @param {string} flagId - From the path.
	 * @param {unknown} body - The JSON body.
	 * @param {string} actorUserId - The reviewer, from the access token.
	 * @returns {Promise<ReviewOutcome | { kind: 'invalid', errors: FieldError[] }>}
	 *
	 * @example <caption>Result (flag reviewed before)</caption>
	 * { "kind": "already_reviewed", "status": "confirmed_abuse" }
	 */
	async review(flagId: string, body: unknown, actorUserId: string): Promise<ReviewOutcome | { kind: 'invalid', errors: FieldError[] }> {
		if (!FLAG_ID.test(flagId)) return { kind: 'not_found' };
		const input = (body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
		const errors: FieldError[] = [];
		const status = input.status;
		if (typeof status !== 'string' || !(REVIEW_STATUSES as readonly string[]).includes(status)) {
			errors.push({ field: 'status', code: 'INVALID_VALUE', message: `Use ${REVIEW_STATUSES.join(', ')}` });
		}
		const note = typeof input.note === 'string' ? input.note.trim() : '';
		if (typeof input.note !== 'string' || note === '') {
			errors.push({ field: 'note', code: 'REQUIRED', message: 'Give a reason for the review' });
		} else if (note.length > MAX_REVIEW_NOTE) {
			errors.push({ field: 'note', code: 'TOO_LONG', message: `Use at most ${MAX_REVIEW_NOTE} characters` });
		}
		const unknown = Object.keys(input).filter(k => k !== 'status' && k !== 'note');
		for (const field of unknown) errors.push({ field, code: 'UNKNOWN_FIELD', message: 'This field is not accepted' });
		if (errors.length > 0) return { kind: 'invalid', errors };
		return this.store.review(flagId, status as ReviewStatus, note, actorUserId);
	}
}
