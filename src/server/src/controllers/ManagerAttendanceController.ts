import type { Request, RequestHandler, Response } from 'express';
import { fail, ok, pageParams } from '../helper/adminResponses.ts';
import { ATTENDANCE_UPLOAD_FIELDS, readImportUpload } from '../middleware/ImportUpload.ts';
import { parseUpload, type ParseLimits } from '../services/import/parsers.ts';
import { AttendanceService, type AttendanceInput, validNumericId } from '../services/AttendanceService.ts';
import { Function7Error } from '../services/Function7Access.ts';

function invalid(message = 'Check the request fields'): never {
	throw new Function7Error(400, 'VALIDATION_FAILED', message);
}

function fields(value: unknown, names: string[]): Record<string, unknown> {
	if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !names.includes(key))) {
		return invalid();
	}
	return value as Record<string, unknown>;
}

function input(value: unknown, repair = false): AttendanceInput {
	const row = fields(value, repair ? ['rowId', 'registrationId', 'studentNumber', 'attendanceState'] : ['registrationId', 'attendanceState']);
	const { registrationId, studentNumber, attendanceState } = row;
	if (typeof attendanceState !== 'string' || attendanceState.length > 32) return invalid();
	if (typeof registrationId === 'string' && registrationId.length <= 128 && studentNumber === undefined) return { registrationId, attendanceState };
	if (repair && registrationId === undefined && typeof studentNumber === 'string' && studentNumber.trim() && studentNumber.length <= 128) {
		return { studentNumber: studentNumber.trim(), attendanceState };
	}
	return invalid('Supply one valid registration identifier');
}

const isIntent = (value: unknown): value is 'record' | 'correct' => value === 'record' || value === 'correct';
export const activityParam = (value: unknown) => {
	if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value)) return invalid('Invalid activity identifier');
	return value;
};

function sessionParam(req: Request) {
	const id = req.params.sessionId;
	if (!validNumericId(id)) return invalid('Invalid session identifier');
	return id;
}

function previewParam(req: Request) {
	const id = req.params.previewId;
	if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return invalid('Invalid preview identifier');
	return id;
}

export function pagination(req: Request) {
	const page = pageParams(req.query);
	if ('errors' in page) return invalid('Invalid page or limit');
	return page;
}

export function searchParam(req: Request) {
	const q = req.query.q;
	if (q !== undefined && (typeof q !== 'string' || q.length > 128)) return invalid('Invalid search');
	return q?.trim();
}

function rowKeys(value: unknown, max: number, allowEmpty = false): string[] {
	if (!Array.isArray(value) || (!allowEmpty && !value.length) || value.length > max ||
		value.some(key => typeof key !== 'string' || !/^[1-9][0-9]{0,4}$/.test(key)) ||
		new Set(value).size !== value.length) return invalid('Use distinct row IDs from the preview');
	return value;
}

export const function7Handler = (handler: (req: Request, res: Response, actor: string) => Promise<void>): RequestHandler =>
	async (req, res) => {
		try {
			await handler(req, res, String(res.locals.user.sub));
		} catch (error) {
			if (error instanceof Function7Error) return fail(res, error.status, error.code, error.message);
			console.error('[Function 7] operation failed', error instanceof Error ? error.name : 'Unknown error');
			fail(res, 503, 'SERVICE_UNAVAILABLE', 'The operation is temporarily unavailable');
		}
	};

export class ManagerAttendanceController {
	private readonly service: AttendanceService;
	private readonly limits: ParseLimits;

	constructor(service: AttendanceService, limits: ParseLimits) {
		this.service = service;
		this.limits = limits;
	}

	roster = function7Handler(async (req, res, actor) => {
		const state = req.query.attendanceState;
		if (state !== undefined && state !== 'attended' && state !== 'absent' && state !== 'no_information') return invalid();
		ok(res, await this.service.roster(actor, activityParam(req.params.activityId), sessionParam(req),
			pagination(req), searchParam(req), state));
	});

	create = function7Handler(async (req, res, actor) => {
		const activityId = activityParam(req.params.activityId);
		const sessionId = sessionParam(req);
		await this.service.checkScope(actor, activityId);
		let intent: unknown;
		let rows: AttendanceInput[];
		let fileName = 'Manual attendance';
		let firstLine = 1;
		if (req.is('multipart/form-data')) {
			const result = await readImportUpload(req, this.limits.maxBytes, ATTENDANCE_UPLOAD_FIELDS);
			if (result.kind === 'invalid') return invalid(result.message);
			if (result.kind === 'unsupported') {
				const tooLarge = result.message === 'The file is too large';
				throw new Function7Error(tooLarge ? 413 : 400, tooLarge ? 'FILE_TOO_LARGE' : 'UNSUPPORTED_FILE', result.message);
			}
			const upload = result.upload;
			intent = upload.metadata?.intent;
			fileName = upload.fileName;
			const parsed = await parseUpload(fileName, upload.buffer, { ...this.limits, maxExpandedBytes: 16 * 1024 * 1024 });
			if (parsed.kind !== 'ok') {
				if (parsed.limit === 'rows') throw new Function7Error(422, 'VALIDATION_FAILED', parsed.message);
				if (parsed.limit === 'bytes') throw new Function7Error(413, 'FILE_TOO_LARGE', parsed.message);
				throw new Function7Error(400, 'UNSUPPORTED_FILE', parsed.message);
			}
			const headers = new Set(parsed.headers);
			if (!headers.has('studentnumber') || !headers.has('attendancestate') || headers.size !== parsed.headers.length ||
				parsed.headers.some(header => !['studentnumber', 'attendancestate', 'sessionid'].includes(header))) {
				return invalid('Use studentNumber and attendanceState columns, with optional sessionId');
			}
			firstLine = 2;
			rows = parsed.records.map(record => ({ studentNumber: record.studentnumber, attendanceState: record.attendancestate.toLowerCase(),
				...(record.sessionid ? { sessionId: record.sessionid } : {}) }));
		} else if (req.is('application/json')) {
			const body = fields(req.body, ['intent', 'rows']);
			intent = body.intent;
			if (!Array.isArray(body.rows)) return invalid('Invalid attendance rows');
			if (body.rows.length > this.limits.maxRows) throw new Function7Error(422, 'VALIDATION_FAILED', 'The row limit was exceeded');
			rows = body.rows.map(row => input(row));
		} else throw new Function7Error(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send JSON or multipart/form-data');
		if (!isIntent(intent) || !rows.length) return invalid('Supply an attendance intent and at least one row');
		const { data, etag } = await this.service.create(actor, { activityId, sessionId, intent }, rows, fileName, firstLine);
		res.set({ ETag: etag, Location: `/api/v1/manager/attendance-previews/${data.previewId}` });
		ok(res, data, 201);
	});

	get = function7Handler(async (req, res, actor) => {
		const { data, etag } = await this.service.get(actor, previewParam(req), pagination(req));
		res.set('ETag', etag);
		ok(res, data);
	});

	repair = function7Handler(async (req, res, actor) => {
		const body = fields(req.body, ['edits', 'excludeRowIds']);
		const rows = body.edits ?? [];
		if (!Array.isArray(rows) || rows.length > this.limits.maxRows) return invalid('Invalid attendance edits');
		const ids = rowKeys(rows.map(row => fields(row, ['rowId', 'registrationId', 'studentNumber', 'attendanceState']).rowId),
			this.limits.maxRows, true);
		const edits = new Map(rows.map((row, index) => [ids[index], input(row, true)]));
		const excluded = new Set(rowKeys(body.excludeRowIds ?? [], this.limits.maxRows, true));
		if ((!edits.size && !excluded.size) || ids.some(id => excluded.has(id))) return invalid('Choose rows to edit or exclude');
		const { data, etag } = await this.service.repair(actor, previewParam(req), req.get('If-Match'), edits, excluded);
		res.set('ETag', etag);
		ok(res, data);
	});

	cancel = function7Handler(async (req, res, actor) => {
		ok(res, await this.service.cancel(actor, previewParam(req), req.get('If-Match')));
	});

	confirm = function7Handler(async (req, res, actor) => {
		const body = fields(req.body, ['rowIds', 'reason']);
		if (body.reason !== undefined && (typeof body.reason !== 'string' || body.reason.length > 1000)) return invalid();
		ok(res, await this.service.confirm(actor, previewParam(req), req.get('If-Match'), rowKeys(body.rowIds, this.limits.maxRows), body.reason));
	});
}
