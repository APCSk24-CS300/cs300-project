import type { Request, Response } from 'express';
import { activitiesTemplate, type ManagerImportService } from '../services/ManagerImportService.ts';
import { fail, ok } from '../helper/adminResponses.ts';
import { readImportUpload } from '../middleware/ImportUpload.ts';
import { guarded } from './AdminUserController.ts';

const actorOf = (res: Response) => String((res.locals.user as { sub: string }).sub);

/**
 * HTTP handling for the manager's activity import (UC-18 A11), mounted at <code>/api/v1/manager/imports</code> (permission
 * <code>activity.manage</code>). Separate from the administration import (D-015): a session is only visible to the manager who made it,
 * and anyone else gets 404, in the same department or not.
 */
export class ManagerImportController {
	private readonly service: ManagerImportService;
	private readonly maxBytes: number;

	constructor(service: ManagerImportService, maxBytes: number) {
		this.service = service;
		this.maxBytes = maxBytes;
	}

	create = (req: Request, res: Response): Promise<void> => guarded(res, 'manager_import_create', async () => {
		const upload = await readImportUpload(req, this.maxBytes);
		if (upload.kind === 'unsupported') return fail(res, 400, 'UNSUPPORTED_FILE', upload.message);
		if (upload.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: upload.field, code: upload.code, message: upload.message }]);
		const { resource, fileName, buffer } = upload.upload;
		if (resource !== 'activities') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: 'resource', code: 'INVALID_VALUE', message: 'Use activities' }]);
		const out = await this.service.validate(fileName, buffer, actorOf(res));
		if (out.kind === 'unsupported') return fail(res, 400, 'UNSUPPORTED_FILE', out.message);
		ok(res, out.session, 201);
	});

	get = (req: Request, res: Response): Promise<void> => guarded(res, 'manager_import_get', async () => {
		const session = await this.service.get(String(req.params.importId), actorOf(res));
		if (!session) return fail(res, 404, 'NOT_FOUND', 'This import does not exist');
		ok(res, session);
	});

	cancel = (req: Request, res: Response): Promise<void> => guarded(res, 'manager_import_cancel', async () => {
		const out = await this.service.cancel(String(req.params.importId), actorOf(res));
		if (out === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This import does not exist');
		if (out === 'confirmed') return fail(res, 409, 'INVALID_STATE', 'This import was already confirmed and cannot be cancelled');
		res.status(200).json({ success: true, message: 'Import cancelled. Nothing was created.' });
	});

	confirm = (req: Request, res: Response): Promise<void> => guarded(res, 'manager_import_confirm', async () => {
		const out = await this.service.confirm(String(req.params.importId), actorOf(res));
		switch (out.kind) {
			case 'ok': res.set('Cache-Control', 'no-store'); return ok(res, out.session);
			case 'not_found': return fail(res, 404, 'NOT_FOUND', 'This import does not exist');
			case 'already_confirmed': return fail(res, 409, 'ALREADY_CONFIRMED', 'This import was already confirmed; nothing more was created');
			case 'cancelled':
			case 'expired': return fail(res, 409, 'IMPORT_EXPIRED', 'This import was cancelled or its review time ran out; upload the file again');
		}
	});

	template = (req: Request, res: Response): Promise<void> => guarded(res, 'manager_import_template', async () => {
		const format = req.query.format;
		if (format !== undefined && format !== 'csv') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: 'format', code: 'INVALID_VALUE', message: 'Only csv is offered' }]);
		res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="activity-import-template.csv"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
		res.status(200).send(activitiesTemplate());
	});
}
