import type { Request, Response } from 'express';
import type { ManagerReportService } from '../services/ManagerReportService.ts';
import { fail, ok } from '../helper/adminResponses.ts';
import type { ReportArea } from '../types/ManagerReport.ts';
import { guarded } from './AdminUserController.ts';

const actorOf = (res: Response) => ({ actorUserId: String((res.locals.user as { sub: string }).sub) });

/** HTTP handling for the three report areas (UC-20), mounted at <code>/api/v1/manager/reports</code> (permission <code>activity.reports.view</code>). */
export class ManagerReportController {
	private readonly service: ManagerReportService;

	constructor(service: ManagerReportService) {
		this.service = service;
	}

	area = (area: ReportArea) => (req: Request, res: Response): Promise<void> => guarded(res, `report_${area}`, async () => {
		const out = await this.service.report(area, req.query as Record<string, unknown>, actorOf(res));
		switch (out.kind) {
			case 'ok': res.set('Cache-Control', 'no-store'); return ok(res, out.report);
			case 'invalid': return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
			case 'not_found': return fail(res, 404, 'NOT_FOUND', 'This activity does not exist');
			case 'forbidden': return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
		}
	});
}
