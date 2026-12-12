import type { Pool, PoolClient } from 'pg';
import { readRequestActor, requestUnavailable, requireRequestActor, requireScopedGrant, RequestError,
	type ScopedGrant } from '../middleware/RequireRequestAccess.ts';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import { lockRequestReplay, requestFingerprint, saveRequestReplay } from '../repositories/RequestWorkflowRepository.ts';
import { invalidRequest, requestBody, requestSemester, requestText, type RequestSchemas } from './RequestInputs.ts';

type Window = RequestSchemas['Window'];
type WindowOptions = RequestSchemas['WindowOptions'];
export type WindowAuthority = {
	currentFaculty(db: PoolClient, student: string): Promise<string | null>;
	semesterFaculty(db: PoolClient, student: string, semester: string): Promise<string | null>;
	options(db: PoolClient, manager: string): Promise<WindowOptions | null>;
	manage(db: PoolClient, manager: string, faculty: string, semester: string): Promise<ScopedGrant>;
};

export class FacultyAppealWindowService {
	constructor(private readonly pool: Pick<Pool, 'connect'>, private readonly authority: WindowAuthority) {}

	private async read(db: PoolClient, facultyId: string, semesterId: string, lock = false): Promise<Window> {
		const { rows: [row] } = await db.query<{ version: number; opens_at: Date; closes_at: Date }>(
			`SELECT version, opens_at, closes_at FROM "FacultyAppealWindow"
			 WHERE faculty_id=$1 AND scoring_semester_id=$2 ${lock ? 'FOR SHARE' : ''}`, [facultyId, semesterId]);
		return { facultyId, semesterId, version: row?.version ?? 0,
			opensAt: row?.opens_at.toISOString() ?? null, closesAt: row?.closes_at.toISOString() ?? null };
	}

	async student(db: PoolClient, actor: string, semesterId: string, scope: 'current' | 'scoring_semester', lock = false) {
		const faculty = (scope === 'current' ? await this.authority.currentFaculty(db, actor)
			: await this.authority.semesterFaculty(db, actor, semesterId)) ?? requestUnavailable();
		if (lock) {
			const { rows: [fence] } = await db.query<{ held: boolean }>(
				'SELECT pg_try_advisory_xact_lock_shared(hashtextextended($1, 102026)) AS held', [JSON.stringify([faculty, semesterId])]);
			if (!fence.held) requestUnavailable();
		}
		const window = await this.read(db, faculty, semesterId, lock);
		const { rows: [current] } = await db.query<{ open: boolean }>(
			`SELECT opens_at <= tick.now AND tick.now < closes_at AS open FROM "FacultyAppealWindow"
			 CROSS JOIN (SELECT clock_timestamp() AS now) tick WHERE faculty_id=$1 AND scoring_semester_id=$2`, [faculty,semesterId]);
		const state = !window.version || !current ? 'unconfigured' as const : current.open ? 'ready' as const : 'closed' as const;
		return { window, state };
	}

	requireOpen(state: Awaited<ReturnType<FacultyAppealWindowService['student']>>['state']) {
		if (state !== 'ready') throw new RequestError(409, state === 'closed' ? 'APPEAL_WINDOW_CLOSED' : 'APPEAL_WINDOW_NOT_CONFIGURED',
			state === 'closed' ? 'The faculty appeal window is closed' : 'The faculty appeal window is not configured');
	}

	async options(actor: string) {
		return withTransaction(this.pool, async db => {
			requireRequestActor(await readRequestActor(db, actor), 'manager');
			return await this.authority.options(db, actor) ?? requestUnavailable();
		});
	}

	async get(actor: string, faculty: string, term: string) {
		return withTransaction(this.pool, async db => {
			await this.requireManager(db, actor, faculty, term);
			return this.read(db, faculty, term);
		});
	}

	private async requireManager(db: PoolClient, actor: string, faculty: string, term: string) {
		requestSemester(term);
		requestText(faculty, 128);
		requireRequestActor(await readRequestActor(db, actor), 'manager');
		requireScopedGrant(await this.authority.manage(db, actor, faculty, term));
	}

	async save(actor: string, faculty: string, term: string, key: string, input: unknown) {
		const body = requestBody(input, ['expectedVersion', 'opensAt', 'closesAt']);
		const { expectedVersion } = body;
		if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 0) return invalidRequest();
		const opensAt = this.instant(body.opensAt);
		const closesAt = this.instant(body.closesAt);
		if (opensAt >= closesAt) return invalidRequest('Closing time must be after opening time');
		return withTransaction(this.pool, async db => {
			await this.requireManager(db, actor, faculty, term);
			const target = JSON.stringify([faculty, term]);
			const replay = { actorId: actor, operation: 'save_appeal_window', target, key,
				fingerprint: requestFingerprint({ expectedVersion, opensAt, closesAt }) };
			const original = await lockRequestReplay<Window>(db, replay);
			if (original) return { original, current: await this.read(db, faculty, term), replayed: true };
			await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 102026))', [target]);
			const before = await this.read(db, faculty, term);
			if (before.version !== expectedVersion) throw new RequestError(412, 'PRECONDITION_FAILED', 'Reload the faculty window');
			await db.query(`INSERT INTO "FacultyAppealWindow"
				(faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id) VALUES ($1,$2,$3,$4,$5)
				ON CONFLICT (faculty_id,scoring_semester_id) DO UPDATE SET opens_at=excluded.opens_at,
				 closes_at=excluded.closes_at, version="FacultyAppealWindow".version+1,
				 updated_by_user_id=excluded.updated_by_user_id, updated_at=clock_timestamp()`, [faculty, term, opensAt, closesAt, actor]);
			const current = await this.read(db, faculty, term);
			await writeAudit(db, { actorUserId: actor, entityType: 'FacultyAppealWindow', entityId: target,
				action: 'request.window.save', before, after: current });
			await saveRequestReplay(db, replay, current);
			return { original: current, current, replayed: false };
		});
	}

	private instant(value: unknown) {
		const input = requestText(value, 40);
		const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(\.\d{1,3})?)?\+07:00$/.exec(input);
		if (!match || !Number.isFinite(Date.parse(input))) return invalidRequest('Use a valid Vietnam local time with +07:00');
		const date = new Date(input);
		const local = new Date(date.getTime() + 7 * 3600000).toISOString();
		if (local.slice(0, 19) !== `${match[1]}:${match[2] ?? '00'}`) return invalidRequest('Use a valid Vietnam local time');
		return date.toISOString();
	}
}
