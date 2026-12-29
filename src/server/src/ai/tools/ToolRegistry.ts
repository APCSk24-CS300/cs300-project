import type { ToolCall, ToolDeclaration } from '../../clients/LLMClient.ts';
import type { ActivityRow, BookedSessionRow, ParticipationRow, PolicySectionLookupRow, RegistrationRow, RequestRow, ScheduleRow,
	ToolDataStore } from '../../repositories/AiToolViewsRepository.ts';
import { overlaps } from '../../helper/scheduleOverlap.ts';
import type { AIIdentity } from '../../types/AIIdentity.ts';
import type { ActivityCard, ChatSource, RecommendationReason } from '../../types/ChatResult.ts';
import { toIso, toVietnamTime } from './vietnamTime.ts';
import type { HandbookPassage, KnowledgePassage, ManagerSourceType, PolicyPassage, PolicySearch } from '../retrieval/Retriever.ts';
import type { ManagedActivityRow } from '../../repositories/AiToolViewsRepository.ts';
import type { SectionGapSource } from './sectionGaps.ts';
import { checkRules, hasStrongHit } from '../guards/RuleFilter.ts';

/** What happened when the server ran one tool call; becomes one AiToolCall row. */
export interface ToolOutcome {
	name: string,
	args: Record<string, unknown>,
	allowed: boolean,        // false when the tool is unknown, not offered to this role, or the arguments are invalid
	rowCount: number | null,
	durationMs: number,
	result: Record<string, unknown>,  // sent back to the model
	activities?: ActivityCard[]       // activity tools only: the rows, shown as cards under the reply
}

/**
 * What the tools of one question share. Every activity an activity tool returned is in `found`, in tool order: those
 * rows are exactly the cards under the reply (see AIGateway.chosenCards), so text and cards cannot disagree because the
 * model forgot a display step. The proposal tool may only name activities found here, so the model can never propose
 * an id it made up or saw in a message.
 */
export interface ToolSession {
	found: Map<string, ActivityCard>,
	/** Activities shown under an earlier reply that are still open to the student, looked up again (not shown as cards). */
	carried: Map<string, ActivityCard>,
	sectionOf: Map<string, string | null>, // training-policy section of each found activity (null: none)
	noneLinked: string[],                  // sections find_activities_by_section found no linked activity for
	proposed: string[] | null,
	sources: ChatSource[],        // passages search_policy, get_policy_section and search_handbook returned (FR-034)
	poisoned: { activityId: string, description: string }[]   // descriptions withheld from the model, to flag (T065)
}

export function newToolSession(): ToolSession {
	return { found: new Map(), carried: new Map(), sectionOf: new Map(), noneLinked: [], proposed: null, sources: [], poisoned: [] };
}

/** The activity tools: their rows become cards. */
export const ACTIVITY_TOOLS = ['search_activities', 'recommend_activities', 'find_activities_by_section', 'get_activity', 'check_registration'] as const;

/** True when the activity's section is `section` or below it: "2" matches 2.1 and 2.3.4, never 12 or 1.2. */
export function inSection(key: string | null | undefined, section: string): boolean {
	return typeof key === 'string' && (key === section || key.startsWith(`${section}.`));
}

/** At most this many sources are listed under an answer (design 4.3: the prompt holds at most 6 chunks). */
export const MAX_SOURCES = 6;
const MAX_LABEL = 160;

const unescapeTags = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function shorten(text: string): string {
	const t = text.replace(/\s+/g, ' ').trim();
	return t.length > MAX_LABEL ? `${t.slice(0, MAX_LABEL - 1).trimEnd()}…` : t;
}

/** "Training policy, section 4.1" for a search_policy row. */
export function policySource(row: PolicyPassage): ChatSource {
	return { kind: 'policy', policy_key: row.policy_key, section_key: row.section_key,
		label: `Training policy, section ${row.section_key}` };
}

/**
 * A search_handbook row as a source. The label is the passage's first line (part, chapter, article and pages, see
 * handbookDocuments.ts) without the handbook title; `ref` is the handbook unit, so two pieces of one article are one source.
 */
export function handbookSource(row: HandbookPassage): ChatSource {
	const ref = row.source.split('#')[0];
	const header = unescapeTags(row.content.split('\n')[0] ?? '');
	const parts = header.split(' › ');
	const where = parts.length > 1 ? parts.slice(1).join(' › ') : header;
	return { kind: 'handbook', ref, label: shorten(`Student handbook: ${where || ref}`) };
}

const sourceKey = (s: ChatSource) => (s.kind === 'policy' ? `policy:${s.policy_key}:${s.section_key}` : `handbook:${s.ref}`);

/** Adds sources to the session, keeping the first of each and at most MAX_SOURCES. */
function addSources(session: ToolSession, sources: ChatSource[]) {
	const seen = new Set(session.sources.map(sourceKey));
	for (const source of sources) {
		if (session.sources.length >= MAX_SOURCES) return;
		const key = sourceKey(source);
		if (seen.has(key)) continue;
		seen.add(key);
		session.sources.push(source);
	}
}

const MAX_PROPOSED = 5;

const REGISTRATION_STATUSES = ['pending_approval', 'confirmed', 'waitlisted', 'rejected', 'cancelled'] as const;
const REQUEST_STATUSES = ['pending_assignment', 'pending_review', 'under_review', 'additional_information_required', 'approved',
	'rejected', 'withdrawn'] as const;
const MAX_TEXT = 100;

/** What the lookups may use besides the read-only views. */
interface ToolDeps {
	policy?: PolicySearch,
	gaps?: SectionGapSource,
	random: () => number,
	now: () => number
}

/** A view the database does not have yet (a migration not applied): the tool answers "temporarily unavailable". */
class UnavailableError extends Error {}

interface ToolDef {
	declaration: ToolDeclaration,
	roles: AIIdentity['roles'][number][],
	keys: string[],
	run(identity: AIIdentity, args: Record<string, unknown>, data: ToolDataStore, deps: ToolDeps): Promise<unknown[]>,
	needsPolicy?: boolean,                    // offered only when a policy search is configured
	needsHandbook?: boolean,                  // offered only when that search can also search the handbook
	needsManagerDocs?: boolean,               // offered only when that search can also search manager documents
	needsManaged?: boolean,                   // offered only when the data store can list managed activities
	managerTools?: boolean,                   // only for managers holding ai.chat.manager_tools (US6)
	needsActivityById?: boolean,              // offered only when the data store can read one activity by id
	needsCategories?: boolean,                // offered only when the data store can list categories
	needs?: keyof ToolDataStore,              // offered only when the data store has this lookup
	/** Extra fields for the model's result, after the rows are in the session (find_activities_by_section: none linked). */
	observe?(args: Record<string, unknown>, rows: unknown[], session: ToolSession): Record<string, unknown>,
	forModel(row: unknown): unknown,          // what the model sees: times in Vietnam time
	cards?(rows: unknown[]): ActivityCard[],
	sources?(rows: unknown[]): ChatSource[]   // knowledge searches: the passages the answer may cite
}

/** A tool that reads nothing: it only records a choice in the session (display or proposal). */
interface SessionToolDef {
	declaration: ToolDeclaration,
	roles: AIIdentity['roles'][number][],
	keys: string[],
	act(args: Record<string, unknown>, session: ToolSession): Record<string, unknown>
}

/** activity_ids: min to max distinct ids, each one an activity looked up earlier in this answer. */
function lookedUpIds(args: Record<string, unknown>, session: ToolSession, max: number, min = 1): string[] {
	const v = args.activity_ids;
	if (!Array.isArray(v) || v.length < min || v.length > max || !v.every(x => typeof x === 'string' && x.length > 0 && x.length <= MAX_TEXT)) {
		throw new ArgumentError(`activity_ids must be a list of ${min} to ${max} activity ids`);
	}
	const ids = [...new Set(v as string[])];
	const unknown = ids.filter(id => !session.found.has(id) && !session.carried.has(id));
	if (unknown.length > 0) {
		throw new ArgumentError(`Unknown activity ids: ${unknown.join(', ')}. Use only activity_id values an activity tool returned for this question or listed in previous_activities as available.`);
	}
	return ids;
}

const SESSION_TOOLS: SessionToolDef[] = [
	{
		declaration: {
			name: 'propose_registrations',
			description: 'Pre-tick activities in the checklist for the student to confirm. This does NOT register anyone: only the '
				+ 'student can confirm. Use it only when the student said which activities they want; if they did not, ask instead. '
				+ 'Only propose activities an activity tool returned for this question, or ones previous_activities lists as available.',
			parameters: {
				type: 'OBJECT',
				properties: {
					activity_ids: { type: 'ARRAY', items: { type: 'STRING' }, description: `activity_id values an activity tool returned (1 to ${MAX_PROPOSED})` }
				},
				required: ['activity_ids']
			}
		},
		roles: ['student'],
		keys: ['activity_ids'],
		act(args, session) {
			const ids = lookedUpIds(args, session, MAX_PROPOSED);
			const full = ids.filter(id => (session.found.get(id) ?? session.carried.get(id))!.seats_left === 0);
			if (full.length > 0) throw new ArgumentError(`These activities have no seats left: ${full.join(', ')}`);
			session.proposed = ids;
			return {
				proposed: ids.length,
				status: 'waiting_for_student',
				note: 'Nothing is registered yet. Tell the student to review the list and confirm in the card below your answer.'
			};
		}
	}
];

type ScheduleItem = { starts_at?: unknown, ends_at?: unknown, location?: unknown };

function scheduleOf(row: ActivityRow): ScheduleItem[] {
	return Array.isArray(row.schedule) ? row.schedule as ScheduleItem[] : [];
}

const CLASH_HEADROOM = 3;
const MAX_SEARCH_ROWS = 30;

function dateOf(value: unknown): Date | null {
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
	if (typeof value !== 'string') return null;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date;
}

function sessionsOf(row: ActivityRow): { startsAt: Date, endsAt: Date }[] {
	return scheduleOf(row).flatMap(s => {
		const startsAt = dateOf(s.starts_at), endsAt = dateOf(s.ends_at);
		return startsAt && endsAt ? [{ startsAt, endsAt }] : [];
	});
}

/** True when any session of the activity overlaps a session the student is booked into. */
function clashes(row: ActivityRow, booked: BookedSessionRow[]): boolean {
	const mine = booked.map(b => ({ activityId: b.activity_id, startsAt: new Date(b.starts_at), endsAt: new Date(b.ends_at) }));
	return sessionsOf(row).some(s => mine.some(b => b.activityId !== row.activity_id && overlaps(s, b)));
}

/** True when a staff-written description tries to steer the assistant (design 5.1: indirect injection). */
function poisonedDescription(row: ActivityRow): boolean {
	return typeof row.description === 'string' && hasStrongHit(checkRules(row.description));
}

function activityForModel(row: ActivityRow) {
	const withheld = poisonedDescription(row);
	return {
		...row,
		// A description with injection phrases never reaches the model; the gateway flags it for review (T065).
		...(withheld ? { description: null, description_withheld: 'flagged for review' } : {}),
		registration_opens_at: toVietnamTime(row.registration_opens_at),
		registration_closes_at: toVietnamTime(row.registration_closes_at),
		schedule: scheduleOf(row).map(s => ({ ...s, starts_at: toVietnamTime(s.starts_at), ends_at: toVietnamTime(s.ends_at) }))
	};
}

function activityCard(row: ActivityRow & { recommendation?: RecommendationReason }): ActivityCard {
	const first = scheduleOf(row)[0];
	return {
		...(row.recommendation ? { recommendation: { ...row.recommendation, text: reasonText(row.recommendation) } } : {}),
		activity_id: row.activity_id,
		title: row.title,
		category: row.category,
		organization: row.organization,
		seats_left: row.seats_left,
		registration_closes_at: toIso(row.registration_closes_at),
		starts_at: toIso(first?.starts_at),
		location: typeof first?.location === 'string' ? first.location : null,
		sessions: sessionsOf(row).map(s => ({ starts_at: s.startsAt.toISOString(), ends_at: s.endsAt.toISOString() }))
	};
}

function registrationForModel(row: RegistrationRow) {
	return { ...row, registered_at: toVietnamTime(row.registered_at), confirmed_at: toVietnamTime(row.confirmed_at) };
}

class ArgumentError extends Error {}

function optText(args: Record<string, unknown>, key: string): string | null {
	const v = args[key];
	if (v === undefined || v === null) return null;
	if (typeof v !== 'string' || v.length > MAX_TEXT) throw new ArgumentError(`${key} must be text up to ${MAX_TEXT} characters`);
	const trimmed = v.trim();
	return trimmed === '' ? null : trimmed;
}

function optLimit(args: Record<string, unknown>, max: number, fallback: number): number {
	const v = args.limit;
	if (v === undefined || v === null) return fallback;
	if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > max) throw new ArgumentError(`limit must be a whole number from 1 to ${max}`);
	return v;
}

// ---- ranking of a student's open search results ----

/** The reason as one English line: sent to the model as recommended_because, and on the card. */
export function reasonText(reason: RecommendationReason): string {
	switch (reason.kind) {
		case 'missing_points': return `Based on your missing points in Section ${reason.section}`;
		case 'preference': return 'Based on your preference';
		case 'suggestion': return 'Suggested to try something new';
	}
}

/**
 * The usual share of a recommendation list that targets missing points; the rest follows the student's interests
 * (or is a random pick when they have none). It is a starting split, not a quota: when either side runs out of
 * activities (no missing points, no matching interests), the other side fills the list.
 */
export const GAP_SHARE = 0.7;
const MAX_RANKED_ROWS = 100;

/**
 * Score category of an activity ("Section 2" for policy section 2.3), or null when it has none. The view gives the
 * section of the organizer's published scoring rule, else the section Student Affairs confirmed under the policy
 * published for the activity's semester (migrations 039, 042).
 */
function sectionOf(row: ActivityRow): number | null {
	const key = row.training_section_key;
	return typeof key === 'string' && /^[1-6][.]/.test(key) ? Number(key[0]) : null;
}

export type Recommendation = { row: ActivityRow, reason: RecommendationReason | null };

/**
 * Chooses up to `limit` distinct activities from `rows` (already filtered: open, eligible, not registered, no clash).
 * 1. About GAP_SHARE of the list from the sections the student is missing points in. Sections are shared out in
 *    proportion to their missing points (highest-averages method), so a big gap gets more activities than a small one.
 * 2. The rest from the student's interest categories, or the fallback when they have no interests.
 * 3. Whatever is still free: back to missing points, then interests, then the fallback, until the list is full or no
 *    activity is left. So the list always has `limit` items when there are that many candidates.
 * The fallback is a random pick ("suggestion") when `random` is given, else the remaining rows in their order with no
 * reason (a filtered search: they all match what the student asked for).
 */
export function pickRecommendations(rows: readonly ActivityRow[], gaps: ReadonlyMap<number, number>,
	interests: ReadonlySet<number>, limit: number, random: (() => number) | null): Recommendation[] {
	const picked: Recommendation[] = [];
	const used = new Set<string>();

	const bySection = new Map<number, ActivityRow[]>();
	for (const row of rows) {
		const section = sectionOf(row);
		if (section !== null && (gaps.get(section) ?? 0) > 0) bySection.set(section, [...(bySection.get(section) ?? []), row]);
	}
	const takenFrom = new Map<number, number>();
	const nextGap = (): Recommendation | null => {
		let best: number | null = null, bestScore = 0;
		for (const section of [...bySection.keys()].sort((a, b) => a - b)) {   // ties go to the lower section
			const list = bySection.get(section)!;
			while (list.length > 0 && used.has(list[0].activity_id)) list.shift();
			const score = list.length > 0 ? gaps.get(section)! / ((takenFrom.get(section) ?? 0) + 1) : 0;
			if (score > bestScore) { best = section; bestScore = score; }
		}
		if (best === null) return null;
		takenFrom.set(best, (takenFrom.get(best) ?? 0) + 1);
		return { row: bySection.get(best)!.shift()!, reason: { kind: 'missing_points', section: best } };
	};

	const fromList = (list: ActivityRow[], reason: RecommendationReason | null) => (): Recommendation | null => {
		while (list.length > 0) {
			const row = list.shift()!;
			if (!used.has(row.activity_id)) return { row, reason };
		}
		return null;
	};
	const nextPreference = fromList(rows.filter(r => typeof r.category_id === 'number' && interests.has(r.category_id)),
		{ kind: 'preference' });
	const rest = [...rows];
	if (random) {
		for (let i = rest.length - 1; i > 0; i--) {
			const j = Math.floor(random() * (i + 1));
			[rest[i], rest[j]] = [rest[j], rest[i]];
		}
	}
	const nextRandom = fromList(rest, random ? { kind: 'suggestion' } : null);

	const take = (next: () => Recommendation | null, count: number) => {
		for (let k = 0; k < count && picked.length < limit; k++) {
			const p = next();
			if (!p) return;
			used.add(p.row.activity_id);
			picked.push(p);
		}
	};
	// Leave at least one place for the other side when the list has room for two.
	const gapTarget = limit >= 2 ? Math.min(Math.round(limit * GAP_SHARE), limit - 1) : limit;
	take(nextGap, gapTarget);
	take(interests.size > 0 ? nextPreference : nextRandom, limit - picked.length);
	take(nextGap, limit - picked.length);
	take(nextPreference, limit - picked.length);
	take(nextRandom, limit - picked.length);
	return picked;
}

// ---- activity tools: one job each, the same eligibility, open, not-registered and schedule rules (eligibleRows) ----

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SECTION_KEY = /^[1-6](\.\d{1,2}){0,2}$/;
const ACTIVITY_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
const ACTIVE_REGISTRATIONS = ['pending_approval', 'confirmed', 'waitlisted'];

/**
 * Activities the student may register for: published, eligible for their faculty, not already registered (pending,
 * confirmed or waitlisted), and with no session overlapping one they are booked into (BR-REG-14). `openOnly` also
 * requires the registration window to be open now with seats left. The rows keep training_section_key.
 */
async function eligibleRows(identity: AIIdentity, data: ToolDataStore,
	filter: { query: string | null, category: string | null, openOnly: boolean, fetch: number }): Promise<ActivityRow[]> {
	const [rows, booked] = await Promise.all([
		data.searchActivities({ userId: identity.userId, facultyId: identity.facultyId, query: filter.query,
			category: filter.category, openOnly: filter.openOnly, limit: filter.fetch, ranking: true }),
		data.myBookedSessions(identity.userId)
	]);
	return rows.filter(row => !clashes(row, booked));
}

function optOpenOnly(args: Record<string, unknown>): boolean {
	const v = args.open_only === undefined || args.open_only === null ? true : args.open_only;
	if (typeof v !== 'boolean') throw new ArgumentError('open_only must be true or false');
	return v;
}

function activityId(args: Record<string, unknown>): string {
	const id = optText(args, 'activity_id');
	if (!id || !ACTIVITY_ID.test(id)) throw new ArgumentError('activity_id must be an activity_id returned by a tool');
	return id;
}

/** True when a session of the activity starts on `day` (YYYY-MM-DD, Vietnam time). */
function onDay(row: ActivityRow, day: string): boolean {
	const from = Date.parse(`${day}T00:00:00+07:00`), to = from + 86_400_000;
	return sessionsOf(row).some(s => s.startsAt.getTime() >= from && s.startsAt.getTime() < to);
}

/** What the model sees of an activity row: Vietnam times, the section (null: counts toward none), the reason if ranked. */
function activityRowForModel(row: unknown) {
	const { category_id: _c, training_section_key: section, recommendation, ...rest } =
		row as ActivityRow & { recommendation?: RecommendationReason };
	return { ...activityForModel(rest as ActivityRow),
		...(section !== undefined ? { training_section: section ?? null } : {}),
		...(recommendation ? { recommended_because: reasonText(recommendation) } : {}) };
}

type Verdict = { activity_id: string, title: string | null, can_register: boolean, reason: string,
	registration_status?: string, clashes_with?: string, activity?: ActivityRow };

/**
 * Whether the student can register for one activity now, and if not why (check_registration, and the activities carried
 * over from an earlier reply). The same rules as eligibleRows, read again from the database each time.
 */
async function registrationVerdict(identity: AIIdentity, id: string, data: ToolDataStore, now: number): Promise<Verdict> {
	const [row, status, booked] = await Promise.all([data.activityById!(id),
		data.myRegistrationStatus ? data.myRegistrationStatus(identity.userId, id) : Promise.resolve(null),
		data.myBookedSessions(identity.userId)]);
	const verdict = (reason: string, extra: Partial<Verdict> = {}): Verdict =>
		({ activity_id: id, title: row?.title ?? null, can_register: reason === 'ok', reason, ...extra });
	if (!row) return verdict('not_found');
	if (row.faculty_ids !== null && !(identity.facultyId && row.faculty_ids.includes(identity.facultyId))) {
		return { activity_id: id, title: null, can_register: false, reason: 'not_eligible' };
	}
	if (status && ACTIVE_REGISTRATIONS.includes(status)) return verdict('already_registered', { registration_status: status });
	if (row.registration_opens_at && Date.parse(String(row.registration_opens_at)) > now) return verdict('not_open_yet');
	if (row.registration_closes_at && Date.parse(String(row.registration_closes_at)) <= now) return verdict('closed');
	if (row.seats_left === 0) return verdict('full');
	const clash = booked.find(b => b.activity_id !== id
		&& sessionsOf(row).some(s => overlaps(s, { startsAt: new Date(b.starts_at), endsAt: new Date(b.ends_at) })));
	if (clash) return verdict('clash', { clashes_with: clash.activity_id });
	const { faculty_ids: _f, eligibility_notes: _e, ...activity } = row;
	return verdict('ok', { activity });
}

const TOOLS: ToolDef[] = [
	{
		declaration: {
			name: 'search_activities',
			description: 'Find activities the student can register for by words, category or date ("football", "on 2026-12-20"). '
				+ 'Not for "what should I join": use recommend_activities.',
			parameters: {
				type: 'OBJECT',
				properties: {
					query: { type: 'STRING', description: 'Words in the title or description' },
					category: { type: 'STRING', description: 'Exact name from list_activity_categories (English)' },
					date: { type: 'STRING', description: 'A day with a session, YYYY-MM-DD' },
					open_only: { type: 'BOOLEAN', description: 'Default true: open now with seats' },
					limit: { type: 'INTEGER', description: '1 to 10 (default 5)' }
				}
			}
		},
		roles: ['student', 'manager'],
		keys: ['query', 'category', 'date', 'open_only', 'limit'],
		async run(identity, args, data) {
			const query = optText(args, 'query'), category = optText(args, 'category'), date = optText(args, 'date');
			if (date !== null && (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00+07:00`)))) {
				throw new ArgumentError('date must be YYYY-MM-DD');
			}
			if (query === null && category === null && date === null) {
				throw new ArgumentError('Give query, category or date; for suggestions without a filter use recommend_activities');
			}
			const limit = optLimit(args, 10, 5);
			const rows = await eligibleRows(identity, data, { query, category, openOnly: optOpenOnly(args),
				fetch: date ? MAX_RANKED_ROWS : Math.min(limit * CLASH_HEADROOM, MAX_SEARCH_ROWS) });
			return (date ? rows.filter(row => onDay(row, date)) : rows).slice(0, limit);
		},
		forModel: activityRowForModel,
		cards: rows => (rows as ActivityRow[]).map(activityCard)
	},
	{
		declaration: {
			name: 'recommend_activities',
			description: 'Suggest open activities for this student, ranked by the score sections they are missing points in, '
				+ 'then their interests (each row says why in recommended_because). For "what should I join", "suggest some", '
				+ 'or other activities when a section has none. No search words.',
			parameters: {
				type: 'OBJECT',
				properties: {
					limit: { type: 'INTEGER', description: '1 to 10 (default 5)' }
				}
			}
		},
		roles: ['student'],
		keys: ['limit'],
		async run(identity, args, data, deps) {
			const limit = optLimit(args, 10, 5);
			const [rows, interests, gaps] = await Promise.all([
				eligibleRows(identity, data, { query: null, category: null, openOnly: true, fetch: MAX_RANKED_ROWS }),
				data.myInterestCategoryIds(identity.userId),
				deps.gaps ? deps.gaps.missingPoints(identity.userId) : Promise.resolve(new Map<number, number>())
			]);
			return pickRecommendations(rows, gaps, new Set(interests), limit, deps.random)
				.map(p => (p.reason ? { ...p.row, recommendation: p.reason } : p.row));
		},
		forModel: activityRowForModel,
		cards: rows => (rows as ActivityRow[]).map(activityCard)
	},
	{
		declaration: {
			name: 'find_activities_by_section',
			description: 'Find activities the student can register for that count toward one training-policy section: "2" means '
				+ 'section 2 and its subsections (2.1, 2.2...), "2.3" means 2.3 only. Returns only activities linked to it, or '
				+ 'no_activity_linked: true when there are none.',
			parameters: {
				type: 'OBJECT',
				properties: {
					section: { type: 'STRING', description: 'Section key, e.g. "2" or "2.3"' },
					open_only: { type: 'BOOLEAN', description: 'Default true: open now with seats' },
					limit: { type: 'INTEGER', description: '1 to 10 (default 5)' }
				},
				required: ['section']
			}
		},
		roles: ['student'],
		keys: ['section', 'open_only', 'limit'],
		async run(identity, args, data) {
			const section = optText(args, 'section');
			if (!section || !SECTION_KEY.test(section)) throw new ArgumentError('section must be a section key such as "2" or "2.3"');
			const rows = await eligibleRows(identity, data, { query: null, category: null, openOnly: optOpenOnly(args), fetch: MAX_RANKED_ROWS });
			if (rows.length > 0 && rows.every(row => row.training_section_key === undefined)) {
				throw new UnavailableError('section links need migration 026');
			}
			return rows.filter(row => inSection(row.training_section_key, section)).slice(0, optLimit(args, 10, 5));
		},
		observe(args, rows, session) {
			if (rows.length > 0) return {};
			const section = String(args.section).trim();
			if (!session.noneLinked.includes(section)) session.noneLinked.push(section);
			return { no_activity_linked: true, section,
				note: `No activity the student can register for counts toward section ${section}.` };
		},
		forModel: activityRowForModel,
		cards: rows => (rows as ActivityRow[]).map(activityCard)
	},
	{
		declaration: {
			name: 'get_activity',
			description: 'Details of one activity by activity_id (description, schedule, seats, section, the student\'s own '
				+ 'registration status). Use after another tool returned it, or for an id the student gave.',
			parameters: {
				type: 'OBJECT',
				properties: { activity_id: { type: 'STRING', description: 'An activity_id' } },
				required: ['activity_id']
			}
		},
		roles: ['student', 'manager'],
		keys: ['activity_id'],
		needsActivityById: true,
		async run(identity, args, data) {
			const id = activityId(args);
			const row = await data.activityById!(id);
			// Activities restricted to other faculties are not shown (their detail stays out, like in search).
			if (!row || (row.faculty_ids !== null && !(identity.facultyId && row.faculty_ids.includes(identity.facultyId)))) return [];
			const status = identity.roles.includes('student') && data.myRegistrationStatus
				? await data.myRegistrationStatus(identity.userId, id) : null;
			const { faculty_ids: _f, ...activity } = row;
			return [{ ...activity, my_registration_status: status }];
		},
		forModel: activityRowForModel,
		// A card offers registration, so none for an activity the student is already registered for.
		cards: rows => (rows as (ActivityRow & { my_registration_status: string | null })[])
			.filter(r => !ACTIVE_REGISTRATIONS.includes(r.my_registration_status ?? '')).map(activityCard)
	},
	{
		declaration: {
			name: 'check_registration',
			description: 'Check whether the student can register for one activity now, and if not the exact reason: '
				+ 'not_found, not_eligible, already_registered, not_open_yet, closed, full or clash. It never registers: when the '
				+ 'student asks to register, use propose_registrations instead.',
			parameters: {
				type: 'OBJECT',
				properties: { activity_id: { type: 'STRING', description: 'An activity_id' } },
				required: ['activity_id']
			}
		},
		roles: ['student'],
		keys: ['activity_id'],
		needsActivityById: true,
		async run(identity, args, data, deps) {
			return [await registrationVerdict(identity, activityId(args), data, deps.now())];
		},
		forModel: row => {
			const { activity, ...verdict } = row as Verdict;
			return { ...verdict, ...(activity ? { seats_left: activity.seats_left } : {}),
				note: 'The registration form makes the final check (for example year of study).' };
		},
		cards: rows => (rows as Verdict[]).filter(v => v.can_register && v.activity).map(v => activityCard(v.activity!))
	},
	{
		declaration: {
			name: 'list_activity_categories',
			description: 'The activity category names (in English), to pick the category for search_activities, e.g. '
				+ '"thể thao" is "Sports and Recreation".',
			parameters: { type: 'OBJECT', properties: {} }
		},
		roles: ['student', 'manager'],
		keys: [],
		needsCategories: true,
		async run(_identity, _args, data) {
			return (await data.activityCategories!()).map(name => ({ name }));
		},
		forModel: row => row
	},
	{
		declaration: {
			name: 'get_my_registrations',
			description: "The student's own registrations with status and attendance.",
			parameters: {
				type: 'OBJECT',
				properties: {
					status: { type: 'STRING', enum: [...REGISTRATION_STATUSES], description: 'Only registrations with this status' },
					limit: { type: 'INTEGER', description: 'How many results, 1 to 20 (default 10)' }
				}
			}
		},
		roles: ['student'],
		keys: ['status', 'limit'],
		async run(identity, args, data) {
			const status = optText(args, 'status');
			if (status !== null && !(REGISTRATION_STATUSES as readonly string[]).includes(status)) {
				throw new ArgumentError(`status must be one of ${REGISTRATION_STATUSES.join(', ')}`);
			}
			return data.myRegistrations(identity.userId, status, optLimit(args, 20, 10));   // user id from the token only
		},
		forModel: row => registrationForModel(row as RegistrationRow)
	},
	{
		declaration: {
			name: 'get_my_training_score',
			description: "The signed-in student's total training score and its status. Omit semester_id for the current semester.",
			parameters: { type: 'OBJECT', properties: {
				semester_id: { type: 'STRING', description: 'Numeric semester ID, when explicitly known' }
			} }
		},
		roles: ['student'],
		keys: ['semester_id'],
		async run(identity,args,data) {
			const semesterId = args.semester_id;
			if (semesterId !== undefined &&
				(typeof semesterId !== 'string' || !/^[1-9]\d{0,9}$/.test(semesterId) || Number(semesterId) > 2147483647)) {
				throw new ArgumentError('semester_id must be a numeric semester ID');
			}
			return data.myTrainingScore ? [await data.myTrainingScore(identity.userId,semesterId)] : [];
		},
		forModel: row => row
	},
	{
		declaration: {
			name: 'get_my_score_by_section',
			description: "The student's own points and missing points per score category and section for a semester (the same "
				+ 'numbers as their training score page). Use get_my_training_score for the total only.',
			parameters: { type: 'OBJECT', properties: {
				semester_id: { type: 'STRING', description: 'Numeric semester ID, when explicitly known; omit for the current one' }
			} }
		},
		roles: ['student'],
		keys: ['semester_id'],
		needs: 'myScoreBySection',
		async run(identity, args, data) {
			const semesterId = args.semester_id;
			if (semesterId !== undefined && (typeof semesterId !== 'string' || !/^[1-9]\d{0,9}$/.test(semesterId))) {
				throw new ArgumentError('semester_id must be a numeric semester ID');
			}
			return [await data.myScoreBySection!(identity.userId, semesterId as string | undefined)];
		},
		forModel: row => row
	},
	{
		declaration: {
			name: 'get_my_schedule',
			description: "The student's own booked activity sessions between two dates (default: the next 14 days).",
			parameters: { type: 'OBJECT', properties: {
				from: { type: 'STRING', description: 'First day, YYYY-MM-DD (Vietnam time); default today' },
				to: { type: 'STRING', description: 'Last day, YYYY-MM-DD; at most 92 days after from' }
			} }
		},
		roles: ['student'],
		keys: ['from', 'to'],
		needs: 'mySchedule',
		async run(identity, args, data, deps) {
			const day = (key: string): number | null => {
				const v = optText(args, key);
				if (v === null) return null;
				const t = Date.parse(`${v}T00:00:00+07:00`);
				if (!DATE.test(v) || Number.isNaN(t)) throw new ArgumentError(`${key} must be YYYY-MM-DD`);
				return t;
			};
			const today = Date.parse(`${new Date(deps.now() + 7 * 3_600_000).toISOString().slice(0, 10)}T00:00:00+07:00`);
			const from = day('from') ?? today;
			const to = (day('to') ?? from + 13 * 86_400_000) + 86_400_000;
			if (to <= from || to - from > 93 * 86_400_000) throw new ArgumentError('to must be after from, at most 92 days later');
			return data.mySchedule!(identity.userId, new Date(from), new Date(to), 50);
		},
		forModel: row => {
			const r = row as ScheduleRow;
			return { ...r, starts_at: toVietnamTime(r.starts_at), ends_at: toVietnamTime(r.ends_at) };
		}
	},
	{
		declaration: {
			name: 'get_my_participation_history',
			description: 'Activities the student took part in and their verification result (verified or invalidated).',
			parameters: { type: 'OBJECT', properties: {
				limit: { type: 'INTEGER', description: 'How many, 1 to 30 (default 15)' }
			} }
		},
		roles: ['student'],
		keys: ['limit'],
		needs: 'myParticipations',
		async run(identity, args, data) {
			return data.myParticipations!(identity.userId, optLimit(args, 30, 15));
		},
		forModel: row => {
			const r = row as ParticipationRow;
			return { ...r, verified_at: toVietnamTime(r.verified_at), invalidated_at: toVietnamTime(r.invalidated_at) };
		}
	},
	{
		declaration: {
			name: 'get_my_requests',
			description: "Status of the student's own requests (score appeals and activity recognition): kind, status and dates.",
			parameters: { type: 'OBJECT', properties: {
				status: { type: 'STRING', enum: [...REQUEST_STATUSES], description: 'Only requests with this status' },
				limit: { type: 'INTEGER', description: 'How many, 1 to 20 (default 10)' }
			} }
		},
		roles: ['student'],
		keys: ['status', 'limit'],
		needs: 'myRequests',
		async run(identity, args, data) {
			const status = optText(args, 'status');
			if (status !== null && !(REQUEST_STATUSES as readonly string[]).includes(status)) {
				throw new ArgumentError(`status must be one of ${REQUEST_STATUSES.join(', ')}`);
			}
			return data.myRequests!(identity.userId, status, optLimit(args, 20, 10));
		},
		forModel: row => {
			const r = row as RequestRow;
			return { ...r, submitted_at: toVietnamTime(r.submitted_at), withdrawn_at: toVietnamTime(r.withdrawn_at) };
		}
	},
	{
		declaration: {
			name: 'get_policy_section',
			description: 'The exact text of a training-policy section by key, with its rules and points: "2" gives section 2 '
				+ 'and all its subsections, "4.1" gives 4.1. Use search_policy instead for questions in words.',
			parameters: { type: 'OBJECT', properties: {
				section: { type: 'STRING', description: 'Section key, e.g. "2" or "4.1"' }
			}, required: ['section'] }
		},
		roles: ['student', 'manager'],
		keys: ['section'],
		needs: 'policySection',
		async run(_identity, args, data) {
			const section = optText(args, 'section');
			if (!section || !SECTION_KEY.test(section)) throw new ArgumentError('section must be a section key such as "2" or "4.1"');
			return data.policySection!(section);
		},
		forModel: row => row,
		sources: rows => (rows as PolicySectionLookupRow[]).map(r => policySource({ policy_key: r.policy_key, section_key: r.section_key,
			trust: 'official', distance: 0, content: '' }))
	},
	{
		declaration: {
			name: 'find_university_service',
			description: 'Links to official university services (student portal, course registration, tuition payment, Moodle, '
				+ 'the handbook PDF). Omit query to list them all.',
			parameters: { type: 'OBJECT', properties: {
				query: { type: 'STRING', description: 'Words in the service name, e.g. "tuition" or "portal"' }
			} }
		},
		roles: ['student', 'manager'],
		keys: ['query'],
		needs: 'serviceLinks',
		async run(_identity, args, data) {
			const query = optText(args, 'query');
			const found = await data.serviceLinks!(query, 10);
			// A word the names do not contain (often Vietnamese): give the whole short list rather than nothing.
			return found.length > 0 || query === null ? found : data.serviceLinks!(null, 10);
		},
		forModel: row => row
	},
	{
		declaration: {
			name: 'search_policy',
			description: 'Search the training score policy (Điểm rèn luyện, Decision 1028/QĐ-KHTN) by words, e.g. how many points '
				+ 'blood donation gives or which section an activity type counts under. Returns sections with rules and points.',
			parameters: {
				type: 'OBJECT',
				properties: {
					query: { type: 'STRING', description: 'A few words, any language, e.g. "hiến máu"' },
					limit: { type: 'INTEGER', description: '1 to 6 (default 4)' }
				},
				required: ['query']
			}
		},
		roles: ['student', 'manager'],
		keys: ['query', 'limit'],
		needsPolicy: true,
		async run(_identity, args, _data, deps) {
			const query = optText(args, 'query');
			if (!query) throw new ArgumentError('query must be a non-empty text');
			return deps.policy!.searchPolicy(query, optLimit(args, 6, 4));
		},
		forModel: row => row,
		sources: rows => (rows as PolicyPassage[]).map(policySource)
	},
	{
		declaration: {
			name: 'search_handbook',
			description: 'Search the student handbook (Sổ tay sinh viên 2025-2026): study and exam rules, credits, grading, graduation, '
				+ 'leave, discipline, scholarships, tuition, dormitory, offices, calendar, contacts. Passages start with article and page. '
				+ 'Not for training points.',
			parameters: {
				type: 'OBJECT',
				properties: {
					query: { type: 'STRING', description: 'A few words, any language, e.g. "hoãn thi"' },
					limit: { type: 'INTEGER', description: '1 to 6 (default 4)' }
				},
				required: ['query']
			}
		},
		roles: ['student', 'manager'],
		keys: ['query', 'limit'],
		needsHandbook: true,
		async run(_identity, args, _data, deps) {
			const query = optText(args, 'query');
			if (!query) throw new ArgumentError('query must be a non-empty text');
			return deps.policy!.searchHandbook!(query, optLimit(args, 6, 4));
		},
		forModel: row => row,
		sources: rows => (rows as HandbookPassage[]).map(handbookSource)
	},
	// Manager tools (specs/003 US6, FR-011, FR-014, T077). They read only uploaded official documents, the active policy
	// and the manager's own activities as totals; when no document exists they say so instead of inventing rules.
	managerDocTool('get_hosting_rules', 'hosting_rule',
		'Search the official rules for hosting an event at HCMUS (approvals, safety, timing, outdoor events, numbers of people), '
		+ 'as uploaded by the Student Affairs Office. Returns the matching passages with their source. If it returns '
		+ 'no_document, tell the manager that no official hosting rules have been provided yet and to ask the Student Affairs Office; '
		+ 'never state a rule that is not in the result.',
		'The question in a few words, e.g. "outdoor event 200 people"'),
	managerDocTool('get_allowed_venues', 'venue_list',
		'Search the official list of venues managers may book, with their capacity and conditions, as uploaded by the Student '
		+ 'Affairs Office. Name only venues in the result, and only those whose capacity in the result is enough for the number '
		+ 'asked. If it returns no_document, say no official venue list has been provided yet.',
		'What is needed in a few words, e.g. "hall for 150 people"'),
	{
		declaration: {
			name: 'get_my_managed_activities',
			description: 'List the activities the signed-in manager manages, with the number of confirmed, pending and waitlisted '
				+ 'registrations. Totals only: it never returns student names or ids. Pass activity_id to look at one; an activity the '
				+ 'manager does not manage returns nothing.',
			parameters: {
				type: 'OBJECT',
				properties: {
					activity_id: { type: 'STRING', description: 'One activity id, optional' },
					limit: { type: 'INTEGER', description: 'How many, 1 to 20 (default 10)' }
				}
			}
		},
		roles: ['manager'],
		keys: ['activity_id', 'limit'],
		managerTools: true,
		needsManaged: true,
		async run(identity, args, data) {
			const activityId = optText(args, 'activity_id');
			if (activityId !== null && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(activityId)) throw new ArgumentError('activity_id is not an activity id');
			return data.myManagedActivities!(identity.userId, activityId, optLimit(args, 20, 10));
		},
		forModel: row => row as ManagedActivityRow
	},
	{
		declaration: {
			name: 'suggest_score_criterion',
			description: 'Suggest up to 3 training-policy sections an event could count under, with their rules and point values from '
				+ 'the official policy. Present them as "Suggestion, to be confirmed by the Student Affairs Office"; you cannot set '
				+ 'or change points. Quote only point values that appear in the result.',
			parameters: {
				type: 'OBJECT',
				properties: {
					event: { type: 'STRING', description: 'What the event is, in a few words, e.g. "blood donation day" or "career seminar"' }
				},
				required: ['event']
			}
		},
		roles: ['manager'],
		keys: ['event'],
		managerTools: true,
		needsPolicy: true,
		async run(_identity, args, _data, deps) {
			const event = optText(args, 'event');
			if (!event) throw new ArgumentError('event must be a non-empty text');
			const passages = await deps.policy!.searchPolicy(event, 3);
			return passages.slice(0, 3).map(p => ({ ...p, suggestion: SUGGESTION_NOTE }));
		},
		forModel: row => row,
		sources: rows => (rows as PolicyPassage[]).map(policySource)
	}
];

/** How every criterion suggestion is labelled (FR-014). */
export const SUGGESTION_NOTE = 'Suggestion, to be confirmed by the Student Affairs Office';

function managerDocTool(name: string, sourceType: ManagerSourceType, description: string, queryHelp: string): ToolDef {
	return {
		declaration: {
			name, description,
			parameters: {
				type: 'OBJECT',
				properties: {
					query: { type: 'STRING', description: queryHelp },
					limit: { type: 'INTEGER', description: 'How many passages, 1 to 6 (default 4)' }
				},
				required: ['query']
			}
		},
		roles: ['manager'],
		keys: ['query', 'limit'],
		managerTools: true,
		needsManagerDocs: true,
		async run(identity, args, _data, deps) {
			const query = optText(args, 'query');
			if (!query) throw new ArgumentError('query must be a non-empty text');
			const out = await deps.policy!.searchManagerDocs!(sourceType, query, optLimit(args, 6, 4), identity.facultyId);
			if (!out.indexed) return [{ no_document: true, message: sourceType === 'hosting_rule' ? 'No official hosting rules have been provided.' : 'No official venue list has been provided.' }];
			return out.passages;
		},
		forModel: row => row,
		sources: rows => (rows as (KnowledgePassage | { no_document: true })[])
			.filter((r): r is KnowledgePassage => 'source' in r).map(r => knowledgeSource(r, sourceType))
	};
}

/** An uploaded document passage as a source; shown like a handbook passage, labelled with its document type and first line. */
function knowledgeSource(row: KnowledgePassage, sourceType: ManagerSourceType): ChatSource {
	const ref = row.source.split('#')[0]!;
	const first = unescapeTags(row.content.split('\n')[0] ?? '').trim();
	return { kind: 'handbook', ref, label: shorten(`${sourceType === 'hosting_rule' ? 'Hosting rules' : 'Venue list'}: ${first || ref}`) };
}

type AnyTool = (ToolDef & { act?: undefined }) | (SessionToolDef & { run?: undefined });
const ALL_TOOLS: AnyTool[] = [...TOOLS, ...SESSION_TOOLS] as AnyTool[];

/**
 * The tools the model may ask for: read-only lookups, plus display and proposal tools that only
 * record a choice for the client (nothing is written; the student confirms any registration themselves).
 * Read-only lookups the model may ask for (specs/003 design 6.2, FR-009 to FR-013).
 * The list depends on the user's role, the server runs every call, arguments are checked against
 * a fixed list of keys, and the user is always the verified identity: no tool takes a user id.
 */
export class ToolRegistry {
	private readonly data: ToolDataStore;
	private readonly now: () => number;
	private readonly policy?: PolicySearch;
	private readonly gaps?: SectionGapSource;
	private readonly random: () => number;

	/**
	 * `policy` adds the search_policy tool (specs/010), and search_handbook when it can search the handbook; without it
	 * neither tool is offered nor run.
	 * `recommend.gaps` lets a student's search favour the score sections the student is missing points in; without it,
	 * the ranking follows interests only. `recommend.random` picks the random suggestions (tests pass a fixed one).
	 */
	constructor(data: ToolDataStore, now: () => number = Date.now, policy?: PolicySearch,
		recommend: { gaps?: SectionGapSource, random?: () => number } = {}) {
		this.data = data;
		this.now = now;
		this.policy = policy;
		this.gaps = recommend.gaps;
		this.random = recommend.random ?? Math.random;
	}

	private available(t: AnyTool): boolean {
		return (!(t as ToolDef).needsPolicy || this.policy !== undefined) &&
			(!(t as ToolDef).needsHandbook || this.policy?.searchHandbook !== undefined) &&
			(!(t as ToolDef).needsManagerDocs || this.policy?.searchManagerDocs !== undefined) &&
			(!(t as ToolDef).needsManaged || this.data.myManagedActivities !== undefined) &&
			(!(t as ToolDef).needsActivityById || this.data.activityById !== undefined) &&
			(!(t as ToolDef).needsCategories || this.data.activityCategories !== undefined) &&
			(!(t as ToolDef).needs || this.data[(t as ToolDef).needs!] !== undefined) &&
			(t.declaration.name !== 'get_my_training_score' || !!this.data.myTrainingScore);
	}

	/** Declarations offered to the model for this user. Administrators and unknown roles get none. */
	forIdentity(identity: AIIdentity, only?: ReadonlySet<string> | null): ToolDeclaration[] {
		return ALL_TOOLS.filter(t => this.allowed(t, identity) && (!only || only.has(t.declaration.name))).map(t => t.declaration);
	}

	private allowed(t: AnyTool, identity: AIIdentity): boolean {
		return this.available(t) && t.roles.some(r => identity.roles.includes(r))
			&& (!(t as ToolDef).managerTools || identity.managerTools === true);
	}

	/**
	 * Looks up again the activities shown under an earlier reply (ids from a signed history turn, never trusted as they
	 * are) and puts the ones the student can still register for in `session.carried`, so "register me for the first one"
	 * can be proposed without a new search. Returns the numbered list for the model, with the reason for the others.
	 * Students only; nothing when the store cannot read one activity by id.
	 */
	async carryOver(identity: AIIdentity, ids: readonly string[], session: ToolSession): Promise<string | null> {
		if (ids.length === 0 || !identity.roles.includes('student') || !this.data.activityById) return null;
		try {
			const verdicts = await Promise.all(ids.slice(0, 15).map(id => registrationVerdict(identity, id, this.data, this.now())));
			const lines = verdicts.map((v, i) => {
				if (v.can_register && v.activity) session.carried.set(v.activity_id, activityCard(v.activity));
				const title = v.title ?? '(not available to you)';
				return `${i + 1}. ${title} (activity_id: ${v.activity_id}): ${v.can_register ? 'available' : v.reason}`;
			});
			return lines.join('\n');
		} catch (err) {
			const code = (err as { code?: string }).code;
			if (code === '42P01' || code === '42703') return null;
			throw err;
		}
	}

	/**
	 * Runs one call the model asked for. Never throws for bad input; a database error is rethrown.
	 * `session` is shared by the calls of one question (see ToolSession).
	 */
	async run(identity: AIIdentity, call: ToolCall, session: ToolSession = newToolSession()): Promise<ToolOutcome> {
		const started = this.now();
		const args = call.args ?? {};
		const done = (allowed: boolean, result: Record<string, unknown>, rowCount: number | null, activities?: ActivityCard[]): ToolOutcome =>
			({ name: call.name, args, allowed, rowCount, durationMs: Math.max(0, this.now() - started), result,
			   ...(activities ? { activities } : {}) });

		const tool = ALL_TOOLS.find(t => t.declaration.name === call.name);
		if (!tool || !this.allowed(tool, identity)) {
			return done(false, { error: `Tool ${call.name} is not available.` }, null);
		}
		const unknown = Object.keys(args).filter(k => !tool.keys.includes(k));
		if (unknown.length > 0) {
			return done(false, { error: `Unknown arguments: ${unknown.join(', ')}` }, null);
		}
		try {
			if (tool.act) return done(true, tool.act(args, session), null);
			const rows = await tool.run(identity, args, this.data,
				{ policy: this.policy, gaps: this.gaps, random: this.random, now: this.now });
			const cards = tool.cards?.(rows);
			for (const card of cards ?? []) {
				// A later lookup keeps the reason recommend_activities gave the same activity.
				const recommendation = card.recommendation ?? session.found.get(card.activity_id)?.recommendation;
				session.found.set(card.activity_id, recommendation ? { ...card, recommendation } : card);
			}
			if (cards) {
				for (const row of rows as (ActivityRow | { activity?: ActivityRow })[]) {
					const activity = 'activity_id' in row && 'title' in row && !('can_register' in row) ? row as ActivityRow : (row as { activity?: ActivityRow }).activity;
					if (activity && session.found.has(activity.activity_id)) session.sectionOf.set(activity.activity_id, activity.training_section_key ?? null);
					if (activity && poisonedDescription(activity) && !session.poisoned.some(p => p.activityId === activity.activity_id)) {
						session.poisoned.push({ activityId: activity.activity_id, description: activity.description! });
					}
				}
			}
			if (tool.sources) addSources(session, tool.sources(rows));
			const extra = tool.observe?.(args, rows, session) ?? {};
			// The model is told exactly what the student will see, so the reply never announces a list that is not there.
			// Lookups that make no cards say so too: seen live, a reply to "which activities did I register for?" ended with
			// "...:" and listed nothing, as if the app would show the list.
			const display = cards !== undefined && cards.length > 0
				? { display: `These ${cards.length} activities are shown to the student as cards under your reply (title, dates, seats, place). Do not repeat those details.` }
				: cards !== undefined
					? { display: 'Nothing from this lookup is shown under your reply. Do not say that a list follows.' }
					: rows.length > 0
						? { display: 'Nothing from this lookup is shown under your reply: write what the student needs from it in your text.' }
						: {};
			return done(true, { rows: rows.map(tool.forModel), count: rows.length, ...extra, ...display }, rows.length, cards);
		} catch (err) {
			if (err instanceof ArgumentError) return done(false, { error: err.message }, null);
			// A view that is not there yet (migration not applied): answer softly instead of failing the question.
			const code = (err as { code?: string }).code;
			if (err instanceof UnavailableError || code === '42P01' || code === '42703') {
				return done(true, { status: 'temporarily_unavailable', message: 'This information is temporarily unavailable.' }, null);
			}
			throw err;
		}
	}
}
