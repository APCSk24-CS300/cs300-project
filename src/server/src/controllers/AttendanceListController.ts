import type { Request, Response } from 'express';
import { ok } from '../helper/adminResponses.ts';
import { readImportUpload } from '../middleware/ImportUpload.ts';
import { parseUpload, type ParseLimits } from '../services/import/parsers.ts';
import { Function7Error } from '../services/Function7Access.ts';
import { AttendanceListService, type AttendanceListInput, type PreviewView } from '../services/AttendanceListService.ts';
import { validNumericId } from '../services/AttendanceService.ts';
import { activityParam, fields, function7Handler, invalid, pagination, previewParam, sessionParam } from './ManagerAttendanceController.ts';
import type { AttendanceListOperation, AttendanceResultState } from '../repositories/AttendanceListRepository.ts';

function operation(value: unknown): AttendanceListOperation {
	if (value === 'create' || value === 'add' || value === 'remove' || value === 'replace') return value;
	return invalid('Choose Create, Add, Remove or Replace');
}

function previewPage(req: Request) {
	const view = req.query.view ?? 'input';
	if (view !== 'input' && view !== 'added' && view !== 'removed' && view !== 'final') return invalid('Invalid preview view');
	return { ...pagination(req), view: view as PreviewView };
}

function textQuery(req: Request, key: string, maxLength: number) {
	const value = req.query[key];
	if (value !== undefined && (typeof value !== 'string' || value.length > maxLength)) return invalid('Invalid filter');
	return value?.trim();
}

function approvedBody(req: Request, acknowledge: boolean) {
	const body = fields(req.body, acknowledge ? ['confirmed', 'acknowledgeDestructive', 'reason'] : ['confirmed', 'reason']);
	if (body.confirmed !== true) throw new Function7Error(422, 'VALIDATION_FAILED', 'Explicit confirmation is required');
	if (body.acknowledgeDestructive !== undefined && typeof body.acknowledgeDestructive !== 'boolean') return invalid();
	const reason = body.reason;
	if (reason !== undefined && (typeof reason !== 'string' || !reason.trim() || reason.length > 500)) return invalid('Enter a valid reason');
	return { acknowledgeDestructive: body.acknowledgeDestructive === true, reason: reason?.trim() };
}

function tagged(res: Response, result: { etag: string; data: unknown }, status = 200) {
	res.set('ETag', result.etag);
	ok(res, result.data, status);
}

export class AttendanceListController {
	private readonly service: AttendanceListService;
	private readonly limits: ParseLimits;
	constructor(service: AttendanceListService, limits: ParseLimits) {
		this.service = service;
		this.limits = limits;
	}

	list = function7Handler(async (req, res, actor) => {
		const resultState = req.query.resultState;
		if (resultState !== undefined && !['incomplete_attendance', 'pending_verification', 'verified', 'pending_reconfirmation']
			.includes(typeof resultState === 'string' ? resultState : '')) return invalid('Invalid result state');
		const overdue = req.query.initialOverdue;
		if (overdue !== undefined && overdue !== 'true' && overdue !== 'false') return invalid('Invalid overdue filter');
		ok(res, await this.service.list(actor, { ...pagination(req), q: textQuery(req, 'q', 150),
			categoryId: textQuery(req, 'categoryId', 64), resultState: resultState as AttendanceResultState | undefined,
			initialOverdue: overdue === undefined ? undefined : overdue === 'true' }));
	});

	detail = function7Handler(async (req, res, actor) => {
		ok(res, await this.service.detail(actor, activityParam(req.params.activityId)));
	});

	session = function7Handler(async (req, res, actor) => {
		const view = req.query.view ?? 'attendees';
		if (view !== 'attendees' && view !== 'registered') return invalid('Invalid roster view');
		tagged(res, await this.service.readSession(actor, activityParam(req.params.activityId), sessionParam(req),
			pagination(req), view, textQuery(req, 'q', 150)));
	});

	history = function7Handler(async (req, res, actor) => {
		ok(res, await this.service.history(actor, activityParam(req.params.activityId), pagination(req)));
	});

	create = function7Handler(async (req, res, actor) => {
		const activityId = activityParam(req.params.activityId);
		const sessionId = sessionParam(req);
		const page = previewPage(req);
		await this.service.checkSession(actor, activityId, sessionId);
		let source: 'manual' | 'csv' | 'xlsx';
		let rows: AttendanceListInput[];
		let requested: AttendanceListOperation | null = null;
		let fileName = 'Manual attendance list';
		if (req.is('application/json')) {
			const body = fields(req.body, ['operation', 'registrationIds']);
			requested = operation(body.operation);
			if (!Array.isArray(body.registrationIds)) return invalid('Provide registration identifiers');
			if (body.registrationIds.length > this.limits.maxRows) {
				throw new Function7Error(422, 'VALIDATION_FAILED', 'The row limit was exceeded');
			}
			rows = body.registrationIds.map((registrationId, index) => {
				if (!validNumericId(registrationId)) return invalid('Invalid registration identifier');
				return { rowId: String(index + 1), rowNumber: index + 1, registrationId };
			});
			source = 'manual';
		} else if (req.is('multipart/form-data')) {
			const result = await readImportUpload(req, this.limits.maxBytes, {});
			if (result.kind === 'invalid') return invalid(result.message);
			if (result.kind === 'unsupported') {
				if (result.message === 'The file is too large') throw new Function7Error(413, 'FILE_TOO_LARGE', result.message);
				throw new Function7Error(400, 'UNSUPPORTED_FILE', result.message);
			}
			fileName = result.upload.fileName;
			const parsed = await parseUpload(fileName, result.upload.buffer, { ...this.limits, maxExpandedBytes: 16 * 1024 * 1024 });
			if (parsed.kind !== 'ok') {
				if (parsed.limit === 'rows') throw new Function7Error(422, 'VALIDATION_FAILED', parsed.message);
				if (parsed.limit === 'bytes') throw new Function7Error(413, 'FILE_TOO_LARGE', parsed.message);
				throw new Function7Error(400, 'UNSUPPORTED_FILE', parsed.message);
			}
			if (parsed.headers.length !== 1 || parsed.headers[0] !== 'studentnumber' || !parsed.records.length) {
				return invalid('Use the studentNumber template and include at least one row');
			}
			rows = parsed.records.map((row, index) => ({ rowId: String(index + 1), rowNumber: index + 2, studentNumber: row.studentnumber }));
			source = fileName.toLowerCase().endsWith('.xlsx') ? 'xlsx' : 'csv';
		} else throw new Function7Error(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send JSON or multipart/form-data');
		const draft = await this.service.create(actor, activityId, sessionId, source, fileName, requested, rows, page);
		res.set('Location', `/api/v1/manager/attendance-result/previews/${draft.data.previewId}`);
		tagged(res, draft, 201);
	});

	get = function7Handler(async (req, res, actor) => {
		tagged(res, await this.service.get(actor, previewParam(req), previewPage(req)));
	});

	update = function7Handler(async (req, res, actor) => {
		const body = fields(req.body, ['operation', 'repairs', 'excludeRowIds']);
		const repairs = new Map<string, string>();
		const excluded = new Set<string>();
		const editRows = body.repairs ?? [];
		const excludeRows = body.excludeRowIds ?? [];
		if (!Array.isArray(editRows) || !Array.isArray(excludeRows) || editRows.length + excludeRows.length > this.limits.maxRows) {
			return invalid('Invalid preview amendments');
		}
		for (const raw of editRows) {
			const { rowId, studentNumber } = fields(raw, ['rowId', 'studentNumber']);
			if (typeof rowId !== 'string' || !validNumericId(rowId) || repairs.has(rowId) ||
				typeof studentNumber !== 'string' || !studentNumber.trim() || studentNumber.length > 128) return invalid();
			repairs.set(rowId, studentNumber.trim());
		}
		for (const id of excludeRows) {
			if (typeof id !== 'string' || !validNumericId(id) || repairs.has(id) || excluded.has(id)) return invalid();
			excluded.add(id);
		}
		const requested = body.operation === undefined ? undefined : operation(body.operation);
		if (!requested && !repairs.size && !excluded.size) return invalid('Choose an operation or amend at least one row');
		tagged(res, await this.service.amend(actor, previewParam(req), req.get('If-Match'),
			{ operation: requested, repairs, excluded }, previewPage(req)));
	});

	cancel = function7Handler(async (req, res, actor) => {
		ok(res, await this.service.cancel(actor, previewParam(req), req.get('If-Match')));
	});

	confirm = function7Handler(async (req, res, actor) => {
		ok(res, await this.service.confirm(actor, previewParam(req), req.get('If-Match'), approvedBody(req, true)));
	});

	delete = function7Handler(async (req, res, actor) => {
		const { reason } = approvedBody(req, false);
		ok(res, await this.service.delete(actor, activityParam(req.params.activityId), sessionParam(req), req.get('If-Match'), reason));
	});
}
