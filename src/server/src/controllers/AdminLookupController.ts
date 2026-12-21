import { localeOf } from '../helper/localizedName.ts';
import type { Request, Response } from 'express';
import type { AdminLookupService } from '../services/AdminLookupService.ts';
import { fail, ok, paged } from '../helper/adminResponses.ts';
import { guarded } from './AdminUserController.ts';

/**
 * HTTP handling for the read-only lookups of the administration selects (spec 006, D-021):
 * <code>GET /api/v1/admin/semesters</code> and <code>GET /api/v1/admin/organizations</code>.
 */
export class AdminLookupController {
	private readonly service: AdminLookupService;

	constructor(service: AdminLookupService) {
		this.service = service;
	}

	semesters = (_req: Request, res: Response): Promise<void> => guarded(res, 'semester_list', async () => {
		ok(res, await this.service.semesters());
	});

	organizations = (req: Request, res: Response): Promise<void> => guarded(res, 'organization_list', async () => {
		const parsed = this.service.parseOrganizationQuery(req.query as Record<string, unknown>);
		if (parsed.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', parsed.errors);
		const { items, totalItems } = await this.service.organizations({ ...parsed.query, locale: localeOf(req) });
		ok(res, paged(items, parsed.query.page, parsed.query.limit, totalItems));
	});
}
