import type { FieldError } from '../helper/adminResponses.ts';
import { pageParams } from '../helper/adminResponses.ts';
import type { ChangeContext } from '../types/AdminUser.ts';
import type {
	AdminOrganizationMemberStore, AssignMemberInput, AssignOutcome, EndOutcome, MemberListOutcome, MemberListQuery, ScopeLevel
} from '../types/AdminOrganizationMember.ts';
import { SCOPE_LEVELS } from '../types/AdminOrganizationMember.ts';

export type Parsed<T> = { kind: 'ok', value: T } | { kind: 'invalid', errors: FieldError[] };
export type AssignResult = AssignOutcome | { kind: 'invalid', errors: FieldError[] };
export type EndResult = EndOutcome | { kind: 'invalid', errors: FieldError[] };

const WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const text = (v: unknown, max: number): string | null => typeof v === 'string' && v.trim() !== '' && v.trim().length <= max ? v.trim() : null;
const dateTime = (v: unknown): string | null => typeof v === 'string' && WITH_OFFSET.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;

/** Validation and orchestration of the organization membership operations of UC-29 (spec 007). */
export class AdminOrganizationMemberService {
	private readonly store: AdminOrganizationMemberStore;

	constructor(store: AdminOrganizationMemberStore) {
		this.store = store;
	}

	parseListQuery(query: Record<string, unknown>): Parsed<MemberListQuery> {
		const errors: FieldError[] = [];
		const paging = pageParams(query);
		if ('errors' in paging) errors.push(...paging.errors);
		const ended = query.includeEnded;
		if (ended !== undefined && ended !== '' && ended !== 'true' && ended !== 'false') errors.push({ field: 'includeEnded', code: 'INVALID_TYPE', message: 'Use true or false' });
		if (errors.length > 0 || 'errors' in paging) return { kind: 'invalid', errors };
		return { kind: 'ok', value: { includeEnded: ended === 'true', page: paging.page, limit: paging.limit } };
	}

	list(organizationId: string, query: MemberListQuery): Promise<MemberListOutcome> {
		return this.store.list(organizationId, query);
	}

	async assign(organizationId: string, body: unknown, ctx: ChangeContext): Promise<AssignResult> {
		const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
		const errors: FieldError[] = [];
		const userId = text(b.userId, 100);
		const responsibility = text(b.responsibility, 200);
		const startsAt = dateTime(b.startsAt);
		if (!userId) errors.push({ field: 'userId', code: 'REQUIRED', message: 'Choose a manager' });
		if (!responsibility) errors.push({ field: 'responsibility', code: 'REQUIRED', message: 'Describe the responsibility in at most 200 characters' });
		if (!startsAt) errors.push({ field: 'startsAt', code: 'INVALID_VALUE', message: 'Use a date and time with a time zone, for example 2026-12-03T08:00:00+07:00' });
		if (typeof b.scopeLevel !== 'string' || !SCOPE_LEVELS.includes(b.scopeLevel as ScopeLevel)) errors.push({ field: 'scopeLevel', code: 'INVALID_VALUE', message: `Use one of ${SCOPE_LEVELS.join(', ')}` });
		if (errors.length > 0) return { kind: 'invalid', errors };
		const input: AssignMemberInput = { userId: userId!, responsibility: responsibility!, startsAt: startsAt!, scopeLevel: b.scopeLevel as ScopeLevel };
		return this.store.assign(organizationId, input, ctx);
	}

	async end(organizationId: string, membershipId: string, body: unknown, ctx: ChangeContext): Promise<EndResult> {
		const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
		const errors: FieldError[] = [];
		const endsAt = dateTime(b.endsAt);
		const reason = text(b.reason, 500);
		if (!endsAt) errors.push({ field: 'endsAt', code: 'INVALID_VALUE', message: 'Use a date and time with a time zone' });
		if (!reason) errors.push({ field: 'reason', code: 'REQUIRED', message: 'Give a reason of at most 500 characters' });
		if (errors.length > 0) return { kind: 'invalid', errors };
		return this.store.end(organizationId, membershipId, endsAt!, { ...ctx, reason: reason! });
	}
}
