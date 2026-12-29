import type { FieldError } from '../helper/adminResponses.ts';
import { parseSettings } from '../ai/settings/AISettings.ts';
import { barsOf } from '../ai/limits/UsageBars.ts';
import type { Bars } from '../ai/limits/UsageBars.ts';
import { FLAG_LOOKBACK_MS, pauseOf } from '../ai/limits/CooldownPolicy.ts';
import { saigonMonth } from '../ai/limits/BudgetGuard.ts';
import { primaryRole } from '../helper/primaryRole.ts';
import type { AIRole } from '../types/AIIdentity.ts';
import { SERIES_GROUPS } from '../repositories/AdminAiRepository.ts';
import type { AdminAiStore, QuotaPatch, RequestDetail, RequestRow, SeriesGroup, SeriesPoint, TopUser, UsageRange, UsageSummary } from '../repositories/AdminAiRepository.ts';

const DAY_MS = 86_400_000;
const MAX_RANGE_DAYS = 366;
export const MAX_REASON = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USER_ID = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/;
const MODEL = /^[a-z0-9][a-z0-9.-]{0,63}$/;
export const OUTCOMES = ['answered', 'refused_off_topic', 'blocked_input', 'blocked_output', 'quota_exceeded', 'budget_exceeded',
	'disabled', 'busy', 'cooldown', 'notice_required', 'error'] as const;

type Spec =
	| { type: 'boolean' }
	| { type: 'number', min: number, max: number, integer: boolean }
	| { type: 'model' }
	| { type: 'price' };

const int = (min: number, max: number): Spec => ({ type: 'number', min, max, integer: true });

/** The `ai.*` settings an administrator may change (FR-026, FR-027), with their types and bounds. */
export const SETTING_SPECS: Record<string, Spec> = {
	'ai.enabled': { type: 'boolean' },
	'ai.monthly_budget_usd': { type: 'number', min: 0, max: 100_000, integer: false },
	'ai.budget_alert_percent': int(1, 100),
	'ai.limit.min_units': int(0, 1_000_000),
	'ai.limit.project_rpm': int(1, 10_000),
	'ai.limit.project_rpd': int(1, 10_000_000),
	...Object.fromEntries((['student', 'manager', 'administrator'] as const).flatMap(role => [
		[`ai.limit.5h.${role}`, int(0, 100_000_000)], [`ai.limit.week.${role}`, int(0, 1_000_000_000)]])),
	'ai.model.chat': { type: 'model' },
	'ai.model.classifier': { type: 'model' },
	'ai.model.embedding': { type: 'model' }
};
/** Shown but changed only by the system. */
export const READ_ONLY_SETTINGS = ['ai.budget_alert_sent_month', 'ai.notice.version'];
const PRICE_KEY = /^ai\.price\.([a-z0-9][a-z0-9.-]{0,63})$/;

function specOf(key: string): Spec | null {
	return SETTING_SPECS[key] ?? (PRICE_KEY.test(key) ? { type: 'price' } : null);
}

/** A stored text value as the typed value administrators see. */
function typed(key: string, raw: string): unknown {
	const spec = specOf(key);
	if (!spec) return raw;
	if (spec.type === 'boolean') return raw.trim().toLowerCase() !== 'false';
	if (spec.type === 'number') return Number.isFinite(Number(raw)) ? Number(raw) : raw;
	if (spec.type === 'price') {
		try {
			const p = JSON.parse(raw);
			return { inPer1m: Number(p.in_per_1m), outPer1m: Number(p.out_per_1m) };
		} catch {
			return raw;
		}
	}
	return raw;
}

/** Validates one change and returns its stored text, or a field error. */
function storedValue(key: string, value: unknown): string | FieldError {
	const field = `changes.${key}`;
	const spec = specOf(key);
	if (!spec) {
		return READ_ONLY_SETTINGS.includes(key)
			? { field, code: 'READ_ONLY', message: 'This setting is changed by the system' }
			: { field, code: 'UNKNOWN_FIELD', message: 'This setting does not exist' };
	}
	switch (spec.type) {
		case 'boolean':
			return typeof value === 'boolean' ? String(value) : { field, code: 'INVALID_VALUE', message: 'Use true or false' };
		case 'number': {
			const ok = typeof value === 'number' && Number.isFinite(value) && value >= spec.min && value <= spec.max
				&& (!spec.integer || Number.isInteger(value));
			return ok ? String(value)
				: { field, code: 'INVALID_VALUE', message: `Use a ${spec.integer ? 'whole ' : ''}number from ${spec.min} to ${spec.max}` };
		}
		case 'model':
			return typeof value === 'string' && MODEL.test(value.trim()) ? value.trim()
				: { field, code: 'INVALID_VALUE', message: 'Use a model name of lower-case letters, digits, dots and dashes' };
		case 'price': {
			const v = value as { inPer1m?: unknown, outPer1m?: unknown } | null;
			const good = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1000;
			return v && typeof v === 'object' && !Array.isArray(v) && good(v.inPer1m) && good(v.outPer1m) && Object.keys(v).length === 2
				? JSON.stringify({ in_per_1m: v.inPer1m, out_per_1m: v.outPer1m })
				: { field, code: 'INVALID_VALUE', message: 'Use { "inPer1m": number, "outPer1m": number } in US dollars per million tokens' };
		}
	}
}

export type Invalid = { kind: 'invalid', errors: FieldError[] };
const invalid = (errors: FieldError[]): Invalid => ({ kind: 'invalid', errors });

function reasonOf(body: Record<string, unknown>, errors: FieldError[]): string {
	const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
	if (reason === '') errors.push({ field: 'reason', code: 'REQUIRED', message: 'Give a reason for the change' });
	else if (reason.length > MAX_REASON) errors.push({ field: 'reason', code: 'TOO_LONG', message: `Use at most ${MAX_REASON} characters` });
	return reason;
}

const objectOf = (body: unknown) => (body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {}) as Record<string, unknown>;

export interface QuotaView {
	userId: string,
	role: AIRole | 'unknown',
	limit5h: number | null,
	limitWeek: number | null,
	aiDisabled: boolean,
	cooldownUntil: string | null,
	reason: string | null,
	updatedBy: string | null,
	updatedAt: string | null,
	bars: Record<'5h' | 'week', { used: number, limit: number, resetsAt: string | null }>,
	pause: { paused: boolean, resumesAt: string | null }
}

/**
 * Business rules of the AI administration endpoints (specs/003 FR-025 to FR-027, contracts/ai-admin-api.md, T047):
 * usage figures, request metadata, settings and per-user limits. Every write needs a reason and is audited by the store.
 */
export class AdminAIService {
	private readonly store: AdminAiStore;
	private readonly now: () => number;

	constructor(store: AdminAiStore, now: () => number = Date.now) {
		this.store = store;
		this.now = now;
	}

	/** `from` and `to` (ISO 8601) default to the last 30 days; at most 366 days. */
	range(query: Record<string, unknown>, errors: FieldError[]): UsageRange {
		const parse = (name: string, fallback: number) => {
			const raw = query[name];
			if (raw === undefined || raw === '') return new Date(fallback);
			const d = typeof raw === 'string' ? new Date(raw) : new Date(NaN);
			if (Number.isNaN(d.getTime())) {
				errors.push({ field: name, code: 'INVALID_VALUE', message: 'Use an ISO 8601 date or date-time' });
				return new Date(fallback);
			}
			return d;
		};
		const to = parse('to', this.now());
		const from = parse('from', to.getTime() - 30 * DAY_MS);
		if (from.getTime() >= to.getTime()) errors.push({ field: 'from', code: 'INVALID_VALUE', message: 'from must be before to' });
		else if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * DAY_MS) {
			errors.push({ field: 'from', code: 'INVALID_VALUE', message: `Use a range of at most ${MAX_RANGE_DAYS} days` });
		}
		return { from, to };
	}

	async summary(query: Record<string, unknown>): Promise<Invalid | { kind: 'ok', summary: UsageSummary & { budgetUsd: number, monthCostUsd: number, budgetUsedPercent: number } }> {
		const errors: FieldError[] = [];
		const range = this.range(query, errors);
		if (errors.length > 0) return invalid(errors);
		const [summary, monthCost, raw] = await Promise.all([
			this.store.summary(range), this.store.costSince(saigonMonth(this.now()).start), this.store.readSettings()]);
		const budgetUsd = parseSettings(raw).monthlyBudgetUsd;
		const budgetUsedPercent = budgetUsd > 0 ? Math.round((monthCost / budgetUsd) * 1000) / 10 : 0;
		return { kind: 'ok', summary: { ...summary, budgetUsd, monthCostUsd: monthCost, budgetUsedPercent } };
	}

	async series(query: Record<string, unknown>): Promise<Invalid | { kind: 'ok', items: SeriesPoint[] }> {
		const errors: FieldError[] = [];
		const range = this.range(query, errors);
		const groupBy = query.groupBy === undefined || query.groupBy === '' ? 'day' : query.groupBy;
		if (typeof groupBy !== 'string' || !(SERIES_GROUPS as readonly string[]).includes(groupBy)) {
			errors.push({ field: 'groupBy', code: 'INVALID_VALUE', message: `Use ${SERIES_GROUPS.join(', ')}` });
		}
		if (errors.length > 0) return invalid(errors);
		return { kind: 'ok', items: await this.store.series(range, groupBy as SeriesGroup) };
	}

	async topUsers(query: Record<string, unknown>): Promise<Invalid | { kind: 'ok', items: TopUser[] }> {
		const errors: FieldError[] = [];
		const range = this.range(query, errors);
		const by = query.by === undefined || query.by === '' ? 'requests' : query.by;
		if (by !== 'requests' && by !== 'blocked') errors.push({ field: 'by', code: 'INVALID_VALUE', message: 'Use requests or blocked' });
		const limit = wholeNumber(query.limit, 10, 1, 100, 'limit', errors);
		if (errors.length > 0) return invalid(errors);
		return { kind: 'ok', items: await this.store.topUsers(range, by as 'requests' | 'blocked', limit) };
	}

	async requests(query: Record<string, unknown>): Promise<Invalid | { kind: 'ok', items: RequestRow[], total: number, page: number, limit: number }> {
		const errors: FieldError[] = [];
		const range = this.range(query, errors);
		const page = wholeNumber(query.page, 1, 1, 1_000_000, 'page', errors);
		const limit = wholeNumber(query.pageSize, 50, 1, 200, 'pageSize', errors);
		const text = (name: string, check: (v: string) => boolean, message: string) => {
			const raw = query[name];
			if (raw === undefined || raw === '') return null;
			if (typeof raw !== 'string' || !check(raw)) {
				errors.push({ field: name, code: 'INVALID_VALUE', message });
				return null;
			}
			return raw;
		};
		const userId = text('userId', v => USER_ID.test(v), 'Use a user id');
		const outcome = text('outcome', v => (OUTCOMES as readonly string[]).includes(v), `Use ${OUTCOMES.join(', ')}`);
		const topic = text('topic', v => /^[a-z_]{1,40}$/.test(v), 'Use a topic code');
		if (errors.length > 0) return invalid(errors);
		const { items, total } = await this.store.listRequests({ userId, outcome, topic, range }, page, limit);
		return { kind: 'ok', items, total, page, limit };
	}

	async request(requestId: string, mayReviewFlags: boolean): Promise<RequestDetail | null> {
		return UUID.test(requestId) ? this.store.getRequest(requestId, mayReviewFlags) : null;
	}

	async settings(): Promise<{ settings: Record<string, unknown>, editable: string[], readOnly: string[] }> {
		const raw = await this.store.readSettings();
		return {
			settings: Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, typed(k, v)])),
			editable: [...Object.keys(SETTING_SPECS), ...Object.keys(raw).filter(k => PRICE_KEY.test(k))],
			readOnly: READ_ONLY_SETTINGS
		};
	}

	/** Body: `{ "changes": { "ai.enabled": false, … }, "reason": "…" }`. Takes effect within 10 s (the settings cache). */
	async updateSettings(body: unknown, actorUserId: string): Promise<Invalid | { kind: 'ok', settings: Record<string, unknown> }> {
		const input = objectOf(body);
		const errors: FieldError[] = [];
		const reason = reasonOf(input, errors);
		for (const field of Object.keys(input).filter(k => k !== 'changes' && k !== 'reason')) {
			errors.push({ field, code: 'UNKNOWN_FIELD', message: 'This field is not accepted' });
		}
		const changes = input.changes;
		const stored: Record<string, string> = {};
		if (changes === null || typeof changes !== 'object' || Array.isArray(changes) || Object.keys(changes).length === 0) {
			errors.push({ field: 'changes', code: 'REQUIRED', message: 'Give at least one setting to change' });
		} else if (Object.keys(changes).length > 50) {
			errors.push({ field: 'changes', code: 'TOO_LONG', message: 'Change at most 50 settings at once' });
		} else {
			for (const [key, value] of Object.entries(changes as Record<string, unknown>)) {
				const out = storedValue(key, value);
				if (typeof out === 'string') stored[key] = out;
				else errors.push(out);
			}
		}
		if (errors.length > 0) return invalid(errors);
		const raw = await this.store.writeSettings(stored, actorUserId, reason);
		return { kind: 'ok', settings: Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, typed(k, v)])) };
	}

	async quota(userId: string): Promise<QuotaView | null> {
		if (!USER_ID.test(userId)) return null;
		const nowMs = this.now();
		const [state, raw] = await Promise.all([this.store.userQuota(userId, new Date(nowMs - FLAG_LOOKBACK_MS)), this.store.readSettings()]);
		if (!state) return null;
		const snap = parseSettings(raw);
		const role = primaryRole({ userId, roles: state.roles as AIRole[], facultyId: null });
		const q = state.quota;
		const bars: Bars = barsOf(state.usage, { h5: q?.limit5h ?? snap.limit5h(role), week: q?.limitWeek ?? snap.limitWeek(role) }, nowMs);
		const pause = pauseOf(q, state.flagTimes.map(t => t.getTime()), nowMs);
		const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
		return {
			userId, role,
			limit5h: q?.limit5h ?? null, limitWeek: q?.limitWeek ?? null, aiDisabled: q?.aiDisabled ?? false,
			cooldownUntil: iso(q?.cooldownUntil), reason: q?.reason ?? null, updatedBy: q?.updatedBy ?? null, updatedAt: iso(q?.updatedAt),
			bars: {
				'5h': { used: bars['5h'].used, limit: bars['5h'].limit, resetsAt: iso(bars['5h'].resetsAt) },
				week: { used: bars.week.used, limit: bars.week.limit, resetsAt: iso(bars.week.resetsAt) }
			},
			pause: { paused: pause.paused, resumesAt: iso(pause.resumesAt) }
		};
	}

	/** Body: `{ "limit5h": 80000 | null, "limitWeek": null, "aiDisabled": false, "clearCooldown": true, "reason": "…" }`. */
	async updateQuota(userId: string, body: unknown, actorUserId: string): Promise<Invalid | { kind: 'not_found' } | { kind: 'ok', quota: QuotaView }> {
		if (!USER_ID.test(userId)) return { kind: 'not_found' };
		const input = objectOf(body);
		const errors: FieldError[] = [];
		const reason = reasonOf(input, errors);
		const patch: QuotaPatch = {};
		for (const name of ['limit5h', 'limitWeek'] as const) {
			if (!(name in input)) continue;
			const v = input[name];
			if (v === null || (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1_000_000_000)) patch[name] = v as number | null;
			else errors.push({ field: name, code: 'INVALID_VALUE', message: 'Use a whole number of units, or null for the role default' });
		}
		for (const name of ['aiDisabled', 'clearCooldown'] as const) {
			if (!(name in input)) continue;
			if (typeof input[name] === 'boolean') patch[name] = input[name] as boolean;
			else errors.push({ field: name, code: 'INVALID_VALUE', message: 'Use true or false' });
		}
		for (const field of Object.keys(input).filter(k => !['limit5h', 'limitWeek', 'aiDisabled', 'clearCooldown', 'reason'].includes(k))) {
			errors.push({ field, code: 'UNKNOWN_FIELD', message: 'This field is not accepted' });
		}
		if (errors.length === 0 && Object.keys(patch).length === 0) {
			errors.push({ field: 'limit5h', code: 'REQUIRED', message: 'Give at least one change' });
		}
		if (errors.length > 0) return invalid(errors);
		if (await this.store.writeUserQuota(userId, patch, actorUserId, reason, new Date(this.now())) === 'not_found') return { kind: 'not_found' };
		return { kind: 'ok', quota: (await this.quota(userId))! };
	}
}

function wholeNumber(raw: unknown, fallback: number, min: number, max: number, field: string, errors: FieldError[]): number {
	if (raw === undefined || raw === '') return fallback;
	const n = typeof raw === 'string' && /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
	if (!Number.isInteger(n) || n < min || n > max) {
		errors.push({ field, code: 'INVALID_VALUE', message: `Use a whole number from ${min} to ${max}` });
		return fallback;
	}
	return n;
}
