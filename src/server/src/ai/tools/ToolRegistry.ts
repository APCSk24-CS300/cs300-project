import type { ToolCall, ToolDeclaration } from '../../clients/LLMClient.ts';
import type { ActivityRow, BookedSessionRow, RegistrationRow, ToolDataStore } from '../../repositories/AiToolViewsRepository.ts';
import { overlaps } from '../../helper/scheduleOverlap.ts';
import type { AIIdentity } from '../../types/AIIdentity.ts';
import type { ActivityCard } from '../../types/ChatResult.ts';
import { toIso, toVietnamTime } from './vietnamTime.ts';
import type { PolicySearch } from '../retrieval/Retriever.ts';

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
	shown: string[],
	proposed: string[] | null
}

export function newToolSession(): ToolSession {
	return { found: new Map(), shown: [], proposed: null };
}

const MAX_SHOWN = 10;
const MAX_PROPOSED = 5;

const REGISTRATION_STATUSES = ['pending_approval', 'confirmed', 'waitlisted', 'rejected', 'cancelled'] as const;
const MAX_TEXT = 100;

interface ToolDef {
	declaration: ToolDeclaration,
	roles: AIIdentity['roles'][number][],
	keys: string[],
	run(identity: AIIdentity, args: Record<string, unknown>, data: ToolDataStore, policy?: PolicySearch): Promise<unknown[]>,
	needsPolicy?: boolean,                    // offered only when a policy search is configured
	forModel(row: unknown): unknown,          // what the model sees: times in Vietnam time
	cards?(rows: unknown[]): ActivityCard[]
}

/** A tool that reads nothing: it only records a choice in the session (display or proposal). */
interface SessionToolDef {
	declaration: ToolDeclaration,
	roles: AIIdentity['roles'][number][],
	keys: string[],
	act(args: Record<string, unknown>, session: ToolSession): Record<string, unknown>
}

/** activity_ids: 1 to max distinct ids, each one an activity looked up earlier in this answer. */
function lookedUpIds(args: Record<string, unknown>, session: ToolSession, max: number): string[] {
	const v = args.activity_ids;
	if (!Array.isArray(v) || v.length < 1 || v.length > max || !v.every(x => typeof x === 'string' && x.length > 0 && x.length <= MAX_TEXT)) {
		throw new ArgumentError(`activity_ids must be a list of 1 to ${max} activity ids`);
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
				+ 'Call it with the activity_id values from search_activities for every activity you mention. '
				+ 'Then keep your text short: the list already shows title, category, seats, dates and place.',
			parameters: {
				type: 'OBJECT',
				properties: {
					activity_ids: { type: 'ARRAY', items: { type: 'STRING' }, description: `activity_id values from search_activities, in the order to show them (at most ${MAX_SHOWN})` }
				},
				required: ['activity_ids']
			}
		},
		roles: ['student', 'manager'],
		keys: ['activity_ids'],
		act(args, session) {
			const ids = lookedUpIds(args, session, MAX_SHOWN);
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

function activityForModel(row: ActivityRow) {
	return {
		...row,
		registration_opens_at: toVietnamTime(row.registration_opens_at),
		registration_closes_at: toVietnamTime(row.registration_closes_at),
		schedule: scheduleOf(row).map(s => ({ ...s, starts_at: toVietnamTime(s.starts_at), ends_at: toVietnamTime(s.ends_at) }))
	};
}

function activityCard(row: ActivityRow): ActivityCard {
	const first = scheduleOf(row)[0];
	return {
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

const TOOLS: ToolDef[] = [
	{
		declaration: {
			name: 'search_activities',
			description: 'Find published myHCMUS activities the current student is eligible for and has not registered for yet '
				+ '(activities they are pending, confirmed or waitlisted for are left out; use get_my_registrations for those), '
				+ 'and whose sessions do not overlap sessions the student is already booked into. '
				+ 'By default only activities whose registration is open now and that still have seats. Returns title, category, '
				+ 'organizer, registration window, seats left and schedule.',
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
		async run(identity, args, data) {
			const openOnly = args.open_only === undefined || args.open_only === null ? true : args.open_only;
			if (typeof openOnly !== 'boolean') throw new ArgumentError('open_only must be true or false');
			const limit = optLimit(args, 10, 5);
			const [rows, booked] = await Promise.all([
				data.searchActivities({
					userId: identity.userId,             // from the verified identity only
					facultyId: identity.facultyId,
					query: optText(args, 'query'),
					category: optText(args, 'category'),
					openOnly,
					limit: Math.min(limit * CLASH_HEADROOM, MAX_SEARCH_ROWS)   // room for the ones dropped below
				}),
				data.myBookedSessions(identity.userId)
			]);
			// Same schedule rule as registration (BR-REG-14): leave out activities that clash with a booked session.
			return rows.filter(row => !clashes(row, booked)).slice(0, limit);
		},
		forModel: row => activityForModel(row as ActivityRow),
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
		async run(_identity, args, _data, policy) {
			const query = optText(args, 'query');
			if (!query) throw new ArgumentError('query must be a non-empty text');
			return policy!.searchPolicy(query, optLimit(args, 6, 4));
		},
		forModel: row => row
	}
];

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

	/** `policy` adds the search_policy tool (specs/010); without it the tool is neither offered nor run. */
	constructor(data: ToolDataStore, now: () => number = Date.now, policy?: PolicySearch) {
		this.data = data;
		this.now = now;
		this.policy = policy;
	}

	private available(t: AnyTool): boolean {
		return !(t as ToolDef).needsPolicy || this.policy !== undefined;
	}

	/** Declarations offered to the model for this user. Administrators and unknown roles get none. */
	forIdentity(identity: AIIdentity): ToolDeclaration[] {
		return ALL_TOOLS.filter(t => this.available(t) && t.roles.some(r => identity.roles.includes(r))).map(t => t.declaration);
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
		if (!tool || !this.available(tool) || !tool.roles.some(r => identity.roles.includes(r))) {
			return done(false, { error: `Tool ${call.name} is not available.` }, null);
		}
		const unknown = Object.keys(args).filter(k => !tool.keys.includes(k));
		if (unknown.length > 0) {
			return done(false, { error: `Unknown arguments: ${unknown.join(', ')}` }, null);
		}
		try {
			if (tool.act) return done(true, tool.act(args, session), null);
			const rows = await tool.run(identity, args, this.data, this.policy);
			const cards = tool.cards?.(rows);
			for (const card of cards ?? []) session.found.set(card.activity_id, card);
			return done(true, { rows: rows.map(tool.forModel), count: rows.length }, rows.length, cards);
		} catch (err) {
			if (err instanceof ArgumentError) return done(false, { error: err.message }, null);
			throw err;
		}
	}
}
