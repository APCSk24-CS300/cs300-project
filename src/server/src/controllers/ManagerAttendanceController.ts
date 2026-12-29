import type { Request, RequestHandler, Response } from 'express';
import { fail, ok, pageParams } from '../helper/adminResponses.ts';

import { type AttendanceService, validNumericId } from '../services/AttendanceService.ts';
import { Function7Error } from '../services/Function7Access.ts';

export function invalid(message = 'Check the request fields'): never {
	throw new Function7Error(400, 'VALIDATION_FAILED', message);
}

export function fields(value: unknown, names: string[]): Record<string, unknown> {
	if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !names.includes(key))) {
		return invalid();
	}
	return value as Record<string, unknown>;
}

export const activityParam = (value: unknown) => {
	if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value)) return invalid('Invalid activity identifier');
	return value;
};

export function sessionParam(req: Request) {
	const id = req.params.sessionId;
	if (!validNumericId(id)) return invalid('Invalid session identifier');
	return id;
}

export function previewParam(req: Request) {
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

export const function7Handler = (handler: (req: Request, res: Response, actor: string) => Promise<void>): RequestHandler =>
	async (req, res) => {
		try {
			await handler(req, res, String(res.locals.user.sub));
		} catch (error) {
			if (error instanceof Function7Error) return fail(res, error.status, error.code, error.message);
			const constraint = (error as { constraint?: string } | null)?.constraint;
			if (constraint === 'p1_activity_closed' || constraint === 'd2b_score_final') {
				return fail(res,409,'INVALID_STATE','The scoring outcome is final');
			}
			console.error('[Function 7] operation failed', error instanceof Error ? error.name : 'Unknown error');
			fail(res, 503, 'SERVICE_UNAVAILABLE', 'The operation is temporarily unavailable');
		}
	};

export class ManagerAttendanceController {
	private readonly service: AttendanceService;

	constructor(service: AttendanceService) {
		this.service = service;

	}

	roster = function7Handler(async (req, res, actor) => {
		const state = req.query.attendanceState;
		if (state !== undefined && state !== 'attended' && state !== 'absent' && state !== 'no_information') return invalid();
		ok(res, await this.service.roster(actor, activityParam(req.params.activityId), sessionParam(req),
			pagination(req), searchParam(req), state));
	});

	retireSessionWriter = function7Handler(async (req, _res, actor) => {
		await this.service.roster(actor, activityParam(req.params.activityId), sessionParam(req), { page: 1, limit: 1 });
		throw new Function7Error(409, 'INVALID_STATE', 'Use the revised Attendance & Result API');
	});

	retirePreviewWriter = function7Handler(async (req, _res, actor) => {
		await this.service.get(actor, previewParam(req), { page: 1, limit: 1 });
		throw new Function7Error(409, 'INVALID_STATE', 'Start a new review in Attendance & Result');
	});

	get = function7Handler(async (req, res, actor) => {
		const { data, etag } = await this.service.get(actor, previewParam(req), pagination(req));
		res.set('ETag', etag);
		ok(res, data);
	});

	cancel = function7Handler(async (req, res, actor) => {
		ok(res, await this.service.cancel(actor, previewParam(req), req.get('If-Match')));
	});
}
