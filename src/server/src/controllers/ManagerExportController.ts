import type { Request, Response } from 'express';
import type { ManagerExportService } from '../services/ManagerExportService.ts';
import { fail } from '../helper/adminResponses.ts';
import type { ExportFormat, ReportArea } from '../types/ManagerReport.ts';
import { guarded } from './AdminUserController.ts';

const actorOf = (res: Response) => ({ actorUserId: String((res.locals.user as { sub: string }).sub) });

/**
 * HTTP handling for <code>GET /api/v1/manager/reports/{area}/export?format=csv|pdf</code> (UC-20 A6/A7). The file is complete before the first
 * byte is sent; a failure is a JSON error and no file. Never cached, always an attachment.
 */
export class ManagerExportController {
	private readonly service: ManagerExportService;

	constructor(service: ManagerExportService) {
		this.service = service;
	}

	area = (area: ReportArea) => (req: Request, res: Response): Promise<void> => guarded(res, `export_${area}`, async () => {
		const format = req.query.format;
		if (format !== 'csv' && format !== 'pdf') return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{ field: 'format', code: format === undefined ? 'REQUIRED' : 'INVALID_VALUE', message: 'Use csv or pdf' }]);
		const out = await this.service.build(area, format as ExportFormat, req.query as Record<string, unknown>, actorOf(res));
		switch (out.kind) {
			case 'ok':
				res.set({ 'Content-Type': out.contentType, 'Content-Disposition': `attachment; filename="${out.fileName}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
				return void res.status(200).send(out.buffer);
			case 'invalid': return fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', out.errors);
			case 'not_found': return fail(res, 404, 'NOT_FOUND', 'This activity does not exist');
			case 'forbidden': return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this');
			case 'failed': return fail(res, 503, 'EXPORT_FAILED', 'The report could not be produced. No file was created; try again');
		}
	});
}
