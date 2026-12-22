import type { ToolCall, ToolDeclaration } from '../../clients/LLMClient.ts';
import type { ActivityRow, BookedSessionRow, RegistrationRow, ToolDataStore } from '../../repositories/AiToolViewsRepository.ts';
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
	activities?: ActivityCard[]       // search_activities only: the rows as cards the reply can link to
}

/**
 * What the tools of one question share: the activities looked up so far, the ones the model chose to show,
 * and the registrations it proposed. Display and proposal tools may only name activities found here,
 * so the model can never show or propose an id it made up or saw in a message.
 */
export interface ToolSession {
	found: Map<string, ActivityCard>,
	openFound: string[],          // ids from searches for open activities, in ranking order (fallback cards, see AIGateway)
	shown: string[],
	shownChosen: boolean,         // show_activities was called, even with an empty list ("I looked, none fit")
	proposed: string[] | null,
	sources: ChatSource[],        // passages search_policy and search_handbook returned, without duplicates (FR-034)
	poisoned: { activityId: string, description: string }[]   // descriptions withheld from the model, to flag (T065)
}

export function newToolSession(): ToolSession {
	return { found: new Map(), openFound: [], shown: [], shownChosen: false, proposed: null, sources: [], poisoned: [] };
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

const MAX_SHOWN = 10;
const MAX_PROPOSED = 5;

const REGISTRATION_STATUSES = ['pending_approval', 'confirmed', 'waitlisted', 'rejected', 'cancelled'] as const;
const MAX_TEXT = 100;

/** What the lookups may use besides the read-only views. */
interface ToolDeps {
	policy?: PolicySearch,
	gaps?: SectionGapSource,
	random: () => number
}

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
	const unknown = ids.filter(id => !session.found.has(id));
	if (unknown.length > 0) {
		throw new ArgumentError(`Unknown activity ids: ${unknown.join(', ')}. Use only activity_id values returned by search_activities for this question.`);
	}
	return ids;
}

const SESSION_TOOLS: SessionToolDef[] = [
	{
		declaration: {
			name: 'show_activities',
			description: 'Show activities under your answer as a checklist the student can tick to register, each with a View link. '
				+ 'Call it every time search_activities returned rows, with the activity_id values of every activity you mention, '
				+ 'or with an empty list when none of them fit the question. '
				+ 'Then keep your text short: the list already shows title, category, seats, dates and place.',
			parameters: {
				type: 'OBJECT',
				properties: {
					activity_ids: { type: 'ARRAY', items: { type: 'STRING' }, description: `activity_id values from search_activities, in the order to show them (at most ${MAX_SHOWN}); an empty list means none fit` }
				},
				required: ['activity_ids']
			}
		},
		roles: ['student', 'manager'],
		keys: ['activity_ids'],
		act(args, session) {
			const ids = lookedUpIds(args, session, MAX_SHOWN, 0);
			session.shownChosen = true;
			session.shown = [...new Set([...session.shown, ...ids])].slice(0, MAX_SHOWN);
			return { shown: ids.length };
		}
	},
	{
		declaration: {
			name: 'propose_registrations',
			description: 'Pre-tick activities in the checklist for the student to confirm. This does NOT register anyone: only the '
				+ 'student can confirm. Use it only when the student said which activities they want; if they did not, ask or use '
				+ 'show_activities instead. Only propose activities from search_activities that are open and have seats.',
			parameters: {
				type: 'OBJECT',
				properties: {
					activity_ids: { type: 'ARRAY', items: { type: 'STRING' }, description: `activity_id values from search_activities (1 to ${MAX_PROPOSED})` }
				},
				required: ['activity_ids']
			}
		},
		roles: ['student'],
		keys: ['activity_ids'],
		act(args, session) {
			const ids = lookedUpIds(args, session, MAX_PROPOSED);
			const full = ids.filter(id => session.found.get(id)!.seats_left === 0);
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

const TOOLS: ToolDef[] = [
	{
		declaration: {
			name: 'search_activities',
			description: 'Find published myHCMUS activities the current student is eligible for and has not registered for yet '
				+ '(activities they are pending, confirmed or waitlisted for are left out; use get_my_registrations for those), '
				+ 'and whose sessions do not overlap sessions the student is already booked into. '
				+ 'By default only activities whose registration is open now and that still have seats. Returns title, category, '
				+ 'organizer, registration window, seats left, schedule and training_section: the training-policy section the activity '
				+ 'counts toward, or null when it is linked to no section. For a student, open results come ranked for them: '
				+ 'mostly activities in the score sections they are missing points in, then categories they like (or new ones '
				+ 'to try when there is no filter); such rows have recommended_because, which the checklist already shows. '
				+ 'Leave query and category empty for open-ended questions such as "what can I register for" or "what should I join".',
			parameters: {
				type: 'OBJECT',
				properties: {
					query: { type: 'STRING', description: 'Words to look for in the title, description or category, e.g. "volunteer"' },
					category: { type: 'STRING', description: 'Activity category name, e.g. "Volunteering"' },
					open_only: { type: 'BOOLEAN', description: 'true (default): only activities open for registration now with seats left' },
					limit: { type: 'INTEGER', description: 'How many results, 1 to 10 (default 5)' }
				}
			}
		},
		roles: ['student', 'manager'],
		keys: ['query', 'category', 'open_only', 'limit'],
		async run(identity, args, data, deps) {
			const openOnly = args.open_only === undefined || args.open_only === null ? true : args.open_only;
			if (typeof openOnly !== 'boolean') throw new ArgumentError('open_only must be true or false');
			const limit = optLimit(args, 10, 5);
			const query = optText(args, 'query'), category = optText(args, 'category');
			// Ranking is for a student looking at what they can join now; managers and closed activities keep the plain order.
			const ranked = openOnly && identity.roles.includes('student');
			const search = {
				userId: identity.userId,             // from the verified identity only
				facultyId: identity.facultyId,
				query, category, openOnly,
				limit: ranked ? MAX_RANKED_ROWS : Math.min(limit * CLASH_HEADROOM, MAX_SEARCH_ROWS),   // room for the ones dropped below
				...(ranked ? { ranking: true } : {})
			};
			const [rows, booked, interests, gaps] = await Promise.all([
				data.searchActivities(search),
				data.myBookedSessions(identity.userId),
				ranked ? data.myInterestCategoryIds(identity.userId) : Promise.resolve([]),
				ranked && deps.gaps ? deps.gaps.missingPoints(identity.userId) : Promise.resolve(new Map<number, number>())
			]);
			// Same schedule rule as registration (BR-REG-14): leave out activities that clash with a booked session.
			const open = rows.filter(row => !clashes(row, booked));
			if (!ranked) return open.slice(0, limit);
			// With a filter every row already matches what was asked, so the rest are filled in order, without a reason line.
			const filtered = query !== null || category !== null;
			return pickRecommendations(open, gaps, new Set(interests), limit, filtered ? null : deps.random)
				.map(p => (p.reason ? { ...p.row, recommendation: p.reason } : p.row));
		},
		forModel: row => {
			const { category_id: _c, training_section_key: section, recommendation, ...rest } =
				row as ActivityRow & { recommendation?: RecommendationReason };
			// null: the activity counts toward no training-policy section (absent when the database cannot tell).
			return { ...activityForModel(rest as ActivityRow),
				...(section !== undefined ? { training_section: section ?? null } : {}),
				...(recommendation ? { recommended_because: reasonText(recommendation) } : {}) };
		},
		cards: rows => (rows as ActivityRow[]).map(activityCard)
	},
	{
		declaration: {
			name: 'get_my_registrations',
			description: "List the current student's own activity registrations with status and attendance. "
				+ 'It can only ever return the signed-in student\'s records.',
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
			description: "Read the signed-in student's verified training score and evidence status. Omit semester_id for the current semester.",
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
			name: 'search_policy',
			description: 'Search the official HCMUS training score policy (Điểm rèn luyện, Decision 1028/QĐ-KHTN) for the sections that '
				+ 'answer a question, e.g. how many points blood donation or a seminar gives, or which section an activity type counts under. '
				+ 'Returns the closest sections with their rules and point values. Only state points that appear in the result, and name '
				+ 'the section key. If it returns nothing, say the information may be incomplete.',
			parameters: {
				type: 'OBJECT',
				properties: {
					query: { type: 'STRING', description: 'The policy question in a few words, in any language, e.g. "hiến máu" or "attend a seminar"' },
					limit: { type: 'INTEGER', description: 'How many sections, 1 to 6 (default 4)' }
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
			description: 'Search the official HCMUS student handbook (Sổ tay sinh viên 2025-2026) for the passages that answer a question '
				+ 'about university rules and student life: study and exam regulations, credits, grading, graduation, leave of '
				+ 'absence, discipline and awards, tuition exemptions and scholarships, dormitory rules, offices, faculties, the '
				+ 'library, the academic calendar and safety contacts. Each passage starts with its part, article and page. '
				+ 'Not for training score points: use search_policy for those.',
			parameters: {
				type: 'OBJECT',
				properties: {
					query: { type: 'STRING', description: 'The question in a few words, in any language, e.g. "điều kiện xét tốt nghiệp" or "how to defer an exam"' },
					limit: { type: 'INTEGER', description: 'How many passages, 1 to 6 (default 4)' }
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
			(t.declaration.name !== 'get_my_training_score' || !!this.data.myTrainingScore);
	}

	/** Declarations offered to the model for this user. Administrators and unknown roles get none. */
	forIdentity(identity: AIIdentity): ToolDeclaration[] {
		return ALL_TOOLS.filter(t => this.allowed(t, identity)).map(t => t.declaration);
	}

	private allowed(t: AnyTool, identity: AIIdentity): boolean {
		return this.available(t) && t.roles.some(r => identity.roles.includes(r))
			&& (!(t as ToolDef).managerTools || identity.managerTools === true);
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
			const rows = await tool.run(identity, args, this.data, { policy: this.policy, gaps: this.gaps, random: this.random });
			const cards = tool.cards?.(rows);
			if (cards && args.open_only !== false) {
				session.openFound = [...new Set([...session.openFound, ...cards.map(card => card.activity_id)])];
			}
			for (const card of cards ?? []) {
				// A later filtered search keeps the reason an earlier open search gave the same activity.
				const recommendation = card.recommendation ?? session.found.get(card.activity_id)?.recommendation;
				session.found.set(card.activity_id, recommendation ? { ...card, recommendation } : card);
			}
			if (tool.sources) addSources(session, tool.sources(rows));
			if (call.name === 'search_activities') {
				for (const row of rows as ActivityRow[]) {
					if (poisonedDescription(row) && !session.poisoned.some(p => p.activityId === row.activity_id)) {
						session.poisoned.push({ activityId: row.activity_id, description: row.description! });
					}
				}
			}
			return done(true, { rows: rows.map(tool.forModel), count: rows.length }, rows.length, cards);
		} catch (err) {
			if (err instanceof ArgumentError) return done(false, { error: err.message }, null);
			throw err;
		}
	}
}
