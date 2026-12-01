import type { Request, Response } from 'express';
import type { ManagerLookupService } from '../services/ManagerLookupService.ts';
import { ok } from '../helper/adminResponses.ts';
import { guarded } from './AdminUserController.ts';

/** HTTP handling for the manager lookups: <code>GET /manager/organizations</code> and <code>GET /manager/faculties</code>. */
export class ManagerLookupController {
	private readonly service: ManagerLookupService;

	constructor(service: ManagerLookupService) {
		this.service = service;
	}

	organizations = (_req: Request, res: Response): Promise<void> => guarded(res, 'manager_organizations', async () => {
		ok(res, { items: await this.service.organizations(String((res.locals.user as { sub: string }).sub)) });
	});

	categories = (_req: Request, res: Response): Promise<void> => guarded(res, 'manager_categories', async () => {
		ok(res, { items: await this.service.categories() });
	});

	semesters = (_req: Request, res: Response): Promise<void> => guarded(res, 'manager_semesters', async () => {
		ok(res, { items: await this.service.semesters() });
	});

	faculties = (_req: Request, res: Response): Promise<void> => guarded(res, 'manager_faculties', async () => {
		ok(res, { items: await this.service.faculties() });
	});
}
