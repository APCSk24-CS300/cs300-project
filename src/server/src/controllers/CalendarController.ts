import type { Request, Response } from 'express';
import type { CalendarService } from '../services/CalendarService.ts';
import type { CalendarStore } from '../types/Calendar.ts';
import type { CalendarExportService } from '../services/CalendarExportService.ts';
import { fail, ok } from '../helper/adminResponses.ts';

const ownerQueryParams = ['studentId', 'userId'] as const;

function userId(res: Response): string {
	return String((res.locals.user as { sub?: unknown } | undefined)?.sub);
}

function rejectOwnerOverride(req: Request, res: Response): boolean {
	const field = ownerQueryParams.find((name) => Object.hasOwn(req.query, name));
	if (!field) return false;
	fail(res, 400, 'VALIDATION_FAILED', 'Validation failed', [{
		field,
		code: 'NOT_ALLOWED',
		message: 'Calendar ownership is derived from the authenticated identity'
	}]);
	return true;
}

/** HTTP handling for the authenticated student's read-only calendar. */
export class CalendarController {
	private readonly service: CalendarService;
	private readonly store: CalendarStore;
	private readonly exportService: CalendarExportService;

	constructor(service: CalendarService, store: CalendarStore, exportService: CalendarExportService) {
		this.service = service;
		this.store = store;
		this.exportService = exportService;
	}

	getCalendar = async (req: Request, res: Response): Promise<void> => {
		if (rejectOwnerOverride(req, res)) return;
		try {
			const calendar = await this.service.getCalendar(userId(res));
			ok(res, calendar);
		} catch (error) {
			console.error(`[CALENDAR] ${new Date().toISOString()} user=${userId(res)} kind=read_failed`, error);
			fail(res, 503, 'SERVICE_UNAVAILABLE', 'Calendar data is temporarily unavailable, please try again later');
		}
	};

	exportCalendar = async (req: Request, res: Response): Promise<void> => {
		if (rejectOwnerOverride(req, res)) return;
		let file;
		try {
			const entries = await this.store.listConfirmedForExport(userId(res));
			file = this.exportService.generate(entries);
		} catch (error) {
			console.error(`[CALENDAR] ${new Date().toISOString()} user=${userId(res)} kind=export_failed`, error);
			fail(res, 503, 'SERVICE_UNAVAILABLE', 'Calendar export is temporarily unavailable, please try again later');
			return;
		}

		res.status(200)
			.set({
				'Content-Type': file.contentType,
				'Content-Disposition': `attachment; filename="${file.fileName}"`,
				'Cache-Control': 'no-store',
				'X-Content-Type-Options': 'nosniff'
			})
			.send(file.buffer);
	};
}
