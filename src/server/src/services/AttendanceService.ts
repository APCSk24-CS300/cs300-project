import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { attendanceRoster, writeAttendance } from '../repositories/AttendanceRepository.ts';
import type { AttendanceState, RosterRow } from '../repositories/AttendanceRepository.ts';
import { Function7PreviewRepository } from '../repositories/Function7PreviewRepository.ts';
import type { PreviewRecord } from '../repositories/Function7PreviewRepository.ts';
import { paged, type PageParams } from '../helper/adminResponses.ts';
import { attendanceAccess, Function7Error, missing } from './Function7Access.ts';
import { checkPreview, fingerprint, previewEtag } from './Function7PreviewService.ts';

export const validAttendanceState = (value: unknown): value is AttendanceState => value === 'attended' || value === 'absent';
export const validNumericId = (value: unknown): value is string =>
	typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;

export interface AttendanceInput {
	registrationId?: string;
	studentNumber?: string;
	attendanceState: string;
	sessionId?: string;
}
interface StoredRow {
	input: AttendanceInput;
	rowId: string;
	rowNumbers: number[];
	excluded?: boolean;
	baseline?: RosterRow;
	originalInput?: AttendanceInput;
}
interface Context { activityId: string; sessionId: string; intent: 'record' | 'correct' }
type ReviewedContext = Context & { activityState: string; activityVersion: number };
interface Receipt {
	previewId: string;
	confirmedAt: string;
	auditRef?: string;
	resultRows: { rowId: string; outcome: 'applied' | 'unchanged'; resultingAttendanceState: AttendanceState }[];
}
type Preview = PreviewRecord<StoredRow, ReviewedContext, Receipt>;
type Disposition = 'ready' | 'unchanged' | 'invalid' | 'conflict' | 'excluded';

function hasOneIdentifier(input: AttendanceInput) {
	return (input.registrationId === undefined) !== (input.studentNumber === undefined);
}

function issueFor(row: StoredRow, context: Context) {
	if (row.input.sessionId && row.input.sessionId !== context.sessionId) return 'SESSION_MISMATCH';
	if (!hasOneIdentifier(row.input)) return 'INVALID_IDENTIFIER';
	if (row.input.registrationId !== undefined && !validNumericId(row.input.registrationId)) return 'INVALID_IDENTIFIER';
	if (!validAttendanceState(row.input.attendanceState)) return 'INVALID_ATTENDANCE_STATE';
	if (!row.baseline) return 'STUDENT_NOT_REGISTERED';
	if (row.baseline.verified && row.baseline.attendanceState !== row.input.attendanceState) return 'INVALID_STATE';
	return null;
}

function reviewRows(rows: StoredRow[], context: Context) {
	const occurrence = new Map<string, Set<string>>();
	const repeated = new Set<string>();
	for (const row of rows) {
		if (!row.excluded && row.baseline) {
			const key = row.baseline.registrationId;
			const seen = occurrence.get(key);
			if (seen) repeated.add(key);
			const states = seen ?? new Set<string>();
			states.add(row.input.attendanceState);
			occurrence.set(key, states);
		}
	}
	return rows.map(row => {
		let disposition: Disposition = 'ready';
		let code: string | null = null;
		if (row.excluded) disposition = 'excluded';
		else if ((code = issueFor(row, context))) disposition = 'invalid';
		else if (repeated.has(row.baseline!.registrationId)) {
			disposition = 'conflict';
			code = occurrence.get(row.baseline!.registrationId)!.size === 1 ? 'DUPLICATE_ROW' : 'CONFLICTING_ATTENDANCE_STATE';
		} else if (row.baseline!.attendanceState === row.input.attendanceState) disposition = 'unchanged';
		return {
			rowId: row.rowId, rowNumbers: row.rowNumbers, disposition,
			issues: code ? [{ severity: 'error' as const, code, message: code }] : [],
			...(row.baseline && (!code || code === 'DUPLICATE_ROW' || code === 'CONFLICTING_ATTENDANCE_STATE' || code === 'INVALID_STATE')
				? { registrationId: row.baseline.registrationId, currentState: row.baseline.attendanceState } : {}),
			...(validAttendanceState(row.input.attendanceState) ? { proposedState: row.input.attendanceState } : {}),
		};
	});
}

function snapshot(rows: StoredRow[], roster: RosterRow[]) {
	const byId = new Map(roster.map(row => [row.registrationId, row]));
	const byNumber = new Map(roster.map(row => [row.studentNumber, row]));
	return rows.map(row => ({
		...row,
		baseline: !hasOneIdentifier(row.input) ? undefined : row.input.registrationId !== undefined
			? byId.get(row.input.registrationId) : byNumber.get(row.input.studentNumber!),
	}));
}

function listPage<T>(rows: T[], { page, limit }: PageParams) {
	return paged(rows.slice((page - 1) * limit, page * limit), page, limit, rows.length);
}

function stale(): never {
	throw new Function7Error(409, 'STALE_PREVIEW', 'Reviewed activity, registration or attendance changed. Create a fresh preview.');
}

function requireReviewedActivity(context: ReviewedContext, current: { status: string; version: number }) {
	if (context.activityState !== current.status || context.activityVersion !== current.version) stale();
}

function requireEvidence(supported: boolean) {
	if (!supported) throw new Function7Error(409, 'ATTENDANCE_EVIDENCE_UNAVAILABLE', 'Registration session evidence is unavailable');
}

function requireRecord(context: Context, status: string) {
	if (context.intent !== 'record' || status === 'cancelled' || status === 'draft') {
		throw new Function7Error(409, 'INVALID_STATE', 'This activity or attendance intent cannot be recorded');
	}
}

export class AttendanceService {
	private readonly previews = new Function7PreviewRepository<StoredRow, ReviewedContext, Receipt>('attendance');

	private readonly pool: Pool;
	private readonly ttlMinutes: number;
	private readonly clock: () => Date;

	constructor(pool: Pool, ttlMinutes: number, clock = () => new Date()) {
		this.pool = pool;
		this.ttlMinutes = ttlMinutes;
		this.clock = clock;
	}

	async roster(actor: string, activityId: string, sessionId: string, page: PageParams, q?: string, state?: string) {
		const head = await attendanceAccess(this.pool, actor, activityId, false);
		const { rows, supported } = await attendanceRoster(this.pool, activityId, sessionId);
		const search = q?.toLocaleLowerCase();
		const items = supported ? rows.filter(row => (!state || row.attendanceState === state) &&
			(!search || `${row.studentNumber} ${row.studentName}`.toLocaleLowerCase().includes(search)))
			.map(({ registrationId, studentNumber, studentName, attendanceState }) => ({
				registrationId, studentNumber, studentName, attendanceState, registrationState: 'confirmed',
			})) : [];
		return {
			activityId, sessionId, activityState: head.status, evidenceStatus: supported ? 'supported' : 'unavailable',
			blockers: supported ? [] : ['ATTENDANCE_EVIDENCE_UNAVAILABLE'], roster: listPage(items, page),
		};
	}

	private view(preview: Preview, page: PageParams) {
		const { import_id, expires_at, status, version, rows, impact } = preview;
		const reviewed = reviewRows(rows, impact);
		const count = (disposition: Disposition) => reviewed.filter(row => row.disposition === disposition).length;
		return {
			etag: previewEtag(preview),
			data: { previewId: import_id, revision: String(version), expiresAt: expires_at.toISOString(),
				state: status === 'validated' ? (expires_at <= this.clock() ? 'expired' : 'review') : status,
				activityId: impact.activityId, sessionId: impact.sessionId, intent: impact.intent,
				rows: listPage(reviewed, page),
				counts: { input: rows.length, effective: rows.length - count('excluded'), ready: count('ready'),
					unchanged: count('unchanged'), invalid: count('invalid'), duplicate: reviewed.filter(row => row.issues.some(issue => issue.code === 'DUPLICATE_ROW')).length,
					conflicting: reviewed.filter(row => row.issues.some(issue => issue.code === 'CONFLICTING_ATTENDANCE_STATE')).length },
			},
		};
	}

	async checkScope(actor: string, activityId: string) {
		await attendanceAccess(this.pool, actor, activityId, false);
	}

	async create(actor: string, context: Context, inputs: AttendanceInput[], fileName: string, firstInputLine = 1) {
		const { activityId, sessionId } = context;
		return withTransaction(this.pool, async db => {
			const head = await attendanceAccess(db, actor, activityId, true);
			requireRecord(context, head.status);
			const { rows, supported } = await attendanceRoster(db, activityId, sessionId);
			requireEvidence(supported);
			const stored = snapshot(inputs.map((input, index) => ({
				input, rowId: String(index + 1), rowNumbers: [index + firstInputLine],
			})), rows);
			const valid = reviewRows(stored, context).filter(row => ['ready', 'unchanged'].includes(row.disposition)).length;
			const expiresAt = new Date(this.clock().getTime() + this.ttlMinutes * 60_000);
			const reviewedContext = { ...context, activityState: head.status, activityVersion: head.version };
			const preview = await this.previews.create(db, actor, fileName, expiresAt, stored, reviewedContext, valid);
			return this.view(preview, { page: 1, limit: 10 });
		});
	}

	private async load(db: Pool | PoolClient, actor: string, id: string, lock: boolean) {
		const preview = await this.previews.find(db, id, actor, lock);
		if (!preview) return missing();
		const head = await attendanceAccess(db, actor, preview.impact.activityId, lock);
		return { preview, head };
	}

	async get(actor: string, id: string, page: PageParams) {
		const { preview } = await this.load(this.pool, actor, id, false);
		return this.view(preview, page);
	}

	async repair(actor: string, id: string, revision: string | undefined, edits: Map<string, AttendanceInput>, excluded: Set<string>) {
		return withTransaction(this.pool, async db => {
			const { preview, head } = await this.load(db, actor, id, true);
			checkPreview(preview, revision, this.clock());
			requireReviewedActivity(preview.impact, head);
			requireRecord(preview.impact, head.status);
			const { activityId, sessionId } = preview.impact;
			const { rows, supported } = await attendanceRoster(db, activityId, sessionId);
			requireEvidence(supported);
			const known = new Set(preview.rows.map(row => row.rowId));
			if ([...edits.keys(), ...excluded].some(key => !known.has(key))) {
				throw new Function7Error(422, 'VALIDATION_FAILED', 'Use row IDs from this preview');
			}
			const amended = preview.rows.map(row => {
				const input = edits.get(row.rowId);
				return { ...row, input: input ?? row.input,
					...(input ? { originalInput: row.originalInput ?? row.input } : {}),
					excluded: excluded.has(row.rowId) || (!input && row.excluded) };
			});
			const refreshed = snapshot(amended, rows);
			const valid = reviewRows(refreshed, preview.impact).filter(row => ['ready', 'unchanged'].includes(row.disposition)).length;
			return this.view(await this.previews.repair(db, id, refreshed, valid), { page: 1, limit: 10 });
		});
	}

	async cancel(actor: string, id: string, revision: string | undefined) {
		return withTransaction(this.pool, async db => {
			const { preview } = await this.load(db, actor, id, true);
			checkPreview(preview, revision, this.clock());
			await this.previews.finish(db, id, 'cancelled');
			return { status: 'cancelled' };
		});
	}

	async confirm(actor: string, id: string, revision: string | undefined, rowIds: string[], reason?: string) {
		const request = fingerprint([[...rowIds].sort(), reason?.trim() ?? '']);
		return withTransaction(this.pool, async db => {
			const { preview, head } = await this.load(db, actor, id, true);
			const replay = checkPreview(preview, revision, this.clock(), request);
			if (replay) return replay;
			requireReviewedActivity(preview.impact, head);
			requireRecord(preview.impact, head.status);
			const { activityId, sessionId } = preview.impact;
			const { rows, supported } = await attendanceRoster(db, activityId, sessionId);
			if (!supported) return stale();
			const reviewed = new Map(reviewRows(preview.rows, preview.impact).map(row => [row.rowId, row]));
			const selected = new Set(rowIds);
			if (rowIds.some(key => !['ready', 'unchanged'].includes(reviewed.get(key)?.disposition ?? ''))) {
				throw new Function7Error(422, 'VALIDATION_FAILED', 'Select only ready or unchanged rows');
			}
			const old = preview.rows.filter(row => selected.has(row.rowId));
			const current = snapshot(old, rows);
			const version = (row?: RosterRow) => row && [row.registrationId, row.attendanceState, row.revision, row.recordedAt, row.verified];
			if (old.some((row, index) => fingerprint(version(row.baseline) ?? null) !== fingerprint(version(current[index].baseline) ?? null))) {
				return stale();
			}
			const receipt: Receipt = { previewId: id, confirmedAt: this.clock().toISOString(), resultRows: [] };
			for (const row of current) {
				const baseline = row.baseline!;
				const proposed = row.input.attendanceState as AttendanceState;
				const changed = baseline.attendanceState !== proposed;
				if (changed) {
					if (!await writeAttendance(db, { actor, activityId, sessionId, previewId: id, current: baseline,
						proposed, officeOverride: head.officeOverride })) return stale();
					receipt.auditRef = id;
				}
				receipt.resultRows.push({ rowId: row.rowId, outcome: changed ? 'applied' : 'unchanged', resultingAttendanceState: proposed });
			}
			await this.previews.finish(db, id, 'confirmed', { fingerprint: request, receipt });
			return receipt;
		});
	}
}
