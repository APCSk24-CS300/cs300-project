import type { Pool, PoolClient } from 'pg';
import { readRequestActor, requestUnavailable, requireRequestActor, requireScopedGrant, RequestError,
	type ScopedGrant } from '../middleware/RequireRequestAccess.ts';
import { withTransaction, writeAudit } from '../repositories/AdminAudit.ts';
import { lockRequestReplay, requestFingerprint, saveRequestReplay } from '../repositories/RequestWorkflowRepository.ts';
import { invalidRequest, requestBody, requestSemester, requestText, type RequestSchemas } from './RequestInputs.ts';
import { bindPrivateScoringScope } from '../repositories/PrivateScoringScope.ts';
import { hasScoringRoutine } from '../repositories/ScoringInventory.ts';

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

	private async read(db: PoolClient, facultyId: string, semesterId: string, lock = false) {
		// The context token and availability must describe the same window version.
		const { rows: [row] } = await db.query<{ version: number; opens_at: Date; closes_at: Date; open: boolean }>(
			`SELECT w.version, w.opens_at, w.closes_at, w.opens_at <= tick.now AND tick.now < w.closes_at AS open
			 FROM "FacultyAppealWindow" w CROSS JOIN (SELECT clock_timestamp() AS now) tick
			 WHERE w.faculty_id=$1 AND w.scoring_semester_id=$2 ${lock ? 'FOR SHARE OF w' : ''}`, [facultyId, semesterId]);
		const window: Window = { facultyId, semesterId, version: row?.version ?? 0,
			opensAt: row?.opens_at.toISOString() ?? null, closesAt: row?.closes_at.toISOString() ?? null };
		const state = !row ? 'unconfigured' as const : row.open ? 'ready' as const : 'closed' as const;
		return { window, state };
	}

	async student(db: PoolClient, actor: string, semesterId: string, scope: 'current' | 'scoring_semester', lock = false,
		activityId?: string) {
		const faculty = (scope === 'current' ? await this.authority.currentFaculty(db, actor)
			: await this.authority.semesterFaculty(db, actor, semesterId)) ?? requestUnavailable();
		if (lock) {
			const { rows: [fence] } = await db.query<{ held: boolean }>(
				'SELECT pg_try_advisory_xact_lock_shared(hashtextextended($1, 102026)) AS held', [JSON.stringify([faculty, semesterId])]);
			if (!fence.held) requestUnavailable();
		}
		if (!await hasScoringRoutine(db,'public.d2b_feedback(text,integer,text)')) return this.read(db,faculty,semesterId,lock);
		if (!await bindPrivateScoringScope(db,{ operation:'student_subject',actor,student:actor,semester:semesterId })) {
			return requestUnavailable();
		}
		const { rows: [row] } = await db.query<{
			version: number | null; manual_start: Date | null; manual_end: Date | null; manual_open: boolean;
			auto_start: Date | null; auto_end: Date | null; auto_open: boolean; finalized: boolean;
		}>(`WITH tick AS MATERIALIZED (SELECT clock_timestamp() AS now)
			SELECT w.version,w.opens_at AS manual_start,w.closes_at AS manual_end,
				w.opens_at<=tick.now AND tick.now<w.closes_at AS manual_open,
				a.opens_at AS auto_start,a.closes_at AS auto_end,
				a.opens_at<=tick.now AND tick.now<a.closes_at AS auto_open,coalesce(a.finalized,false) AS finalized
			FROM tick LEFT JOIN LATERAL (
				SELECT w.version,w.opens_at,w.closes_at FROM "FacultyAppealWindow" w
				WHERE w.faculty_id=$1 AND w.scoring_semester_id=$2 ${lock ? 'FOR SHARE OF w' : ''}
			) w ON true LEFT JOIN public.d2b_feedback($3,$2,$4) a ON true`,[faculty,semesterId,actor,activityId ?? null]);
		const useAutomatic = !row.manual_open && (row.auto_open || row.version === null);
		const overlap = row.manual_start && row.manual_end && row.auto_start && row.auto_end &&
			row.manual_start <= row.auto_end && row.auto_start <= row.manual_end;
		const start = overlap ? new Date(Math.min(+row.manual_start!,+row.auto_start!))
			: useAutomatic ? row.auto_start : row.manual_start;
		const end = overlap ? new Date(Math.max(+row.manual_end!,+row.auto_end!))
			: useAutomatic ? row.auto_end : row.manual_end;
		const window: Window = { facultyId:faculty,semesterId,version:row.version ?? 0,
			opensAt:start?.toISOString() ?? null,closesAt:end?.toISOString() ?? null };
		const state = row.finalized ? 'closed' as const : row.manual_open || row.auto_open ? 'ready' as const
			: start ? 'closed' as const : 'unconfigured' as const;
		return { window,state };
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
			return (await this.read(db, faculty, term)).window;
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
			if (original) return { original, current: (await this.read(db, faculty, term)).window, replayed: true };
			await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 102026))', [target]);
			const { window: before } = await this.read(db, faculty, term);
			if (before.version !== expectedVersion) throw new RequestError(412, 'PRECONDITION_FAILED', 'Reload the faculty window');
			await db.query(`INSERT INTO "FacultyAppealWindow"
				(faculty_id,scoring_semester_id,opens_at,closes_at,updated_by_user_id) VALUES ($1,$2,$3,$4,$5)
				ON CONFLICT (faculty_id,scoring_semester_id) DO UPDATE SET opens_at=excluded.opens_at,
				 closes_at=excluded.closes_at, version="FacultyAppealWindow".version+1,
				 updated_by_user_id=excluded.updated_by_user_id, updated_at=clock_timestamp()`, [faculty, term, opensAt, closesAt, actor]);
			const { window: current } = await this.read(db, faculty, term);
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
