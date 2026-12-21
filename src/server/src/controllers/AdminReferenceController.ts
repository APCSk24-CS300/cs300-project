import type { Request, Response } from 'express';
import type { AdminReferenceService } from '../services/AdminReferenceService.ts';
import type { ReferenceResource } from '../types/AdminReferenceData.ts';
import { fail, ok, withEtag } from '../helper/adminResponses.ts';
import { guarded, readIfMatch } from './AdminUserController.ts';

const resources = new Set<ReferenceResource>(['programs', 'academic-years', 'term-calendars', 'terms', 'campuses', 'buildings', 'rooms', 'organizations']);
const resourceOf = (req: Request, res: Response): ReferenceResource | null => {
	const resource = String(req.params.resource) as ReferenceResource;
	if (!resources.has(resource)) { fail(res, 404, 'NOT_FOUND', 'Unknown reference resource'); return null; }
	return resource;
};

export class AdminReferenceController {
	constructor(private readonly service: AdminReferenceService) {}

	list = (req: Request, res: Response): Promise<void> => guarded(res, 'reference_list', async () => {
		const resource = resourceOf(req, res); if (!resource) return;
		const parentId = typeof req.query.parentId === 'string' ? req.query.parentId : undefined;
		ok(res, await this.service.list(resource, parentId));
	});

	create = (req: Request, res: Response): Promise<void> => guarded(res, 'reference_create', async () => {
		const resource = resourceOf(req, res); if (!resource) return;
		try {
			const value = await this.service.create(resource, req.body as Record<string, unknown>, String((res.locals.user as { sub: string }).sub));
			withEtag(res, Number((value as { version: number }).version));
			return void ok(res, value, 201);
		} catch (error) { this.problem(res, error); }
	});

	update = (req: Request, res: Response): Promise<void> => guarded(res, 'reference_update', async () => {
		const resource = resourceOf(req, res); if (!resource) return;
		const version = readIfMatch(req, res); if (version == null) return;
		try {
			const out = await this.service.update(resource, String(req.params.id), req.body as Record<string, unknown>, version, String((res.locals.user as { sub: string }).sub));
			withEtag(res, out.currentVersion); ok(res, out.value);
		} catch (error) { this.problem(res, error); }
	});

	remove = (req: Request, res: Response): Promise<void> => guarded(res, 'reference_remove', async () => {
		const resource = resourceOf(req, res); if (!resource) return;
		const version = readIfMatch(req, res); if (version == null) return;
		try {
			const out = await this.service.remove(resource, String(req.params.id), version, String((res.locals.user as { sub: string }).sub));
			withEtag(res, out.currentVersion); ok(res, out.value);
		} catch (error) { this.problem(res, error); }
	});

	private problem(res: Response, error: unknown): void {
		const err = error as Error & { current?: unknown };
		if (err.message === 'NOT_FOUND') return void fail(res, 404, 'NOT_FOUND', 'Reference data does not exist');
		if (err.message === 'PRECONDITION_FAILED') return void res.status(412).json({ success: false, code: 'PRECONDITION_FAILED', message: 'The reference data was changed by someone else', current: err.current });
		if (err.message === 'EMPTY_BODY' || err.message === 'NAME_REQUIRED') return void fail(res, 400, 'VALIDATION_FAILED', 'Validation failed');
		if ((error as { code?: string }).code === '23505') return void fail(res, 409, 'DUPLICATE_VALUE', 'A reference item with the same code already exists');
		if ((error as { code?: string }).code === '23514') return void fail(res, 400, 'VALIDATION_FAILED', err.message);
		console.error(error); fail(res, 500, 'INTERNAL_ERROR', 'The reference data operation failed');
	}
}
