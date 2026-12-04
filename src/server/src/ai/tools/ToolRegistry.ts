import type { ToolCall, ToolDeclaration } from '../../clients/LLMClient.ts';
import type { ActivityRow, RegistrationRow, ToolDataStore } from '../../repositories/AiToolViewsRepository.ts';
import type { AIIdentity } from '../../types/AIIdentity.ts';
import type { ActivityCard } from '../../types/ChatResult.ts';
import { toIso, toVietnamTime } from './vietnamTime.ts';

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

const REGISTRATION_STATUSES = ['pending_approval', 'confirmed', 'waitlisted', 'rejected', 'cancelled'] as const;
const MAX_TEXT = 100;

interface ToolDef {
	declaration: ToolDeclaration,
	roles: AIIdentity['roles'][number][],
	keys: string[],
	run(identity: AIIdentity, args: Record<string, unknown>, data: ToolDataStore): Promise<unknown[]>,
	forModel(row: unknown): unknown,          // what the model sees: times in Vietnam time
	cards?(rows: unknown[]): ActivityCard[]
}

type ScheduleItem = { starts_at?: unknown, ends_at?: unknown, location?: unknown };

function scheduleOf(row: ActivityRow): ScheduleItem[] {
	return Array.isArray(row.schedule) ? row.schedule as ScheduleItem[] : [];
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
		location: typeof first?.location === 'string' ? first.location : null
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
			description: 'Find published myHCMUS activities the current student is eligible for. By default only activities '
				+ 'whose registration is open now and that still have seats. Returns title, category, organizer, '
				+ 'registration window, seats left and schedule.',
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
			return data.searchActivities({
				facultyId: identity.facultyId,       // from the verified identity only
				query: optText(args, 'query'),
				category: optText(args, 'category'),
				openOnly,
				limit: optLimit(args, 10, 5)
			});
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
	}
];

/**
 * The read-only lookups the model may ask for (specs/003 design 6.2, FR-009 to FR-013).
 * The list depends on the user's role, the server runs every call, arguments are checked against
 * a fixed list of keys, and the user is always the verified identity: no tool takes a user id.
 */
export class ToolRegistry {
	private readonly data: ToolDataStore;
	private readonly now: () => number;

	constructor(data: ToolDataStore, now: () => number = Date.now) {
		this.data = data;
		this.now = now;
	}

	/** Declarations offered to the model for this user. Administrators and unknown roles get none. */
	forIdentity(identity: AIIdentity): ToolDeclaration[] {
		return TOOLS.filter(t => t.roles.some(r => identity.roles.includes(r))).map(t => t.declaration);
	}

	/** Runs one call the model asked for. Never throws for bad input; a database error is rethrown. */
	async run(identity: AIIdentity, call: ToolCall): Promise<ToolOutcome> {
		const started = this.now();
		const args = call.args ?? {};
		const done = (allowed: boolean, result: Record<string, unknown>, rowCount: number | null, activities?: ActivityCard[]): ToolOutcome =>
			({ name: call.name, args, allowed, rowCount, durationMs: Math.max(0, this.now() - started), result,
			   ...(activities ? { activities } : {}) });

		const tool = TOOLS.find(t => t.declaration.name === call.name);
		if (!tool || !tool.roles.some(r => identity.roles.includes(r))) {
			return done(false, { error: `Tool ${call.name} is not available.` }, null);
		}
		const unknown = Object.keys(args).filter(k => !tool.keys.includes(k));
		if (unknown.length > 0) {
			return done(false, { error: `Unknown arguments: ${unknown.join(', ')}` }, null);
		}
		try {
			const rows = await tool.run(identity, args, this.data);
			return done(true, { rows: rows.map(tool.forModel), count: rows.length }, rows.length, tool.cards?.(rows));
		} catch (err) {
			if (err instanceof ArgumentError) return done(false, { error: err.message }, null);
			throw err;
		}
	}
}
