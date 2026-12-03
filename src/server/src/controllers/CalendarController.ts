import type { Request, Response } from 'express';
import type { CalendarService } from '../services/CalendarService.ts';
import { fail, ok } from '../helper/adminResponses.ts';

function userId(res: Response): string {
	return String((res.locals.user as { sub?: unknown } | undefined)?.sub);
}

/** HTTP handling for the authenticated student's read-only calendar. */
export class CalendarController {
	private readonly service: CalendarService;

	constructor(service: CalendarService) {
		this.service = service;
	}

	getCalendar = async (_req: Request, res: Response): Promise<void> => {
		try {
			const calendar = await this.service.getCalendar(userId(res));
			ok(res, calendar);
		} catch (error) {
			console.error(`[CALENDAR] ${new Date().toISOString()} user=${userId(res)} kind=read_failed`, error);
			fail(res, 503, 'SERVICE_UNAVAILABLE', 'Calendar data is temporarily unavailable, please try again later');
		}
	};
}
