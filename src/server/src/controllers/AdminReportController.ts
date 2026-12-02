import type { Request, Response } from 'express';
import type { AdminReportService } from '../services/AdminReportService.ts';
import { fail, ok } from '../helper/adminResponses.ts';
import { guarded } from './AdminUserController.ts';

/**
 * HTTP handling for system reports (UC-31), mounted at <code>/api/v1/admin/reports</code> (permission
 * <code>reports.view</code>). Read-only; responses are never cached so a figure is never shown as current when it is not.
 *
 * - <code>GET /overview</code>, <code>/activities</code>, <code>/registrations</code>, <code>/training-scores</code>
 */
export class AdminReportController {
	private readonly service: AdminReportService;

	constructor(service: AdminReportService) {
		this.service = service;
	}

	private report(kind: string, read: (filters: Parameters<AdminReportService['overview']>[0]) => Promise<unknown>) {
		return (req: Request, res: Response): Promise<void> => guarded(res, `report_${kind}`, async () => {
			const parsed = this.service.parseFilters(req.query as Record<string, unknown>);
			if (parsed.kind === 'invalid') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', parsed.errors);
			const data = await read(parsed.filters);
			res.set('Cache-Control', 'no-store');
			ok(res, data);
		});
	}

	overview = this.report('overview', f => this.service.overview(f));
	activities = this.report('activities', f => this.service.activities(f));
	registrations = this.report('registrations', f => this.service.registrations(f));
	trainingScores = this.report('training_scores', f => this.service.trainingScores(f));
}
