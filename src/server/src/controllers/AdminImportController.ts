import type { Request, Response } from 'express';
import type { AdminImportService } from '../services/AdminImportService.ts';
import { readImportUpload } from '../middleware/ImportUpload.ts';
import { fail, ok } from '../helper/adminResponses.ts';
import type { ImportResource, ImportSession } from '../types/AdminImport.ts';
import { IMPORT_PERMISSION } from '../types/AdminImport.ts';
import { guarded } from './AdminUserController.ts';

const actorOf = (res: Response) => ({ actorUserId: String((res.locals.user as { sub: string }).sub) });

/** The contract `ImportSession`: the session without who created it. */
function toContract(session: ImportSession & { createdByUserId?: string }): ImportSession {
	const { createdByUserId: _creator, ...rest } = session;
	return rest;
}

/**
 * HTTP handling for the two-step import (UC-29, UC-30), mounted at <code>/api/v1/admin/imports</code>. The caller must be
 * signed in and active; the permission is the one of the import's resource (<code>users.manage</code> for users and
 * user-role, <code>criteria.manage</code> for configuration), checked after the upload is read or the session is loaded.
 */
export class AdminImportController {
	private readonly service: AdminImportService;
	private readonly can: (userId: string, code: string) => Promise<boolean>;
	private readonly maxBytes: number;

	constructor(service: AdminImportService, can: (userId: string, code: string) => Promise<boolean>, maxBytes: number) {
		this.service = service;
		this.can = can;
		this.maxBytes = maxBytes;
	}

	/**
	 * Manager activity-import sessions belong to /manager/imports (spec 007, D-015). The administration import answers 403 for them, on every
	 * operation and for an administrator or a manager alike, so it can neither read nor confirm nor cancel them.
	 */
	private static isManagerSession(resource: string): boolean {
		return resource === 'activities';
	}

	private allowed(res: Response, resource: ImportResource): Promise<boolean> {
		return this.can(actorOf(res).actorUserId, IMPORT_PERMISSION[resource]);
	}

	create = (req: Request, res: Response): Promise<void> => guarded(res, 'import_create', async () => {
		const upload = await readImportUpload(req, this.maxBytes);
		if (upload.kind === 'unsupported') return fail(res, 400, 'UNSUPPORTED_FILE', upload.message);
		if (upload.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: upload.field, code: upload.code, message: upload.message }]);
		const { resource, fileName, buffer } = upload.upload;
		if ((IMPORT_PERMISSION as Record<string, string>)[resource] !== undefined && !(await this.allowed(res, resource as ImportResource))) {
			return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
		}
		const outcome = await this.service.validate(resource, fileName, buffer, actorOf(res));
		if (outcome.kind === 'unsupported') return fail(res, 400, 'UNSUPPORTED_FILE', outcome.message);
		if (outcome.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', outcome.errors);
		ok(res, toContract(outcome.session), 201);
	});

	get = (req: Request, res: Response): Promise<void> => guarded(res, 'import_get', async () => {
		const session = await this.service.get(String(req.params.importId));
		if (!session) return fail(res, 404, 'NOT_FOUND', 'This import does not exist');
		if (AdminImportController.isManagerSession(session.resource)) return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
		if (!(await this.allowed(res, session.resource))) return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
		ok(res, toContract(session));
	});

	cancel = (req: Request, res: Response): Promise<void> => guarded(res, 'import_cancel', async () => {
		const session = await this.service.get(String(req.params.importId));
		if (!session) return fail(res, 404, 'NOT_FOUND', 'This import does not exist');
		if (AdminImportController.isManagerSession(session.resource)) return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
		if (!(await this.allowed(res, session.resource))) return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
		const outcome = await this.service.cancel(session.id);
		if (outcome.kind === 'not_found') return fail(res, 404, 'NOT_FOUND', 'This import does not exist');
		if (outcome.kind === 'confirmed') return fail(res, 409, 'INVALID_STATE', 'This import was already confirmed and cannot be cancelled');
		res.status(200).json({ success: true, message: 'Import cancelled. Nothing was saved.' });
	});

	confirm = (req: Request, res: Response): Promise<void> => guarded(res, 'import_confirm', async () => {
		const session = await this.service.get(String(req.params.importId));
		if (!session) return fail(res, 404, 'NOT_FOUND', 'This import does not exist');
		if (AdminImportController.isManagerSession(session.resource)) return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
		if (!(await this.allowed(res, session.resource))) return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
		const outcome = await this.service.confirm(session.id, actorOf(res));
		switch (outcome.kind) {
			case 'ok':
				res.set('Cache-Control', 'no-store');
				return ok(res, toContract(outcome.session));
			case 'not_found':
				return fail(res, 404, 'NOT_FOUND', 'This import does not exist');
			case 'expired':
			case 'changed':
				return fail(res, 409, 'IMPORT_EXPIRED', outcome.message);
		}
	});
}
