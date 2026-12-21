import type { ActivityDraft, ActivityStatus, FieldError, RuleContext, SemesterRef, SessionInput } from '../types/ManagerActivity.ts';
import { DRAFT_FIELDS } from '../types/ManagerActivity.ts';

// Pure rules of UC-18 (BR-ACT-02, 03, 04, 05, 06, 14, 16, 18, 19 and BR-REG-19). No I/O: the service loads what the rules need
// (semesters) and passes it in. The same cases are exercised by specs/007-activity-management/samples/rule-cases.json.

const VIETNAM_OFFSET = '+07:00';
const DEADLINE_HOURS = 72;

const err = (field: string, code: FieldError['code'], message: string): FieldError => ({ field, code, message });
const blank = (v: unknown): boolean => typeof v !== 'string' || v.trim() === '';
const time = (v: unknown): number => (typeof v === 'string' ? Date.parse(v) : Number.NaN);

/**
 * Reads a date typed without an offset (for example `2026-12-01 08:00`) as Vietnam time, or an ISO 8601 string as it is.
 * Returns null when the text is not a date.
 */
export function parseActivityDate(text: unknown): string | null {
	if (typeof text !== 'string') return null;
	const t = text.trim();
	const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2})?$/.exec(t);
	const candidate = local ? `${local[1]}T${local[2]}${local[3] ?? ':00'}${VIETNAM_OFFSET}` : /^\d{4}-\d{2}-\d{2}$/.test(t) ? `${t}T00:00:00${VIETNAM_OFFSET}` : t;
	const ms = Date.parse(candidate);
	return Number.isNaN(ms) || !/^\d{4}-\d{2}-\d{2}/.test(candidate) ? null : new Date(ms).toISOString();
}

/** The semester that directly follows another one (by start date), or null. */
export function nextConsecutiveSemester(semesters: SemesterRef[], firstId: string): SemesterRef | null {
	const ordered = [...semesters].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
	const at = ordered.findIndex(s => s.id === firstId);
	return at >= 0 && at + 1 < ordered.length ? ordered[at + 1] : null;
}

function sessionErrors(sessions: SessionInput[]): FieldError[] {
	const out: FieldError[] = [];
	sessions.forEach((s, i) => {
		const at = `sessions[${i}]`;
		const start = time(s.startsAt);
		const end = time(s.endsAt);
		if (Number.isNaN(start)) out.push(err(`${at}.startsAt`, 'INVALID_VALUE', 'Enter a valid start time'));
		if (Number.isNaN(end)) out.push(err(`${at}.endsAt`, 'INVALID_VALUE', 'Enter a valid end time'));
		if (!Number.isNaN(start) && !Number.isNaN(end) && start >= end) out.push(err(`${at}.endsAt`, 'INVALID_RANGE', 'The end must be after the start'));
		if (s.accessMode !== 'online' && s.accessMode !== 'offline' && s.accessMode !== 'hybrid') {
			out.push(err(`${at}.accessMode`, 'INVALID_VALUE', 'Choose online, offline or hybrid'));
		} else {
			if ((s.accessMode === 'online' || s.accessMode === 'hybrid') && blank(s.accessLink)) out.push(err(`${at}.accessLink`, 'RULE_VIOLATION', 'An online or hybrid session needs an access link'));
			if ((s.accessMode === 'offline' || s.accessMode === 'hybrid') && blank(s.location) && blank(s.roomId)) out.push(err(`${at}.location`, 'RULE_VIOLATION', 'An offline or hybrid session needs a room or a location'));
		}
		if (s.capacity !== undefined && s.capacity !== null && (!Number.isInteger(s.capacity) || s.capacity <= 0)) out.push(err(`${at}.capacity`, 'INVALID_VALUE', 'A session capacity must be a positive whole number'));
		if (s.roomId !== undefined && s.roomId !== null && (typeof s.roomId !== 'string' || !/^[1-9][0-9]{0,8}$/.test(s.roomId))) out.push(err(`${at}.roomId`, 'INVALID_VALUE', 'Choose a room from the list'));
		if (s.mandatory !== undefined && typeof s.mandatory !== 'boolean') out.push(err(`${at}.mandatory`, 'INVALID_VALUE', 'Specify whether the session is mandatory'));
	});
	return out;
}

/**
 * Rules checked on every save of a draft (create or edit, UC-18 A3, A13, A14, A16). Absent optional fields are not errors here:
 * a draft may be incomplete until it is published (see {@link publishReadiness}).
 * @param draft - The merged activity as it would be stored, plus whatever the client sent (unknown fields are refused).
 */
export function validateDraft(draft: ActivityDraft & Record<string, unknown>, ctx: RuleContext): FieldError[] {
	const out: FieldError[] = [];
	for (const key of Object.keys(draft)) {
		if (!DRAFT_FIELDS.includes(key)) out.push(err(key, 'INVALID_VALUE', `${key} cannot be set`));
	}
	if (blank(draft.title)) out.push(err('title', 'REQUIRED', 'Enter a title'));
	if (draft.topic !== undefined && !['a', 'b', 'neither'].includes(draft.topic)) out.push(err('topic', 'INVALID_VALUE', 'Choose topic A, B or Neither'));
	out.push(...trainingSectionErrors(draft.trainingSection));

	const opens = time(draft.registrationOpensAt);
	const closes = time(draft.registrationClosesAt);
	if (draft.registrationOpensAt !== undefined && Number.isNaN(opens)) out.push(err('registrationOpensAt', 'INVALID_VALUE', 'Enter a valid opening time'));
	if (draft.registrationClosesAt !== undefined && Number.isNaN(closes)) out.push(err('registrationClosesAt', 'INVALID_VALUE', 'Enter a valid closing time'));
	if (!Number.isNaN(opens) && !Number.isNaN(closes) && opens >= closes) out.push(err('registrationClosesAt', 'INVALID_RANGE', 'Registration must close after it opens'));

	if (draft.capacity !== undefined && draft.capacity !== null && (!Number.isInteger(draft.capacity) || draft.capacity <= 0)) {
		out.push(err('capacity', 'INVALID_VALUE', 'Enter a positive whole number, or leave it empty for unlimited'));
	}

	const programIds = (draft.eligibility as { programIds?: unknown } | undefined)?.programIds;
	if (programIds !== undefined && (!Array.isArray(programIds) || programIds.some(id => typeof id !== 'string' || !/^[1-9][0-9]{0,8}$/.test(id)))) {
		out.push(err('eligibility.programIds', 'INVALID_VALUE', 'Choose programs from the list'));
	}

	const sessions = draft.sessions ?? [];
	if (draft.sessions !== undefined) out.push(...sessionErrors(sessions));
	if (draft.waitlistEnabled === true && sessions.length > 1) out.push(err('waitlistEnabled', 'RULE_VIOLATION', 'A waiting list is only available when the activity has one session'));
	if (draft.minAttendedSessions !== undefined && draft.minAttendedSessions !== null) {
		const m = draft.minAttendedSessions;
		if (!Number.isInteger(m) || m < 1 || m > sessions.length) out.push(err('minAttendedSessions', 'RULE_VIOLATION', `Minimum attended sessions must be between 1 and the number of sessions (${sessions.length})`));
	}

	if (draft.secondSemesterId) {
		if (!draft.semesterId) out.push(err('semesterId', 'REQUIRED', 'Choose the first semester'));
		else if (nextConsecutiveSemester(ctx.semesters, draft.semesterId)?.id !== draft.secondSemesterId) {
			out.push(err('secondSemesterId', 'RULE_VIOLATION', 'An activity may span at most two consecutive semesters'));
		}
	}
	if (draft.scoringSemesterId) {
		const allowed = [draft.semesterId, draft.secondSemesterId].filter(Boolean);
		if (!allowed.includes(draft.scoringSemesterId)) out.push(err('scoringSemesterId', 'RULE_VIOLATION', 'The scoring semester must be one of the activity semesters'));
	}
	return out;
}

/**
 * Everything BR-ACT-02 needs before an activity may be published (UC-18 A6, A15, A16): the save rules plus the fields a draft
 * may lack. An empty list means publishable.
 */
export function publishReadiness(draft: ActivityDraft & Record<string, unknown>, ctx: RuleContext): FieldError[] {
	const out = validateDraft(draft, ctx);
	const need = (field: string, value: unknown, message: string) => {
		const missing = value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
		if (missing && !out.some(e => e.field === field)) out.push(err(field, 'REQUIRED', message));
	};
	need('description', draft.description, 'Enter a description');
	need('categoryId', draft.categoryId, 'Choose a category');
	need('semesterId', draft.semesterId, 'Choose a semester');
	need('scoringSemesterId', draft.scoringSemesterId, 'Choose the scoring semester');
	need('registrationOpensAt', draft.registrationOpensAt, 'Enter when registration opens');
	need('registrationClosesAt', draft.registrationClosesAt, 'Enter when registration closes');
	if (!draft.sessions || draft.sessions.length === 0) out.push(err('sessions', 'REQUIRED', 'Add at least one session'));
	return out;
}

const NEXT: Record<ActivityStatus, ActivityStatus[]> = {
	draft: ['published', 'cancelled'],
	published: ['ongoing', 'cancelled'],
	ongoing: ['completed', 'cancelled'],
	completed: [],
	cancelled: []
};

/** The states an activity may move to from its current one (BR-ACT-06). Completed and cancelled are terminal. */
export function allowedTransitions(from: ActivityStatus): ActivityStatus[] {
	return [...NEXT[from]];
}

export function canTransition(from: ActivityStatus, to: ActivityStatus): boolean {
	return NEXT[from].includes(to);
}

/**
 * The cancellation deadline (BR-REG-19): 72 hours before the earliest session start, never after the latest session end.
 * Recalculated on every schedule change, including a change of the start only (D-001). Null when there is no session.
 */
export function computeCancellationDeadline(sessions: { startsAt: string, endsAt: string }[]): string | null {
	const starts = sessions.map(s => Date.parse(s.startsAt)).filter(n => !Number.isNaN(n));
	const ends = sessions.map(s => Date.parse(s.endsAt)).filter(n => !Number.isNaN(n));
	if (starts.length === 0 || ends.length === 0) return null;
	const deadline = Math.min(Math.min(...starts) - DEADLINE_HOURS * 3600_000, Math.max(...ends));
	return new Date(deadline).toISOString();
}

const SECTION_KEY = /^[1-6][.][0-9]+([.][0-9]+)?$/;
export const MAX_SECTION_REASON = 500;

/**
 * Shape of `trainingSection` (spec 010 FR-009): absent or null is fine; otherwise a policy key, a section key such as `1.3.4` and a
 * reason of 1 to 500 characters. Whether the section exists is checked by the store (unknownReferences).
 */
export function trainingSectionErrors(value: unknown): FieldError[] {
	if (value === undefined || value === null) return [];
	if (typeof value !== 'object' || Array.isArray(value)) return [err('trainingSection', 'INVALID_VALUE', 'Choose a training policy section or clear it')];
	const v = value as Record<string, unknown>;
	const out: FieldError[] = [];
	for (const key of Object.keys(v)) {
		if (!['policyKey', 'sectionKey', 'reason'].includes(key)) out.push(err(`trainingSection.${key}`, 'INVALID_VALUE', `${key} cannot be set`));
	}
	if (typeof v.policyKey !== 'string' || v.policyKey.trim() === '') out.push(err('trainingSection.policyKey', 'REQUIRED', 'Choose a training policy section'));
	if (typeof v.sectionKey !== 'string' || !SECTION_KEY.test(v.sectionKey)) out.push(err('trainingSection.sectionKey', 'INVALID_VALUE', 'Choose a training policy section'));
	if (typeof v.reason !== 'string' || v.reason.trim() === '') out.push(err('trainingSection.reason', 'REQUIRED', 'Say why the activity fits this section'));
	else if (v.reason.trim().length > MAX_SECTION_REASON) out.push(err('trainingSection.reason', 'INVALID_RANGE', `Use at most ${MAX_SECTION_REASON} characters`));
	return out;
}
